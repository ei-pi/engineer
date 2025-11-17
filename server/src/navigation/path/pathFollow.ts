import type { PlayerBot } from "@bot/bot";
import { THE_BIG_ONE } from "@bot/botInterface";
import { CountdownTimer } from "@bot/util/countdownTimer";
import { Layer, Layers } from "@common/constants";
import { traceRect } from "@common/utils/gameHelpers";
import { Geometry, Numeric } from "@common/utils/math";
import { randomBoolean } from "@common/utils/random";
import { tfBlockPlayers } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../../objects/gameObject";
import { ASSERT } from "../../utils/debug";
import type { NavMesh } from "../navMesh";
import { MoveToFailureReason, Path, PathResultType, type Segment } from "./path";

/**
 * A path with extra mechanisms for following it
 */
export class PathFollower extends Path {
    protected _goal: Segment | undefined;
    getCurrentGoal(): Segment | undefined { return this._goal; }

    protected _minLookAheadRange: number;
    setMinLookaheadRange(value: number): void { this._minLookAheadRange = value; }

    /**
     * Do avoidance check more often if we recently avoided smth
     */
    protected readonly _avoidTimer: CountdownTimer;

    /**
     * To prevent spam
     */
    protected readonly _doorInteractCooldown: CountdownTimer;

    protected _hinderedBot: PlayerBot | undefined;
    protected _hindrance: GameObject | undefined;
    getHindrance(): GameObject | undefined { return this._hindrance; }

    /**
     * How long have we been hindered by `_hindrance`
     */
    protected readonly _hindranceTimer: CountdownTimer;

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
        this._doorInteractCooldown = new CountdownTimer(navMesh.map.game);
        this._hindranceTimer = new CountdownTimer(navMesh.map.game);

        this._avoidTimer.invalidate();
        this._doorInteractCooldown.invalidate();
        this._hindranceTimer.invalidate();
        this._hindrance = undefined;
        this._hinderedBot = undefined;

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
    update(bot: PlayerBot): void {
        THE_BIG_ONE.openSegment(bot.id, "PathFollower#update");
        bot.setCurrentPath(this);

        if (!this.isValid() || this._goal === undefined) {
            THE_BIG_ONE.closeSegment(bot.id, "PathFollower#update");
            return;
        }

        if (!this.checkProgress(bot)) {
            // goal reached
            // notify the bot that its hindrance (if it had one) is no longer applicable
            if (this._hindrance !== undefined) {
                bot.onPassedHindrance(this._hindrance, this);
            }
            THE_BIG_ONE.closeSegment(bot.id, "PathFollower#update");
            return;
        }

        const botPos = bot.getPosition();
        const goalPos = this._goal.pos;

        if (Vec.equals(goalPos, botPos)) {
            bot.onMoveToFailure(this, MoveToFailureReason.Stuck);

            // don't invalidate if the 'moveToFail' above
            // recomputed a new path
            if (this.getAge() > 0) {
                this.invalidate();
            }

            THE_BIG_ONE.closeSegment(bot.id, "PathFollower#update");
            return;
        }

        const actualGoal = this.handleObstructions(bot, goalPos) ?? goalPos;

        const mover = bot.getLocomotionInterface();
        mover.faceTowards(actualGoal);
        mover.approach(actualGoal);
        THE_BIG_ONE.closeSegment(bot.id, "PathFollower#update");
    }

    override invalidate(): void {
        super.invalidate();

        this._goal = undefined;
        this._avoidTimer.invalidate();
        if (this._hindrance !== undefined) {
            // notify the bot that the hindrance is no longer applicable
            this._hinderedBot?.onPassedHindrance(this._hindrance, this);
            this._hindrance = undefined;
        }
        this._hinderedBot = undefined;
    }

    /**
     * @param goalPos Where is the bot currently trying to go (next segment, not overall path destination)
     *                Not modified.
     * @returns A temporary goal to use, if applicable. If `undefined`, just
     *          keep going wherever you were going
     */
    protected handleObstructions(bot: PlayerBot, goalPos: Vector): Vector | undefined {
        if (this._avoidTimer.hasStarted() && !this._avoidTimer.isElapsed()) {
            return;
        }

        const botPos = bot.getPosition();

        const mover = bot.getLocomotionInterface();
        const body = bot.getBodyInterface();

        const size = body.getHullWidth() / 2;
        const range = (mover.isMoving() ? 4.5 : 2.75) * bot.sizeMod;

        this._hullMin = Vec.create(-size, -size);
        this._hullMax = Vec.create(size, size);

        const forward = mover.motionVector;
        const left = Vec.create(forward.y, -forward.x);

        const scanDir = Vec.scale(forward, range);

        const res = traceRect(
            bot.game.grid,
            botPos,
            Vec.add(botPos, scanDir),
            this._hullMin,
            this._hullMax,
            tfBlockPlayers(bot, false),
            bot.layer,
            Layers.Equal
        );

        if (res === null) {
            if (this._hindrance !== undefined) {
                // notify the bot that it's no longer hindered
                bot.onPassedHindrance(this._hindrance, this);
                this._hinderedBot = undefined;
                this._hindrance = undefined;
            }
            // no obstruction, scan again in a bit
            this._avoidTimer.start(500);
            return;
        }

        const obj = res.object;

        this._hinderedBot = bot;
        if (this._hindrance === undefined) {
            this._hindranceTimer.start(300);
            this._hindrance = obj;

            // inform the bot that it's come into contact
            // with a potential hindrance
            bot.onTouchedPotentialHindrance(obj, this);
        } else if (this._hindrance === obj) {
            // if we've been stuck on this thing for too long,
            // then clearly our logic isn't working
            // ask the bot what to do
            if (this._hindranceTimer.isElapsed()) {
                bot.onHindered(obj, this);
                this._avoidTimer.invalidate();
                return;
            }
        } else {
            // new hindrance, reset timer
            // FIXME what if we rapidly swap between two hindrances?
            this._hindrance = obj;
            bot.onTouchedPotentialHindrance(obj, this);
            this._hindranceTimer.reset();
        }

        // always open doors in our way
        if (obj.isObstacle && obj.isDoor) {
            const definition = obj.definition;
            DEBUG: ASSERT(definition.isDoor === true, "Met a door that wasn't really a door…?");

            const doorCenter = obj.hitbox.getCenter();
            const toBlocker = Vec.sub(bot.position, doorCenter);
            const alongPath = Vec.sub(bot.position, goalPos);

            // verify that they're actually in our way (and not to the side/behind us)
            if (Vec.dotProduct(toBlocker, alongPath) > 0) {
                if (obj.canInteract(bot)) {
                    // don't spam-interact doors
                    if (
                        !this._doorInteractCooldown.hasStarted()
                        || this._doorInteractCooldown.isElapsed()
                    ) {
                        // interact with doors
                        obj.interact(bot);
                        this._avoidTimer.invalidate();
                        this._doorInteractCooldown.start(200);

                        /*
                            aim for the middle of the door. this fixes an issue where a path
                            sends the bot into the hinge of a door. when the bot goes to open
                            said door, it will get stuck on it and close it next opportunity,
                            and repeat. the fact that door interactions are rate-limited helps,
                            but this is the extra safeguard
                        */
                    }
                    return doorCenter;
                } else {
                    // we can't interact with this door, and we're stuck on it…
                    // well go do something else then

                    bot.onMoveToFailure(this, MoveToFailureReason.Stuck);

                    // don't invalidate if the 'moveToFail' above
                    // recomputed a new path
                    if (this.getAge() > 0) {
                        this.invalidate();
                    }
                    return;
                }
            }
        }

        // try moving around the obstruction
        // trace a bit to our left, and a bit to our right
        // this tells us which way is clear, and thus, which side we
        // should move
        const offset = size + 1.5;

        this._isLeftClear = true;
        this._isRightClear = true;

        // quantify by how much we're blocked on L/R
        let leftAvoid = 0;
        let rightAvoid = 0;

        Vec.addInto(this._leftFrom, botPos, Vec.scale(left, offset));
        Vec.addInto(this._leftTo, this._leftFrom, Vec.scale(forward, range));
        Vec.addInto(this._rightFrom, botPos, Vec.scale(left, -offset));
        Vec.addInto(this._rightTo, this._rightFrom, Vec.scale(forward, range));

        /*
            (not to scale)

            _leftFrom -> x   x <- _rightTo
                         |   |
              _leftTo -> x O x <- _rightFrom

                           ^
                         botPos

        */

        const resLeft = traceRect(
            bot.game.grid,
            this._leftFrom,
            this._leftTo,
            this._hullMin,
            this._hullMax,
            tfBlockPlayers(bot, false),
            Layer.Ground,
            Layers.Equal
        );

        const resRight = traceRect(
            bot.game.grid,
            this._rightTo,
            this._rightFrom,
            this._hullMin,
            this._hullMax,
            tfBlockPlayers(bot, false),
            Layer.Ground,
            Layers.Equal
        );

        if (resLeft !== null) {
            leftAvoid = 1 - Numeric.delerp(
                resLeft.distance,
                0, range
            );

            this._isLeftClear = false;
        }

        if (resRight !== null) {
            rightAvoid = 1 - Numeric.delerp(
                resRight.distance,
                0, range
            );

            this._isRightClear = false;
        }

        const leftClear = this._isLeftClear;
        const rightClear = this._isRightClear;

        if (leftClear && rightClear) {
            // nothing…? (we got scammed)
            return;
        }

        if (!leftClear || !rightClear) {
            // which side is less blocked? move that way
            let avoidResult = 0;
            if (leftClear) {
                avoidResult = -rightAvoid;
            } else if (rightClear) {
                avoidResult = leftAvoid;
            } else {
                // both left and right are blocked, avoid nearest
                const tolerance = 0.01;

                if (Math.abs(rightAvoid - leftAvoid) < tolerance) {
                    // pick one at random
                    avoidResult = randomBoolean() ? leftAvoid : -rightAvoid;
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

            this._avoidTimer.invalidate();
            return Vec.addInPlace(Vec.scale(avoidDir, 12), botPos);
        }

        // obstruction, we scan continuously now
        this._avoidTimer.invalidate();
    }

    override onPathChanged(bot: PlayerBot, res: PathResultType): void {
        // start from the beginning
        this._goal = this._path[0];
        this._result = res;
    }

    /**
     * Check whether we've reached our goal or not; if so,
     * continue to the next goal (return `true`);
     * if not, finish the path (return `false`)
     */
    protected checkProgress(bot: PlayerBot): boolean {
        DEBUG: ASSERT(this._goal !== undefined, "PathFollow#checkProgress called on 'undefined' goal");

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

    protected isAtGoal(bot: PlayerBot): boolean {
        const goal = this._goal;
        DEBUG: ASSERT(goal !== undefined, "PathFollow#isAtGoal called on 'undefined' goal");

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
        }

        if (Vec.squaredLength(toGoal) < this._goalTolerance ** 2) {
            // close enough
            return true;
        }

        return false;
    }

    override destroy(): void {
        // @ts-expect-error destructor
        this._avoidTimer = undefined;
        // @ts-expect-error destructor
        this._doorInteractCooldown = undefined;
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
