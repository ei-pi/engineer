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
import { RouteType, searchSurroundingAreas, SearchSurroundingAreas } from "@nav/pathfind";
import type { TFBuildingForType } from "../../objects/tfBuilding";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import type { PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { default_cover_wait_time } from "../debugControl";
import type { BotVision } from "../interfaces/botVision";
import { CountdownTimer } from "../util/countdownTimer";

export const enum RetreatReason {
    /**
     * Default; retreating for some unspecified reason, fell free to
     * do anything along the way, so long as you reach the retreat area
     */
    None,
    /**
     * We're retreating because we want to reload
     */
    Reload,
    /**
     * We need to leave asap, it's melee out and run
     */
    Urgency,
    /**
     * We just want space, feel free to abort if the target is
     * deemed sufficiently unable to cause harm (e.g. too far, no
     * line-of-sight, etc)
     */
    Spacing
}

export class RetreatToCover extends Action<PlayerBot> {
    hideDuration: number;
    changeToWhenCovered?: Action<PlayerBot>;
    maxRange: number;
    reason: RetreatReason;
    hideFrom?: Vector;

    _path: PathFollower;
    _repathTimer: CountdownTimer;

    _coverArea?: NavArea;
    _waitInCoverTimer: CountdownTimer;

    _didReload = false;

    constructor(
        actor: PlayerBot,
        {
            hideDuration,
            changeToWhenCovered,
            maxRange,
            reason,
            hideFrom
        }: {
            hideDuration?: number
            changeToWhenCovered?: Action<PlayerBot>
            maxRange?: number
            reason?: RetreatReason
            hideFrom?: Vector
        } = {}
    ) {
        super(actor);

        this.hideDuration = hideDuration ?? -1;
        this.changeToWhenCovered = changeToWhenCovered;
        this.maxRange = maxRange ?? 92;
        this.reason = reason ?? RetreatReason.None;
        this.hideFrom = hideFrom;

        this._path = new PathFollower(actor.game.map.navMesh);
        this._repathTimer = new CountdownTimer(actor.game);
        this._waitInCoverTimer = new CountdownTimer(actor.game);
    }

    override onStart(): ActionResult<PlayerBot> {
        this._path.setMinLookaheadRange(this.actor.getDesiredPathLookaheadRange());

        if (!this.findNewCover(this.actor, this.hideFrom)) {
            return this.Done("No cover available");
        }

        if (this.hideDuration < 0) {
            this.hideDuration = resolveNumericSpecifier(default_cover_wait_time);
        }

        this._waitInCoverTimer.start(this.hideDuration);

        return this.Continue();
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const ent = me.player;

        if (ent.invulnerable) {
            return this.Done("I'm invulnerable!!");
        }

        if (this.shouldRetreat(me) === QueryResult.No) {
            return this.Done("No longer need to retreat");
        }

        const threat = me.getVisionInterface().getPrimaryKnownThreat();

        let isReloading = false;
        switch (this.reason) {
            case RetreatReason.None: {
                me.equipBestWeaponForThreat(threat);
                break;
            }
            case RetreatReason.Reload: {
                if (!ent.isReloading()) {
                    if (me.hasLoadedWeapon() && threat !== undefined && me.isImmediateThreat(threat)) {
                        return this.Done("Don't have time to reload anything else, in immediate danger!");
                    }

                    const reload = me.findNonFullGun("reload-time");
                    if (reload !== undefined) {
                        me.switchTo(reload);
                        me.pressReloadButton();
                    } else {
                        return this.Done("Done reloading");
                    }
                }
                isReloading = true;
                break;
            }
            case RetreatReason.Urgency: {
                me.switchTo(2);
                break;
            }
            case RetreatReason.Spacing: {
                me.equipBestWeaponForThreat(threat);

                if (threat?.target?.isPlayer) {
                    const out = { selfStrength: -1, theirStrength: -1 };
                    const aggression = Numeric.clamp(me.aggressionVsTarget(threat.target, out) * me.aggression, 0, 1);

                    if (
                        me.getIntentionInterface().shouldRetreat(me) !== QueryResult.Yes
                        && out.selfStrength > 0.2
                        && aggression > 0.3
                    ) {
                        if (this.changeToWhenCovered !== undefined) {
                            return this.ChangeTo(this.changeToWhenCovered, "Threat danger sufficiently low, changing to prescribed action");
                        }
                        return this.Done("Threat danger sufficiently low");
                    }
                }
                break;
            }
        }

        if (
            !isReloading
            && ent.activeItem.isGun
            && ent.activeItem.ammoNotFull()
        ) {
            me.pressReloadButton();
            isReloading = true;
        }

        if (
            ent.lastNavArea === this._coverArea
            || threat === undefined
        ) {
            // we are now in cover

            if (threat !== undefined) {
                if (
                    threat.target !== undefined
                    && me.targetHasLosToMe(threat.target)
                ) {
                    // and they can shoot me!

                    if (!this.findNewCover(me, threat.lastKnownPosition)) {
                        return this.Done("My cover is exposed, and no other cover exists");
                    }
                }
            }

            if (this.changeToWhenCovered !== undefined) {
                return this.ChangeTo(this.changeToWhenCovered, "I'm now covered, changing to prescribed action");
            }

            if (isReloading) {
                return this.Continue();
            }

            if (this._waitInCoverTimer.isElapsed()) {
                return this.Done("Been in cover long enough");
            }
        } else {
            // not in cover yet
            this._waitInCoverTimer.reset();

            if (!this._repathTimer.hasStarted()) {
                this._repathTimer.start(random(300, 500));
            } else if (this._repathTimer.isElapsed()) {
                this._repathTimer.start(random(300, 500));

                if (
                    !doesHitLine(
                        ent.game.grid,
                        threat.lastKnownPosition,
                        this._path.getEndPosition(),
                        tfBlockBullets(undefined, false, true),
                        ent.layer,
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

                this._path.computeToPos(
                    me,
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    this._coverArea!.center,
                    makePathCost(me, RouteType.Retreat, { min: 4 })
                );
            }

            this._path.update(me);
        }

        return this.Continue();
    }

    override shouldHurry(me: PlayerBot): QueryResult { return QueryResult.Yes; }

    private findNewCover(me: PlayerBot, hideFrom?: Vector): boolean {
        this._coverArea = this.findCoverArea(me, hideFrom, this.maxRange);
        return this._coverArea !== undefined;
    }

    private findCoverArea(me: PlayerBot, hideFrom?: Vector, maxRange = 92): NavArea | undefined {
        const search = new SearchForCover(me, hideFrom, maxRange);
        searchSurroundingAreas(me.player.lastNavArea, search);

        const coverAreas = search.candidates;
        if (coverAreas.length === 0) {
            return;
        }

        // pick among the 10 closest areas to reduce clumping
        return coverAreas[random(0, Numeric.min(10, coverAreas.length) - 1)][0];
    }

    override destroy(): void {
        super.destroy();

        this.changeToWhenCovered = undefined;
        this._coverArea = undefined;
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
        this.myPos = me.player.position;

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
                if (enemyEnt === undefined || !this.me.isEnemy(enemyEnt)) { return true; }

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
                    if (enemyEnt.tag === TFBuildingType.Sentry) {
                        const sentry = enemyEnt as TFBuildingForType<TFBuildingType.Sentry>;

                        if (sentry.detectionHitbox.isPointInside(this.myPos)) {
                            // yea, the sentry might be disabled/out of ammo
                            // but we're retreating anyways, so let's not stick around
                            // screw this area
                            reject = true;
                        }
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
