import { Layers } from "@common/constants";
import { resolveNumericSpecifier } from "@common/definitions/syncedParticles";
import { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { doesHitLine } from "@common/utils/gameHelpers";
import { Geometry, Numeric } from "@common/utils/math";
import { DefinitionType } from "@common/utils/objectDefinitions";
import { random } from "@common/utils/random";
import { tfBlockBullets } from "@common/utils/traceFilters";
import type { Vector } from "@common/utils/vector";
import type { NavArea } from "@nav/navArea";
import { makePathCost } from "@nav/path/functors";
import { PathFollower } from "@nav/path/pathFollow";
import { RetreatPath } from "@nav/path/retreatPath";
import { RouteType, searchSurroundingAreas, SearchSurroundingAreas } from "@nav/pathfind";
import { Action } from "../action";
import { EventResultPriorityType, type ActionResult, type EventDesiredResult } from "../behavior";
import type { PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { default_cover_wait_time } from "../debugControl";
import type { BotVision } from "../interfaces/botVision";
import type { GameplayEntity } from "../knownEntity";
import { CountdownTimer } from "../util/countdownTimer";
import { type DowntimeActionHandle } from "../util/downtime/handlePool";
import { HoldPosition } from "./holdPosition";

export class RetreatToCover extends Action<PlayerBot> {
    hideDuration: number;

    /**
     * Don't switch to defense whilst distance to the active threat is reached. Optional
     */
    protected _minRange: number;
    protected _sqMinRange: number;
    protected _hasMinRange: boolean;
    get minRange(): number { return this._minRange; }
    set minRange(val: number) {
        this._minRange = val;

        if (this._hasMinRange = val > 0) {
            this._sqMinRange = val ** 2;
        }
    }

    protected _minFlyTime: number;
    protected _hasMinFlyTime: boolean;
    get minFlyTime(): number { return this._minFlyTime; }
    set minFlyTime(val: number) {
        this._minFlyTime = val;
        this._hasMinFlyTime = val > 0;
    }

    /**
     * Only path out to this length
     */
    maxRange: number;

    hideFrom?: Vector;

    protected _path: PathFollower;
    protected _repathTimer: CountdownTimer;

    protected _coverArea?: NavArea;
    protected _waitInCoverTimer: CountdownTimer;

    protected _stuckTimer: CountdownTimer;

    protected _retreatPath?: RetreatPath;

    protected get _currentPath(): PathFollower { return this._retreatPath ?? this._path; }

    constructor(
        actor: PlayerBot,
        {
            hideDuration,
            minRange,
            minFlyTime,
            maxRange,
            hideFrom
        }: {
            hideDuration?: number
            minRange?: number
            minFlyTime?: number
            maxRange?: number
            hideFrom?: Vector
        } = {}
    ) {
        super(actor);

        this.hideDuration = hideDuration ?? -1;

        this._sqMinRange = 0;
        this._hasMinRange = false;
        this._minRange = minRange ?? -1;
        this.minRange = this._minRange;

        this._minFlyTime = minFlyTime ?? -1;
        this._hasMinFlyTime = false;
        this.minFlyTime = this._minFlyTime;

        this.maxRange = maxRange ?? 92;
        this.hideFrom = hideFrom;

        this._path = new PathFollower(actor.game.map.navMesh);
        this._repathTimer = new CountdownTimer(actor.game);
        this._waitInCoverTimer = new CountdownTimer(actor.game);
        this._stuckTimer = new CountdownTimer(actor.game);
    }

    override onStart(): ActionResult<PlayerBot> {
        this._path.setMinLookaheadRange(this.actor.getDesiredPathLookaheadRange());

        if (!this.findNewCover(this.actor, this.hideFrom)) {
            return this.Done("No cover available");
        }

        if (this.hideDuration < 0) {
            this.hideDuration = resolveNumericSpecifier(default_cover_wait_time);
        }

        return this.Continue();
    }

    override onSuspend(interruptingAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._path.invalidate();
        this._retreatPath?.invalidate();
        return super.onSuspend(interruptingAction);
    }

    protected shouldExecuteHandle(handle: DowntimeActionHandle, threatEnt?: GameplayEntity): boolean {
        return this.actor.shouldExecuteDowntimeHandle(handle, threatEnt, this) && (
            (!threatEnt?.isPlayer || !this.actor.downtime.threatTooCloseForHandle(handle, threatEnt))
        );
    }

    /**
     * Manage the bot's downtime, returning an answer on what to do with this action if it
     * has an opinion. Meant to be called from {@link update}
     *
     * @param threatEnt The current threat entity
     * @param messages  Optional set of messages to give for {@link ActionResult} instances
     * @returns An answer for what the calling {@link update} method should do. If an
     * {@link ActionResult} is returned, it's intended to be used; if `undefined` is returned,
     * then this method has no opinion, and `update` should continue with its normal processing
     */
    private manageDowntime(
        threatEnt?: GameplayEntity,
        messages?: {
            /**
             * {@link Done} because we have no handle right now, and the downtime manager has no handle to give us
             */
            noNextHandle?: string
            /**
             * {@link Done} because our current handle is invalid
             */
            handleInvalid?: string
            /**
             * For {@link DowntimeActionHandle.retryIfStalled}, why are we retrying the handle?
             */
            whyRestarting?: string
            /**
             * {@link Done} because our current handle is terminated
             */
            handleTerminated?: string
        }
    ): ActionResult<PlayerBot> | undefined {
        const downtime = this.actor.downtime;
        const currentHandle = downtime.currentHandle;

        if (currentHandle === undefined) {
            const nextHandle = downtime.peekNextHandle();

            if (nextHandle === undefined) {
                return this.Done(messages?.noNextHandle);
            }

            if (this.shouldExecuteHandle(nextHandle.handle, threatEnt)) {
                nextHandle.take();
            }

            return this.Continue();
        }

        if (!currentHandle.valid) {
            return this.Done(messages?.handleInvalid);
        }

        if (currentHandle.isStalled()) {
            if (this.shouldExecuteHandle(currentHandle, threatEnt)) {
                currentHandle.retryIfStalled(messages?.whyRestarting);
            }
        } else {
            if (downtime.invalidateIfTerminated()) {
                return this.Done(messages?.handleTerminated);
            }
            return;
        }
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;

        if (me.invulnerable) {
            return this.Done("I'm invulnerable!!");
        }

        const { defend: shouldDefend, retreat: shouldRetreat } = me.getIntentionInterface().shouldBeDefensive(me);
        const threat = me.getVisionInterface().getPrimaryKnownThreat();
        const threatEnt = threat?.target;

        const reachedThresholds = threatEnt === undefined || (
            (
                !this._hasMinRange
                || me.getRangeSquaredTo(threatEnt) > this._sqMinRange
            ) && (
                !this._hasMinFlyTime
                || !threatEnt.isPlayer
                || me.getFlyTimeForTarget(threatEnt) > this._minFlyTime
            )
        );

        if (shouldRetreat !== QueryResult.Yes) {
            if (reachedThresholds) {
                if (shouldDefend === QueryResult.Yes) {
                    return this.ChangeTo(
                        new HoldPosition(me),
                        "No longer need to retreat, but still need to defend"
                    );
                } else {
                    const dtResult = this.manageDowntime(
                        threatEnt,
                        {
                            noNextHandle: "No longer need to retreat, dth pool exhausted",
                            handleInvalid: "No longer need to retreat, dth invalid",
                            whyRestarting: "No longer need to retreat",
                            handleTerminated: "No longer need to retreat, dth done"
                        }
                    );

                    if (dtResult !== undefined) {
                        return dtResult;
                    }
                }
            }
        }

        if (me.downtime.currentHandle === undefined) {
            me.equipBestWeaponForThreat(threat);
        }

        if (
            (
                me.lastNavArea === this._coverArea
                && Geometry.distanceSquared(me.position, this._currentPath.getEndPosition()) < 64 // < magic
            )
            || threat === undefined
        ) {
            // we are now in cover

            if (threat !== undefined) {
                if (me.targetHasLosToMe(threat.target)) {
                    // they can shoot me!

                    if (this.findNewCover(me, threat.lastKnownPosition)) {
                        return this.Continue();
                    } else {
                        return this.Done("My cover is exposed, and no other cover exists");
                    }
                }
            }

            if (!reachedThresholds) {
                // need to find new cover, not far enough
                if (this.findNewCover(me, threat?.lastKnownPosition)) {
                    this._retreatPath?.invalidate();
                    this._retreatPath = undefined;
                    return this.Continue();
                } else {
                    if (this._retreatPath !== undefined) {
                        this._retreatPath.invalidate();
                        this._retreatPath.destroy();
                    }

                    this._retreatPath = new RetreatPath(this.actor.game.map.navMesh);
                    this._path.invalidate();
                }
            }

            const waitInCoverTimer = this._waitInCoverTimer;
            if (!waitInCoverTimer.hasStarted()) {
                waitInCoverTimer.start(this.hideDuration);
            } else if (waitInCoverTimer.isElapsed()) {
                const dtResult = this.manageDowntime(
                    threatEnt,
                    {
                        noNextHandle: "Been in cover long enough, no pending downtime actions",
                        handleInvalid: "Been in cover long enough, dth invalid",
                        whyRestarting: "Been in cover long enough",
                        handleTerminated: "Been in cover long enough, dth done"
                    }
                );

                if (dtResult !== undefined) {
                    return dtResult;
                }

                return this.Done("Been in cover long enough");
            }
        } else {
            // not in cover yet
            me.downtime.invalidateIfTerminated("Seeking cover");

            if (!this._repathTimer.hasStarted()) {
                this._repathTimer.start(random(300, 500));
            } else if (this._repathTimer.isElapsed()) {
                this._repathTimer.start(random(300, 500));

                if (
                    !doesHitLine(
                        me.game.grid,
                        threat.lastKnownPosition,
                        this._path.getEndPosition(),
                        tfBlockBullets(undefined, false, true),
                        me.layer,
                        Layers.Adjacent
                    )
                ) {
                    // my destination is visible to the enemy, should find a new one…
                    this.findNewCover(me, threat.lastKnownPosition);
                }

                //     shouldn't really happen
                //  ____________^^^^_____________
                if (this._coverArea === undefined && !this.findNewCover(me, threat.lastKnownPosition)) {
                    return this.Done("No cover available");
                }

                if (me.getLocomotionInterface().getStuckDuration() > 500) {
                    // stuck
                    this.findNewCover(me, threat.lastKnownPosition);
                    return this.Continue();
                }

                this._retreatPath?.invalidate();
                this._path.computeToPos(
                    me,
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    this._coverArea!.center,
                    makePathCost(me, RouteType.Retreat, { min: 4, /* < magic */ allowIndestructibles: false })
                );
            }

            if (this._retreatPath !== undefined) {
                this._retreatPath.update(this.actor, threat.target);
            } else {
                this._path.update(me);
            }
        }

        return this.Continue();
    }

    override shouldHurry(me: PlayerBot): QueryResult { return QueryResult.Yes; }

    override invokeStuck(): EventDesiredResult<PlayerBot> {
        if (this._stuckTimer.hasStarted()) {
            if (
                this._stuckTimer.isElapsed()
                && !this.findNewCover(this.actor, this.hideFrom)
            ) {
                return this.tryDone(EventResultPriorityType.Try, "Couldn't find new cover after getting stuck");
            }
        } else {
            this._stuckTimer.start(500);
        }
        return this.tryContinue();
    }

    override invokeUnStuck(): EventDesiredResult<PlayerBot> {
        this._stuckTimer.invalidate();
        return this.tryContinue();
    }

    private findNewCover(me: PlayerBot, hideFrom?: Vector): boolean {
        this._coverArea = this.findCoverArea(me, hideFrom, this.maxRange);
        return this._coverArea !== undefined;
    }

    private findCoverArea(me: PlayerBot, hideFrom?: Vector, maxRange = 92): NavArea | undefined {
        const search = new SearchForCover(me, hideFrom, maxRange);
        searchSurroundingAreas(me.lastNavArea, search, me.id);

        const coverAreas = search.candidates;
        if (coverAreas.length === 0) {
            return;
        }

        // pick among the 10 closest areas to reduce clumping
        return coverAreas[random(0, Numeric.min(10, coverAreas.length) - 1)][0];
    }

    override destroy(): void {
        super.destroy();

        this._coverArea = undefined;
        this.hideFrom = undefined;

        this._path.destroy();
        // @ts-expect-error destructor
        this._path = undefined;

        // @ts-expect-error destructor
        this._waitInCoverTimer = undefined;
        // @ts-expect-error destructor
        this._stuckTimer = undefined;

        this._retreatPath?.destroy();
        this._retreatPath = undefined;
    }

    override getName(): string { return "RetreatToCover"; }
}

class SearchForCover extends SearchSurroundingAreas {
    readonly me: PlayerBot;
    // aliases for convince
    readonly vision: BotVision;
    readonly myPos: Vector;

    protected _minExposureCount: number;
    maxRange: number;
    hideFrom?: Vector;

    candidates: Array<readonly [NavArea, number]>;
    //                          ^^^^^^^  ^^^^^^
    //                           area     score

    protected _maxCandidates = 10;
    protected _sorted = false;

    constructor(
        me: PlayerBot,
        hideFrom?: Vector,
        maxRange = 92
    ) {
        super();
        this.me = me;
        this.vision = me.getVisionInterface();
        this.myPos = me.position;

        this._minExposureCount = Number.MAX_SAFE_INTEGER;
        this.maxRange = maxRange;
        this.hideFrom = hideFrom;
        this.candidates = [];
    }

    evaluateArea(
        area: NavArea,
        priorArea: NavArea | undefined,
        travelDistanceSoFar: number
    ): boolean {
        // can't hide in an area that's blocked
        if (area.isBlocked) return true;

        let reject = false;
        let score = 0; // low = good
        if (area.isWater) score = 5; // water is bad

        this.vision.forEachKnownEntity(
            ent => {
                const enemyEnt = ent.target;
                if (!this.me.isEnemy(enemyEnt)) { return true; }

                /*
                               | in-range | out of range
                 --------------|----------|-------------
                 line-of-sight |  AWFUL   |    okay
                    no los     |   meh    |    good
                                   ^^^
                                   use target distance as secondary metric

                ranges/distances:

                for sentries, it's hit-or-miss. in-range is "VERY BAD", outside is "okay"
                for players, it's based on active weapon.

                */

                const dist = Geometry.distance(ent.lastKnownPosition, area.center);
                const enemyHasLos = this.me.targetHasLosToMe(enemyEnt);

                let inRangeOfEnemy = false;

                if (enemyEnt.isPlayer) {
                    const item = enemyEnt.activeItem;

                    // FIXME harmonize this with PlayerBot attack ranges (which in turn need improvement)
                    switch (item.category) {
                        case DefinitionType.Gun: {
                            inRangeOfEnemy = dist <= item.definition.ballistics.range * 0.5;
                            break;
                        }
                        case DefinitionType.Melee: {
                            inRangeOfEnemy = dist <= item.definition.radius * 2 * enemyEnt.sizeMod + 4;
                            break;
                        }
                        case DefinitionType.Throwable: {
                            // yes, the grenades take time to cook, and we could check that
                            // but we're retreating anyways, so it doesn't super matter
                            inRangeOfEnemy = dist <= 1.1 * item.definition.physics.maxThrowDistance;
                            //                       ^^^ rough approximation of splash damage + grenade overshoot
                            break;
                        }
                    }
                } else {
                    const sentry = enemyEnt.castTo(TFBuildingType.Sentry);

                    if (sentry?.detectionHitbox.isPointInside(this.myPos)) {
                        // yea, the sentry might be disabled/out of ammo
                        // but we're retreating anyways, so let's not stick around
                        // screw this area
                        reject = true;
                    }
                }

                // score amounts are heuristics
                if (inRangeOfEnemy && enemyHasLos) {
                    // very bad area
                    reject = true;
                } else if (inRangeOfEnemy !== enemyHasLos) {
                    // one or the other; probably not very good area

                    if (inRangeOfEnemy) {
                        // in-range, but no line-of-sight
                        // use distance as a secondary metric
                        score += 15 - dist / 200;
                    } else {
                        // out-of-range with line-of-sight
                        // this is not ideal, but okay
                        score += 10 - dist / 500;
                    }
                }
                // neither

                return true;
            }
        );

        if (reject) return true;

        const candidates = this.candidates;
        const curLength = candidates.length;

        if (curLength < this._maxCandidates) {
            // initial fill, don't sort for now

            candidates.push([area, score]);
            this._sorted = false;
        } else if (curLength === this._maxCandidates) {
            if (this._sorted) {
                // the list is already sorted, determine where this new guy should go

                // not empty
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                const last = candidates.at(-1)!;

                if (score >= last[1]) {
                    // we are larger than the entire list, so don't add (since we only keep
                    // the smallest entries)
                    return true;
                }

                if (score <= candidates[0][1]) {
                    // special case: if we're smaller than the first area, insert at the start and pop
                    candidates.unshift([area, score]);
                    // @ts-expect-error destructor (kinda)
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    candidates.pop()!.length = 0;
                } else {
                    // @ts-expect-error destructor (kinda)
                    last.length = 0;
                    // no need to explicitly call pop, copyWithin does it for us

                    // otherwise just traverse to find where to insert
                    for (let i = 0; i < this._maxCandidates; ++i) {
                        const cand = candidates[i];

                        if (score <= cand[1]) {
                            // insert here (and shift everything else)
                            candidates.copyWithin(i + 1, i);
                            candidates[i] = [area, score];
                            break;
                        }
                    }
                }
            } else {
                candidates.push([area, score]);
                // this is the first time we've gone over
                // we have maxCandidates + 1 elements, so sort & pop
                candidates.sort(([, a], [, b]) => a - b);

                // @ts-expect-error destructor (kinda)
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                candidates.pop()!.length = 0;
                this._sorted = true;
            }
        }

        return true;
    }

    override postSearch(): void {
        if (!this._sorted) {
            this.candidates.sort(([, a], [, b]) => a - b);
        }
    }

    override shouldSearch(
        adjArea: NavArea | undefined,
        currentArea: NavArea | undefined,
        travelDistanceSoFar: number
    ): boolean {
        return travelDistanceSoFar <= this.maxRange;
    }

    override destroy(): void {
        super.destroy();

        // @ts-expect-error destructor
        this.me = undefined;
        this.candidates.length = 0;

        // @ts-expect-error destructor
        this.candidates = undefined;
    }
}
