import { GameConstants, Layers, type ObjectCategory } from "@common/constants";
import { doesHitLine, traceLine, type WithHitbox } from "@common/utils/gameHelpers";
import { CircleHitbox, HitboxType, type Hitbox, type RectangleHitbox } from "@common/utils/hitbox";
import { Logger } from "@common/utils/logging";
import { Angle, Geometry, Numeric } from "@common/utils/math";
import { deleteAndDestroy } from "@common/utils/misc";
import { random, randomFloat } from "@common/utils/random";
import { tfBlockBullets, tfBlockPlayers } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import { NavTraverseType } from "@nav/direction";
import type { NavArea } from "@nav/navArea";
import { PathResultType, Segment } from "@nav/path/path";
import { PathFollower } from "@nav/path/pathFollow";
import type { Building } from "../../objects/building";
import type { GameObject, ObjectMapping } from "../../objects/gameObject";
import { ASSERT } from "../../utils/debug";
import { Action } from "../action";
import { EventResultPriorityType, type ActionResult, type EventDesiredResult } from "../behavior";
import { Difficulty, type PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { nb_debug_downtime } from "../debugControl";
import type { GameplayEntity } from "../knownEntity";
import { CountdownTimer } from "../util/countdownTimer";
import { DowntimeActionType } from "../util/downtime/downtimeManager";
import { DthRetryResult } from "../util/downtime/handlePool";
import { MeleeAttack } from "./meleeAttack";
import { RetreatToCover } from "./retreatToCover";

interface BlockerData {
    hitbox: Hitbox
    entity: GameObject
}

export class HoldPosition extends Action<PlayerBot> {
    _oppositionPath: OppositionPath;
    _repathTimer: CountdownTimer;

    _blocker?: BlockerData;

    _stopDefending: CountdownTimer;

    protected static readonly blockerFilter = tfBlockPlayers<ObjectMapping>();
    protected static readonly losFilter = tfBlockBullets<ObjectMapping>(undefined, false, true);

    static getRepathDuration(bot: PlayerBot): number {
        if (bot.isCheating) return 0;

        switch (bot.difficulty) {
            case Difficulty.Easy: return 1e3;
            case Difficulty.Normal: return 500;
            case Difficulty.Hard: return 200;
            case Difficulty.Expert: return 100;
            case Difficulty.Cheating: return 0;
        }

        return 200;
    }

    scanRange: number;
    protected readonly _scanHitbox: CircleHitbox;

    constructor(actor: PlayerBot, opts?: { scanRange?: number }) {
        super(actor);

        this._oppositionPath = new OppositionPath(actor.game.map.navMesh);
        this._repathTimer = new CountdownTimer(actor.game);
        this.scanRange = opts?.scanRange ?? 30;
        this._scanHitbox = new CircleHitbox(this.scanRange);

        this._stopDefending = new CountdownTimer(actor.game);
    }

    override onStart(priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._repathTimer.start(random(50, 100));
        this._oppositionPath.setGoalTolerance(3);
        return super.onStart(priorAction);
    }

    override onSuspend(interruptingAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._oppositionPath.invalidate();
        return super.onSuspend(interruptingAction);
    }

    /**
     * @returns
     * - `true`: Blocker found
     * - `false`: No blocker found
     */
    forceReevaluateBlocker(): boolean {
        this._oppositionPath.invalidate();
        this._blocker = this.findBlocker(this._blocker);

        if (this._blocker === undefined) return false;

        this._oppositionPath.setTarget(this._blocker.hitbox);
        return true;
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const threat = me.getVisionInterface().getPrimaryThreat();

        if (threat?.target === undefined) {
            const currentHandle = me.downtime.currentHandle;
            if (currentHandle === undefined) {
                const nextHandle = me.downtime.takeNextHandle();

                if (nextHandle !== undefined) {
                    nextHandle.start("Nothing to hide from");
                    return this.Continue();
                } else {
                    return this.Done("Nothing to hide from, no pending downtime actions");
                }
            } else if (currentHandle.valid) {
                currentHandle.retryIfStalled("Nothing to hide from");

                if (!me.downtime.invalidateIfTerminated()) {
                    return this.Continue();
                }

                return this.Done("Nothing to hide from, dth done");
            }

            return this.Done("Nothing to hide from, dth invalid");
        }

        const threatEnt = threat.target;
        const { defend: shouldDefend, retreat: shouldRetreat } = me.getIntentionInterface().shouldBeDefensive(me);

        if (shouldRetreat === QueryResult.Yes) {
            return this.ChangeTo(
                new RetreatToCover(
                    me,
                    {
                        hideFrom: threat?.lastKnownPosition
                    }
                ),
                "I should retreat!"
            );
        } else if (shouldDefend !== QueryResult.Yes) {
            if (shouldDefend === QueryResult.Undefined) {
                if (!this._stopDefending.hasStarted()) {
                    this._stopDefending.start(random(700, 1500));
                }
            }

            if (
                shouldDefend === QueryResult.No
                || this._stopDefending.isElapsed()
            ) {
                const currentHandle = me.downtime.currentHandle;

                if (currentHandle === undefined) {
                    const nextHandle = me.downtime.peekNextHandle();

                    if (nextHandle === undefined) {
                        return this.Done("No need to be defensive anymore");
                    }

                    const out = { minRange: 0 };
                    if (
                        me.shouldExecuteDowntimeHandle(nextHandle.handle, threatEnt, out)
                        && (!threatEnt.isPlayer || !me.downtime.threatTooCloseForHandle(nextHandle.handle, threatEnt))
                    ) {
                        nextHandle.take();
                        return this.Continue();
                    }

                    return this.ChangeTo(
                        new RetreatToCover(
                            me,
                            {
                                hideFrom: threat.lastKnownPosition,
                                minRange: out.minRange
                            }
                        ),
                        "Retreating to use dth at acceptable range"
                    );
                } else {
                    if (!currentHandle.valid) {
                        return this.Done("No need to defend, dth invalid");
                    }

                    if (currentHandle.isStalled()) {
                        const out = { minRange: 0 };
                        if (
                            me.shouldExecuteDowntimeHandle(currentHandle, threatEnt, out)
                            && (!threatEnt.isPlayer || !me.downtime.threatTooCloseForHandle(currentHandle, threatEnt))
                        ) {
                            currentHandle.retryIfStalled("Target far enough away");
                        }
                    } else {
                        if (me.downtime.invalidateIfDone()) {
                            return this.Done("No need to defend, dth done");
                        }
                        return this.Continue();
                    }
                }
            }
        }

        if (this._blocker !== undefined) {
            const entity = this._blocker.entity;

            if (
                entity.dead
                || (entity.isObstacle && !entity.collidable)
            ) {
                const range = this.scanRange;
                this.scanRange /= 3;
                this.forceReevaluateBlocker();
                this.scanRange = range;

                if (this._blocker === undefined) {
                    me.downtime.reclaimDispatched("Running away cuz blocker destroyed/too far");

                    return this.ChangeTo(
                        new RetreatToCover(
                            me,
                            {
                                hideFrom: threat?.lastKnownPosition
                            }
                        ),
                        "Current blocker destroyed/too far"
                    );
                }
            }
        }

        if (this._blocker === undefined && !this.forceReevaluateBlocker()) {
            return this.Done("Couldn't find any suitable cover to hide around");
        }

        if (this._repathTimer.isElapsed()) {
            this._repathTimer.start(randomFloat(0.9, 1.1) * HoldPosition.getRepathDuration(me));

            if (
                !this._oppositionPath.recalculate(me, threatEnt)
                && !this._oppositionPath.isValid()
            ) {
                return this.Done("Failed to compute opposition path");
            }
        }

        const grid = me.game.grid;
        const blockingLos = traceLine(
            grid,
            me.position,
            threatEnt.position,
            HoldPosition.losFilter,
            me.layer,
            Layers.Adjacent
        )?.object;

        const _blocker = this._blocker;
        let blockedByBlocker = blockingLos !== undefined
            && _blocker?.entity === blockingLos;

        if (blockedByBlocker) {
            // the line connecting the two centers is blocked by the blocker
            // so now we have to double-check using lines that graze our hitbox
            // do some math to figure out the start/end point of such lines

            const { x: x0, y: y0 } = me.position;
            const { x: x1, y: y1 } = threatEnt.position;

            /*
                for the nerds: consider the line L passing through (x0, y0) and (x1, y1)
                now draw a line M perpendicular to M at (x0, y0)
                this segment intersects the circle at two points which are approximations
                of the points we want. this approximation gets better as the distance between
                the two increases
                https://www.desmos.com/calculator/r0eval26tb

                you can math out how to get the exact points
                https://www.desmos.com/calculator/srn11td9cq

                but it's sorta overkill
            */

            const dx = x1 - x0;
            const dy = y1 - y0;
            const d = Math.sqrt(dx ** 2 + dy ** 2);
            const r = me.sizeMod * GameConstants.player.radius;

            const fx = r * dx / d;
            const fy = r * dy / d;

            const ptA = Vec.create(x0 + fy, y0 - fx);
            const ptB = Vec.create(x0 - fy, y0 + fx);

            // pick one arbitrarily
            const traceA = traceLine(
                grid,
                ptA,
                threatEnt.position,
                HoldPosition.losFilter,
                me.layer,
                Layers.Adjacent
            )?.object;

            blockedByBlocker = traceA !== undefined
                && _blocker?.entity === traceA;

            if (blockedByBlocker) {
                // if that one is also registering as 'blocked', then check the third
                const traceB = traceLine(
                    grid,
                    ptB,
                    threatEnt.position,
                    HoldPosition.losFilter,
                    me.layer,
                    Layers.Adjacent
                )?.object;

                blockedByBlocker = traceB !== undefined
                    && _blocker?.entity === traceB;

                // if blockedByBlocker is still true, then we can be certain that the opponent has no way
                // to see our hitbox; thus we veritably are blocked
            }
        }

        if (
            !blockedByBlocker
            || Geometry.distanceSquared(me.position, this._oppositionPath.getEndPosition()) > 9 // < magic
        ) {
            this._oppositionPath.update(me);
        }

        if (me.downtime.currentHandle === undefined) {
            me.equipBestWeaponForThreat(threat);
        }

        if (blockedByBlocker) {
            const currentHandle = me.downtime.currentHandle;

            if (currentHandle === undefined) {
                const nextHandle = me.downtime.peekNextHandle();

                if (nextHandle === undefined) {
                    return this.Continue();
                }

                const out = { minRange: -1, minFlyTime: -1 };
                if (
                    me.shouldExecuteDowntimeHandle(nextHandle.handle, threatEnt, out)
                    && (
                        !threatEnt.isPlayer
                        || !me.downtime.threatTooCloseForHandle(nextHandle.handle, threatEnt, out)
                    )
                ) {
                    nextHandle.take();
                    return this.Continue();
                } else if (nb_debug_downtime) {
                    Logger.log(`Refusing to start handle ${nextHandle.handle.getName()}`);
                }

                return this.ChangeTo(
                    new RetreatToCover(
                        me,
                        {
                            hideFrom: threat.lastKnownPosition,
                            minRange: out.minRange,
                            minFlyTime: out.minFlyTime
                        }
                    ),
                    `Blocked, but retreating to use dth at acceptable range ${out.minFlyTime}`
                );
            } else {
                DEBUG: ASSERT(currentHandle.valid, "Invalid handle");
                if (currentHandle.isStalled()) {
                    const out = { minRange: 0, minFlyTime: 0 };
                    if (
                        me.shouldExecuteDowntimeHandle(currentHandle, threatEnt, out)
                        && (
                            !threatEnt.isPlayer
                            || !me.downtime.threatTooCloseForHandle(currentHandle, threatEnt)
                        )
                    ) {
                        currentHandle.retryIfStalled("No longer need to defend");
                        return this.Continue();
                    }
                    return this.ChangeTo(
                        new RetreatToCover(
                            me,
                            {
                                hideFrom: threat.lastKnownPosition,
                                minRange: out.minRange,
                                minFlyTime: out.minFlyTime
                            }
                        ),
                        "Blocked, but retreating to restart dth at acceptable range"
                    );
                } else if (me.downtime.invalidateIfTerminated()) {
                    return this.Done("No longer need to defend, dth terminated");
                }

                if (
                    threatEnt.isPlayer
                    && threatEnt.activeItem.isGun
                    && threatEnt.activeItem.ammo > 0
                ) {
                    if (
                        currentHandle.type !== DowntimeActionType.Reload
                        && this.actor.downtime.threatTooCloseForHandle(currentHandle, threatEnt)
                    ) {
                        currentHandle.cancel("Target too close");
                    }
                } else if (
                    currentHandle.retryIfStalled("Reached desired blocker") === DthRetryResult.WasntStalled
                    && me.downtime.invalidateIfDone()
                ) {
                    // we are still holding this position, so pick a new downtime action
                    me.downtime.startNextHandle("Still holding, taking next dth");
                }
            }
        } else {
            if (me.isThreatFiringAtMe(threatEnt)) {
                if (me.downtime.currentHandle?.isStarted()) {
                    me.downtime.currentHandle.cancel("Immediate danger");
                }

                if (me.isDistanceLessThan(threatEnt, me.getDesiredRangeForWeapon(me.inventory.weapons[2]))) {
                    return this.SuspendFor(new MeleeAttack(me), "Enemy too close");
                } else if (
                    Geometry.distanceSquared(me.position, threatEnt.position) < 225
                    && !this.forceReevaluateBlocker()
                ) {
                    me.downtime.reclaimDispatched("Running away because blocker compromised");

                    return this.ChangeTo(
                        new RetreatToCover(
                            me,
                            {
                                hideFrom: threat?.lastKnownPosition
                            }
                        ),
                        "Current blocker compromised"
                    );
                }
            }
        }

        return this.Continue();
    }

    override invokeStuck(): EventDesiredResult<PlayerBot> {
        if (!this.forceReevaluateBlocker()) {
            return this.tryDone(EventResultPriorityType.Try, "Couldn't find any suitable cover to hide around");
        }

        return this.tryContinue();
    }

    protected findBlocker(out?: BlockerData): BlockerData | undefined {
        const selfEnt = this.actor;

        let closestSqDist = Number.MAX_VALUE;
        let blocker: GameObject | undefined;
        let hitbox: Hitbox | undefined;

        this._scanHitbox.radius = this.scanRange;
        Vec.copyInto(this._scanHitbox.position, selfEnt.position);

        const grid = selfEnt.game.grid;
        const pad = 2 * selfEnt.sizeMod * GameConstants.player.radius;

        const checkPaddedArea = (
            hitbox: Hitbox,
            ignoreList: readonly GameObject[],
            out?: { matched?: GameObject }
        ): boolean => {
            let padded: Hitbox;
            switch (hitbox.type) {
                case HitboxType.Circle: {
                    if (hitbox.radius < 0.4 * pad) {
                        // diameter of hitbox < 80% player size, reject because too small
                        return true;
                    }

                    padded = hitbox.clone();
                    padded.radius += pad;
                    break;
                }
                case HitboxType.Group:
                case HitboxType.Polygon: {
                    padded = hitbox.toRectangle();
                }
                // fallthrough
                // eslint-disable-next-line no-fallthrough
                case HitboxType.Rect: {
                    padded ??= hitbox.clone() as RectangleHitbox;
                    DEBUG: ASSERT(padded.type === HitboxType.Rect, `checkPaddedArea: padder is not rectangular ('${HitboxType[padded.type]}')`);
                    DEBUG: ASSERT(padded !== hitbox, "checkPaddedArea: padded === hitbox");

                    const width = padded.max.x - padded.min.x;
                    const height = padded.max.y - padded.min.y;
                    if (width < 0.8 * pad || height < 0.8 * pad) {
                        // width/height < 80% of player size, reject because too small
                        return true;
                    }

                    padded.min.x -= pad;
                    padded.min.y -= pad;
                    padded.max.x += pad;
                    padded.max.y += pad;
                    break;
                }
            }

            return grid.test(
                padded,
                object => object.hitbox !== undefined
                    && object.layer === selfEnt.layer
                    && !ignoreList.includes(object as WithHitbox<ObjectMapping>)
                    && HoldPosition.blockerFilter(object as WithHitbox<ObjectMapping>)
                    && padded.collidesWith(object.hitbox)
                    && !padded.contains(object.hitbox),
                out
            );
        };

        const nearObjects = grid.intersectsHitbox(this._scanHitbox, selfEnt.layer);
        const potentialLoneBlockers: Array<ObjectMapping[ObjectCategory.Obstacle | ObjectCategory.TFBuilding]> = [];
        const potentialBlockerGroups: Array<readonly [parent: Building, blocker: RectangleHitbox | CircleHitbox]> = [];

        for (const obj of nearObjects) {
            if (
                (obj.isObstacle || obj.isTFBuilding)                           // not an obstacle
                && obj.hitbox !== undefined                                    // no hitbox
                && HoldPosition.blockerFilter(obj)                             // doesn't block players
                && (!obj.isObstacle || obj.definition.explosion === undefined) // explodes
            ) {
                potentialLoneBlockers.push(obj);
                continue;
            }

            if (
                obj.isBuilding
                && obj.blockingGroups?.length
            ) {
                potentialBlockerGroups.push(...obj.blockingGroups.map(g => [obj, g] as const));
                continue;
            }
        }

        for (const obj of potentialLoneBlockers) {
            if (
                doesHitLine(                                               // we can't reach blocker
                    grid,
                    selfEnt.position,
                    obj.position,
                    tfBlockPlayers(obj),
                    selfEnt.layer,
                    Layers.Equal
                )
                || checkPaddedArea(obj.hitbox, [obj])                      // path around the obstacle is blocked
            ) continue;
            const sqDist = Geometry.distanceSquared(obj.position, selfEnt.position);

            if (sqDist < closestSqDist) {
                closestSqDist = sqDist;
                blocker = obj;
                hitbox = obj.hitbox;
            }
        }

        for (const [parent, group] of potentialBlockerGroups) {
            const center = group.getCenter();
            if (
                checkPaddedArea(group, [parent]) // path around the group is blocked
            ) {
                continue;
            }

            const sqDist = Geometry.distanceSquared(center, selfEnt.position);

            if (sqDist < closestSqDist) {
                closestSqDist = sqDist;
                blocker = parent;
                hitbox = group;
            }
        }

        if (blocker !== undefined) {
            DEBUG: ASSERT(hitbox !== undefined, "findBlocker: Nullability of 'hitbox' doesn't match 'blocker'");

            if (out === undefined) {
                out = { hitbox, entity: blocker };
            } else {
                out.hitbox = hitbox;
                out.entity = blocker;
            }
        }

        return out;
    }

    override destroy(): void {
        super.destroy();

        this._oppositionPath.destroy();

        // @ts-expect-error destructor
        this._oppositionPath = undefined;

        // @ts-expect-error destructor
        this._repathTimer = undefined;

        if (this._blocker !== undefined) {
            // @ts-expect-error destructor
            this._blocker.entity = undefined;
            this._blocker = undefined;
        }

        // @ts-expect-error destructor
        this._stopDefending = undefined;

        // @ts-expect-error destructor
        this._scanHitbox = undefined;
    }

    override getName(): string { return "HoldPosition"; }
}

class OppositionPath extends PathFollower {
    protected _target: Hitbox | undefined;

    setTarget(target?: Hitbox): void {
        this._target = target;
    }

    /**
     * @returns Whether path calculation succeeded
     */
    recalculate(me: PlayerBot, threatEnt: GameplayEntity): boolean {
        if (this._target === undefined) return false;

        this.invalidate();
        deleteAndDestroy(this._path);

        const startArea = me.lastNavArea;
        if (startArea === undefined) {
            this.onPathChanged(me, PathResultType.NoPath);
            return false;
        }

        const blocker = this._target;
        switch (blocker.type) {
            case HitboxType.Circle: {
                if (!this._calculateForCircle(
                    me,
                    threatEnt,
                    startArea,
                    blocker
                )) { return false; }
                break;
            }
            case HitboxType.Rect: {
                if (!this._calculateForAabb(
                    me,
                    threatEnt,
                    startArea,
                    blocker
                )) { return false; }
                break;
            }
            case HitboxType.Group:
            case HitboxType.Polygon: {
                // wehhh

                if (!this._calculateForAabb(
                    me,
                    threatEnt,
                    startArea,
                    blocker.toRectangle()
                )) { return false; }
                break;
            }
        }

        // this.optimize(me);
        // no point in optimizing, these paths are usually short enough

        this.postProcess();
        this.onPathChanged(me, PathResultType.CompletePath);

        return true;
    }

    private _calculateForCircle(
        me: PlayerBot,
        threatEnt: GameplayEntity,
        startArea: NavArea,
        hitbox: CircleHitbox
    ): boolean {
        const origin = me.position;
        const threatPos = threatEnt.position;
        const blockerPos = hitbox.position;

        const threatToBlocker = Vec.sub(threatPos, blockerPos);
        const dist = hitbox.radius + me.sizeMod * GameConstants.player.radius;
        const target = Vec.addInPlace(Vec.scale(threatToBlocker, -dist / Vec.length(threatToBlocker)), blockerPos);

        const angStart = Angle.betweenPoints(origin, blockerPos);
        const angEnd = Angle.betweenPoints(target, blockerPos);

        const angleDiff = Angle.minimize(angStart, angEnd);
        const diffAbs = Math.abs(angleDiff);

        const spacer = Vec.create(dist, 0);
        const angleStep = (angleDiff < 0 ? -1 : 1) * Math.acos(1 - ((5 / dist) ** 2) / 2);
        //                                                           ^
        //                                                           |
        // for segment construction, just place points               |
        // around the circle such that the arc distance              |
        // between them doesn't exceed roughly this number ----------|
        // yes that number is magic, it's the number where "bots stop getting stuck on circles"

        const steps = (diffAbs / Math.abs(angleStep)) | 0;

        this._path.push(new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(origin)));

        let ang = angStart;
        let count = 1;
        let last = this._path[0];
        for (let i = 0; i < steps; ++i) {
            ang = Angle.normalize(ang + angleStep);
            const segment = new Segment(
                startArea,
                NavTraverseType.NumTraverseTypes,
                Vec.addInPlace(Vec.rotate(spacer, ang), blockerPos)
            );

            this._path[count] = segment;
            last = this._path[count - 1];
            segment._prev = last;
            last._next = segment;
            ++count;
        }

        {
            const toTarget = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(target));
            toTarget._prev = last;
            last._next = toTarget;
            this._path.push(toTarget);
            ++count;
        }

        this._segmentCount = count;
        return true;
    }

    private _calculateForAabb(
        me: PlayerBot,
        threatEnt: GameplayEntity,
        startArea: NavArea,
        hitbox: RectangleHitbox
    ): boolean {
        const origin = me.position;
        const threatPos = threatEnt.position;

        const padding = me.sizeMod * GameConstants.player.radius;

        const {
            min: { x: minX, y: minY },
            max: { x: maxX, y: maxY }
        } = hitbox;

        const lx = threatPos.x < minX;
        const rx = threatPos.x > maxX;
        const uy = threatPos.y < minY;
        const by = threatPos.y > maxY;

        // clamp to rect bounds (using the booleans we've already computed)
        const closestToThreat = Vec.create(
            lx ? minX : rx ? maxX : threatPos.x,
            uy ? minY : by ? maxY : threatPos.y
        );

        // do a 180° rotation of that point w.r.t. the box's center

        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;

        const target = Vec.create(
            2 * cx - closestToThreat.x,
            2 * cy - closestToThreat.y
        );

        // add padding in correct direction(s)

        // lx => "threat is to the left" => "target is to the right" => target.x += padding
        // similar logic applies to other checks

        if (lx) { target.x += padding; }
        if (rx) { target.x -= padding; }
        if (uy) { target.y += padding; }
        if (by) { target.y -= padding; }

        // for segment construction, place nodes at any corners along
        // our path to make sure the bot doesn't walk 'into' the box
        // this effectively boils down to making segments that only move in x or y

        // note that, at most, we'll have to insert two of these "corner" nodes
        // because of that, we can kinda just brute-force things, no loops needed

        // the closest point that's strictly on the path
        const closestToSelf = Vec.create(
            Numeric.clamp(origin.x, minX - padding, maxX + padding),
            Numeric.clamp(origin.y, minY - padding, maxY + padding)
        );

        const originNode = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(origin));
        this._path.push(originNode);

        let count = 1;
        let last = originNode;

        // only add a node for 'closestToSelf' if we're sufficiently far from it (aka not on the path)
        if (Geometry.distanceSquared(closestToSelf, origin) > 0.25) {
            const startNode = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(closestToSelf));

            originNode._next = startNode;
            startNode._prev = originNode;

            this._path.push(startNode);
            last = startNode;
            ++count;
        }

        const diffX = target.x - closestToSelf.x;
        const diffY = target.y - closestToSelf.y;

        if (Math.abs(diffX) > 0.1 || Math.abs(diffY) > 0.1) {
            // difference isn't straight; add corner nodes

            // where the starting node is w.r.t. to the box tells us
            // which corner we may have to insert

            const isLR = closestToSelf.x < minX || closestToSelf.x > maxX;
            const corner = Vec.clone(closestToSelf);
            const paddedMinX = minX - padding;
            const paddedMaxX = maxX + padding;
            const paddedMinY = minY - padding;
            const paddedMaxY = maxY + padding;

            const paddedMinParr = isLR ? paddedMinY : paddedMinX;
            const paddedMaxParr = isLR ? paddedMaxY : paddedMaxX;
            const comp = isLR ? corner.y + diffY : corner.x + diffX;

            // do we need two corners?
            if (paddedMinParr < comp && comp < paddedMaxParr) {
                if (isLR) {
                    corner.y = closestToSelf.y > cy ? paddedMaxY : paddedMinY;
                } else {
                    corner.x = closestToSelf.x > cx ? paddedMaxX : paddedMinX;
                }

                const fstCorner = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(corner));
                fstCorner._prev = last;
                last._next = fstCorner;
                this._path.push(fstCorner);
                last = fstCorner;
                ++count;

                if (isLR) {
                    corner.x = target.x;
                } else {
                    corner.y = target.y;
                }

                const sndCorner = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(corner));
                sndCorner._prev = last;
                last._next = sndCorner;
                this._path.push(sndCorner);
                last = sndCorner;
                ++count;
            } else {
                if (isLR) {
                    corner.y += diffY;
                } else {
                    corner.x += diffX;
                }

                const toCorner = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(corner));
                toCorner._prev = last;
                last._next = toCorner;
                this._path.push(toCorner);
                last = toCorner;
                ++count;
            }
        }

        {
            const toTarget = new Segment(startArea, NavTraverseType.NumTraverseTypes, Vec.clone(target));
            toTarget._prev = last;
            last._next = toTarget;
            this._path.push(toTarget);
            ++count;
        }

        this._segmentCount = count;
        return true;
    }

    protected handleObstructions(): Vector | undefined {
        /* no-op; this method seriously messes up bots trying to hug an obstacle */
        return;
    }

    override destroy(): void {
        super.destroy();

        this._target = undefined;
    }
}
