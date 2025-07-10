import { Layer, Layers } from "@common/constants";
import { traceRect, type RaycastResponse, type TraceFilterFn } from "@common/utils/gameHelpers";
import { Geometry, Numeric } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { AbstractBot } from "../../bot/core/bot";
import { QueryResult } from "../../bot/core/contextQuery";
import type { GameplayEntity } from "../../bot/core/knownEntity";
import { CountdownTimer } from "../../bot/core/util/countdownTimer";
import type { ObjectMapping } from "../../objects/gameObject";
import type { Obstacle } from "../../objects/obstacle";
import type { Player } from "../../objects/player";
import { ASSERT } from "../debug";
import { traverseFilter } from "../misc";
import type { NavMesh } from "../navMesh";
import { MoveToFailureReason, Path, PathResultType, type Segment } from "./path";

/**
 * A path with extra mechanisms for following it
 */
export class PathFollower extends Path {
    protected _goal: Segment | undefined;
    getCurrentGoal(): Segment | undefined { return this._goal; }

    protected _minLookAheadRange: number;

    /**
     * Do avoidance check more often if we recently avoided smth
     */
    protected readonly _avoidTimer: CountdownTimer;
    /**
     * For waiting for a blocker to move off our path
     */
    protected readonly _waitTimer: CountdownTimer;

    protected _hindrance: GameplayEntity | undefined;
    getHindrance(): GameplayEntity | undefined { return this._hindrance; }

    protected _result: PathResultType;
    getResult(): PathResultType { return this._result; }

    protected _goalTolerance: number;
    setGoalTolerance(tolerance: number): void {
        this._goalTolerance = tolerance;
    }

    // avoidance stuff
    protected _didAvoidCheck: boolean;
    protected _leftFrom: Vector;
    protected _leftTo: Vector;
    protected _isLeftClear: boolean;
    protected _rightFrom: Vector;
    protected _rightTo: Vector;
    protected _isRightClear: boolean;
    protected _hullMin: Vector;
    protected _hullMax: Vector;

    constructor(navMesh: NavMesh) {
        super(navMesh);

        this._avoidTimer = new CountdownTimer(navMesh.map.game);
        this._waitTimer = new CountdownTimer(navMesh.map.game);

        this._avoidTimer.invalidate();
        this._waitTimer.invalidate();
        this._hindrance = undefined;

        this._goal = undefined;
        this._minLookAheadRange = -1;
        this._result = PathResultType.NoPath;

        this._goalTolerance = 2.25;
        // no, this is not related to the player radius, it's just close to 25 Hu

        this._didAvoidCheck = false;

        this._leftFrom = Vec.create(0, 0);
        this._leftTo = Vec.create(0, 0);
        this._isLeftClear = false;

        this._rightFrom = Vec.create(0, 0);
        this._rightTo = Vec.create(0, 0);
        this._isRightClear = false;

        this._hullMin = Vec.create(0, 0);
        this._hullMax = Vec.create(0, 0);
    }

    /**
     * Move the actor along the path
     */
    update(bot: AbstractBot): void {
        bot.setCurrentPath(this);

        if (!this.isValid() || this._goal === undefined) {
            return;
        }

        if (!this._waitTimer.isElapsed()) {
            return;
        }

        if (!this.checkProgress(bot)) {
            // goal reached
            return;
        }

        const botPos = bot.getPosition();
        const goalPos = this._goal.pos;
        const forward = Vec.sub(goalPos, botPos);

        if (forward.x === 0 && forward.y === 0) {
            // huh? how'd you do that?

            bot.onMoveToFailure(this, MoveToFailureReason.Stuck);

            // don't invalidate if the 'moveToFail' above
            // recomputed a new path
            if (this.getAge() > 0) {
                this.invalidate();
            }

            return;
        }

        // Vec.normalizeInPlace(forward);
        // const left = Vec.create(-forward.y, forward.x);

        // that entire system sucks and needs to be redone
        // this.avoid(bot, goalPos, forward, left);

        const mover = bot.getLocomotionInterface();
        mover.faceTowards(goalPos);
        mover.approach(goalPos);
    }

    override invalidate(): void {
        super.invalidate();

        this._goal = undefined;
        this._avoidTimer.invalidate();
        this._waitTimer.invalidate();
        this._hindrance = undefined;
    }

    override onPathChanged(bot: AbstractBot, res: PathResultType): void {
        // start from the beginning
        this._goal = this._path[0];
        this._result = res;
    }

    /**
     * Avoidance movements for very nearby obstacles.
     * `goalPos` is modified (if needed) and returned
     */
    protected avoid(
        bot: AbstractBot,
        goalPos: Vector,
        forward: Vector,
        left: Vector
    ): Vector {
        // this sucks, rethink it
        // why does it suck? the intention of this code was to avoid "very nearby obstacles"
        // but our bots (for now) refuse to even pathfind through navareas with destructible obstacles,
        // and indestructible things don't even make nav nodes
        // the only exception is doors, since those don't mark areas as blocked
        // bots' interactions with obstacles is an entire section of behavior that needs to be
        // done (because they need to decide to break/go around them), but this code certainly
        // won't be able to do that
        if (!this._avoidTimer.isElapsed()) {
            return goalPos;
        }

        // low-frequency check until we actually hit something
        this._avoidTimer.start(500);

        this._hindrance = this.findBlocker(bot);

        if (this._hindrance !== undefined) {
            // wait a bit
            this._waitTimer.start(randomFloat(500, 1000));
            return bot.getPosition();
        }

        this._didAvoidCheck = true;

        const botPos = bot.getPosition();
        const mover = bot.getLocomotionInterface();
        const body = bot.getBodyInterface();

        const size = body.getHullWidth() / 4;
        const offset = size + 0.2;
        const selfEnt = bot.getEntity();
        const range = (mover.isMoving() ? 4.5 : 2.75) * selfEnt.sizeMod;

        this._hullMin = Vec.create(-size, -size);
        this._hullMax = Vec.create(size, size);

        let doorToAvoid: Obstacle | undefined;

        // left side…
        Vec.addInto(this._leftFrom, botPos, Vec.scale(left, offset));
        Vec.addInto(this._leftTo, this._leftFrom, Vec.scale(forward, range));

        this._isLeftClear = true;
        let leftAvoid = 0;

        const resLeft = traceRect(
            this.navMesh.map.game.grid,
            this._leftFrom,
            this._leftTo,
            this._hullMin,
            this._hullMax,
            traverseFilter(selfEnt, false),
            Layer.Ground,
            Layers.Equal
        );

        if (resLeft !== null) {
            leftAvoid = 1 - Numeric.delerp(
                resLeft.distance,
                0, range
            );

            this._isLeftClear = false;

            const obj = resLeft.object;
            if (obj.isObstacle && obj.isDoor) {
                doorToAvoid = obj;
            }
        }

        // right side…
        Vec.addInto(this._rightFrom, botPos, Vec.scale(left, -offset));
        Vec.addInto(this._rightTo, this._rightFrom, Vec.scale(forward, range));

        this._isRightClear = true;
        let rightAvoid = 0;

        const resRight = traceRect(
            this.navMesh.map.game.grid,
            this._rightFrom,
            this._rightTo,
            this._hullMin,
            this._hullMax,
            traverseFilter(selfEnt, false),
            Layer.Ground,
            Layers.Equal
        );

        if (resRight !== null) {
            rightAvoid = 1 - Numeric.delerp(
                resRight.distance,
                0, range
            );

            this._isRightClear = false;

            const obj = resRight.object;
            if (
                doorToAvoid === undefined
                && obj.isObstacle
                && obj.isDoor
            ) {
                doorToAvoid = obj;
            }
        }

        const leftClear = this._isLeftClear;
        const rightClear = this._isRightClear;

        const leftBlocked = !leftClear;
        const rightBlocked = !rightClear;

        if (leftClear && rightClear) return goalPos;
        // there's a door in our way? interact with it to (hopefully)
        // get it out of the way
        if (
            doorToAvoid !== undefined
            && leftBlocked
            && rightBlocked
        ) {
            doorToAvoid.interact(selfEnt);
            // check again next update
            this._avoidTimer.invalidate();
        } else if (leftBlocked || rightBlocked) {
            let avoidResult = 0;
            if (leftClear) {
                avoidResult = -rightAvoid;
            } else if (rightClear) {
                avoidResult = leftAvoid;
            } else {
                // both left and right are blocked, avoid nearest
                const tolerance = 0.01;

                if (Math.abs(rightAvoid - leftAvoid) < tolerance) {
                    return goalPos;
                }

                if (rightAvoid > leftAvoid) {
                    avoidResult = -rightAvoid;
                } else {
                    avoidResult = leftAvoid;
                }
            }

            const avoidDir = Vec.normalize(
                Vec.subInPlace(
                    Vec.scale(forward, 0.5),
                    Vec.scale(left, avoidResult)
                )
            );

            Vec.addInto(goalPos, botPos, Vec.scale(avoidDir, 9));
            this._avoidTimer.invalidate();
        }

        return goalPos;
    }

    /**
     * Check whether we've reached our goal or not; if so,
     * continue to the next goal (return `true`);
     * if not, finish the path (return `false`)
     */
    protected checkProgress(bot: AbstractBot): boolean {
        ASSERT(this._goal !== undefined);

        const mover = bot.getLocomotionInterface();

        let skipToGoal: Segment | undefined;

        const lar = this._minLookAheadRange;

        // skip nearby redundant goal points to smooth out path following motion
        if (lar > 0) {
            const sqLar = lar ** 2;

            skipToGoal = this._goal;
            const botPos = bot.getPosition();

            while (skipToGoal !== undefined) {
                if (Geometry.distanceSquared(skipToGoal.pos, botPos) <= sqLar) {
                    // close enough, skip to next segment

                    const nextSegment: Segment | undefined = skipToGoal._next;

                    if (nextSegment === undefined) {
                        // oh… well, head to he current goal then
                        break;
                    }

                    // don't skip sharp turns?
                    // if (Vec.dotProduct(mover.motionVector, nextSegment.forward) <= 0.1) {
                    //     break;
                    // }

                    // can we reach the next segment directly?
                    if (mover.isPotentiallyTraversable(botPos, nextSegment.pos)) {
                        skipToGoal = nextSegment;
                    } else {
                        // can't reach next segment, so just head to current goal
                        break;
                    }
                } else break; // too far away
            }

            // didn't find a segment to skip to
            if (skipToGoal === this._goal) {
                skipToGoal = undefined;
            }
        }

        if (this.isAtGoal(bot)) {
            const nextSegment = skipToGoal ?? this._goal?._next;

            if (nextSegment === undefined) {
                bot.onMoveToSuccess(this);

                // if the moveToSuccess above recomputed a new path,
                // it'd be kinda cringe to invalidate it
                if (this.getAge() > 0) {
                    this.invalidate();
                }

                return false;
            }

            // keep going
            this._goal = nextSegment;
        }

        return true;
    }

    protected isAtGoal(bot: AbstractBot): boolean {
        const goal = this._goal;
        ASSERT(goal !== undefined);

        const mover = bot.getLocomotionInterface();

        const current = goal._prev;
        if (current === undefined) {
            // passed our goal
            return true;
        }

        const botPos = bot.getPosition();
        const toGoal = Vec.sub(goal.pos, botPos);

        const next = goal._next;
        if (next !== undefined) {
            // we might be off the path… okay, check if we're close enough
            if (
                // no, the vectors _aren't_ normalized, because the distance
                // also matters
                Vec.dotProduct(toGoal, Vec.add(current.forward, goal.forward)) < 1e-4
                && mover.isPotentiallyTraversable(
                    botPos,
                    next.pos
                )
            ) {
                return true;
            }

            if (Vec.squaredLength(toGoal) < this._goalTolerance ** 2) {
                // close enough
                return true;
            }
        }

        return false;
    }

    protected getBlockerFilter(me: AbstractBot): TraceFilterFn<ObjectMapping> {
        // do we really want players to block bots? it's not really needed…
        // but might make large swarms of bots look better

        return () => true;
        return traverseFilter(me.getEntity(), false);
        return e => (e.isPlayer || false) && !e.dead && !e.disconnected;
        // return () => false;
    }

    protected findBlocker(bot: AbstractBot): GameplayEntity | undefined {
        const think = bot.getIntentionInterface();

        if (think.isHindrance(bot, undefined) !== QueryResult.Yes) {
            // nothing is hindering us
            return;
        }

        const body = bot.getBodyInterface();

        const probeWidth = body.getHullWidth() / 4;
        const probeMins = Vec.create(-probeWidth, -probeWidth);
        const probeMaxs = Vec.create(probeWidth, probeWidth);

        const from = Vec.clone(bot.getPosition());
        let range = 0;

        this.moveCursorToClosestPosition(from);

        const minTraceRange = 2 * body.getHullWidth();
        const maxHindranceRange = 70;

        for (
            let segment = this._cursorData.segmentPrior;
            segment !== undefined && range < maxHindranceRange;
            segment = segment?._next
        ) {
            const traceFwd = Vec.sub(segment.pos, from);
            const traceRange = Numeric.max(minTraceRange, Vec.normalizeInPlace(traceFwd));

            const res = traceRect(
                this.navMesh.map.game.grid,
                from,
                Vec.addInPlace(Vec.scale(traceFwd, traceRange), from),
                probeMins,
                probeMaxs,
                this.getBlockerFilter(bot),
                Layer.Ground,
                Layers.Equal
            ) as RaycastResponse<Player> | null;

            if (res === null) continue;

            const ent = res.object;
            const toBlocker = Vec.sub(ent.position, from);
            const alongPath = Vec.sub(segment.pos, from);

            if (Vec.dotProduct(toBlocker, alongPath) > 0) {
                // blocker is ahead of us; confirm with the bot that this
                // entity really is a hindrance
                if (think.isHindrance(bot, ent) === QueryResult.Yes) {
                    return ent;
                }
            }

            Vec.copyInto(from, segment.pos);
            range += segment.length;
        }
    }

    override destroy(): void {
        // @ts-expect-error destructor
        this._avoidTimer = undefined;
        // @ts-expect-error destructor
        this._waitTimer = undefined;

        this._goal = undefined;
        this._hindrance = undefined;

        // @ts-expect-error destructor
        this._leftFrom = undefined;
        // @ts-expect-error destructor
        this._leftTo = undefined;
        // @ts-expect-error destructor
        this._rightFrom = undefined;
        // @ts-expect-error destructor
        this._rightTo = undefined;
        // @ts-expect-error destructor
        this._hullMin = undefined;
        // @ts-expect-error destructor
        this._hullMax = undefined;

        for (const bot of this.navMesh.map.game.botManager.bots) {
            if (bot.getCurrentPath() === this) {
                bot.forgetPath();
            }
        }

        super.destroy();
    }
}
