import { GameConstants, Layer, Layers } from "@common/constants";
import { doesHitSweptRect, traceRect, type RaycastResponse } from "@common/utils/gameHelpers";
import { Vec, type Vector } from "@common/utils/vector";
import type { NavArea } from "../../../navigation/navArea";
import { tfBlockPlayers } from "../../../navigation/traceFilters";
import type { GameObject } from "../../../objects/gameObject";
import { type AbstractBot } from "../bot";
import { BotComponent } from "../botInterface";
import { CountdownTimer } from "../util/countdownTimer";
import { IntervalTimer } from "../util/intervalTimer";

const debugLocomotion = false;
const stuckRadius = 1;

/**
 * Class encapsulating how a bot moves through the world
 */
export class BotLocomotion extends BotComponent {
    private _motionVector: Vector;
    /**
     * Unit vector pointing in the direction of our movement—even if we're not moving
     */
    get motionVector(): Vector { return this._motionVector; }

    get velocity(): Vector { return Vec.create(0, 0); }

    private _speed: number;
    get speed(): number { return this._speed; }

    // Stuck state. If the locomotor cannot make progress, it becomes "stuck" and can only leave
    // this stuck state by successfully moving and becoming un-stuck.
    private _isStuck: boolean;
    isStuck(): boolean { return this._isStuck; }

    /**
     * How long we've been stuck
     */
    private readonly _stuckTimer: IntervalTimer;
    /**
     * For resending stuck events
     */
    private readonly _stillStuckTimer: CountdownTimer;
    /**
     * Where we got stuck
     */
    private _stuckPos: Vector;

    /**
     * How long have we been stuck (ms)
     */
    getStuckDuration(): number {
        return this._isStuck ? this._stuckTimer.getElapsedTime() : 0;
    }

    /**
     * Reset 'stuck' status
     */
    clearStuckStatus(reason = ""): void {
        if (this._isStuck) {
            this._isStuck = false;
            this.bot.onUnStuck();
        }

        this._stuckPos = this.bot.getPosition();
        this._stuckTimer.start();

        if (debugLocomotion) {
            console.log(`${this.game.now}: ClearStuckStatus: ${this.bot.id} ${reason}`);
        }
    }

    private readonly _moveRequestTimer: IntervalTimer;

    constructor(bot: AbstractBot) {
        super(bot);
        const game = bot.manager.game;

        this._motionVector = Vec.create(1, 0);
        this._speed = 0;

        this._stuckTimer = new IntervalTimer(game);
        this._stillStuckTimer = new CountdownTimer(game);
        this._moveRequestTimer = new IntervalTimer(game);

        this._isStuck = false;
        this._stuckPos = Vec.create(0, 0);
        this._motionVector = Vec.create(1, 0);
        this._speed = 0;
    }

    override reset(): void {
        super.reset();

        this._motionVector = Vec.create(1, 0);
        this._speed = 0;

        this._moveRequestTimer.invalidate();

        this._isStuck = false;
        this._stuckTimer.invalidate();
        this._stuckPos = Vec.create(0, 0);
    }

    update(): void {
        this.stuckMonitor();

        const vel = this.velocity;
        this._speed = Vec.length(vel);

        if (this._speed > 1e-4) {
            this._motionVector = Vec.normalize(vel);
        }
    }

    /**
     * Primary locomotive method
     *
     * Depending on the physics of the bot's motion, it may not actually
     * reach the given position precisely.
     * The 'weight' can be used to combine multiple `approach()` calls within
     * a single tick into a single goal (ie: weighted average)
     * @param goal Target
     * @param goalWeight Weight to associate. Multiple calls to this method
     *                   in a single tick will result in the overall goal
     *                   being a weighted average
     */
    approach(goal: Vector, goalWeight = 1): void {
        this._moveRequestTimer.start();
    }

    /**
     * Move the bot to the precise given position immediately, updating internal state as needed
     * Collision resolution is done to prevent interpenetration, which may prevent
     * the bot from reaching the given position. If no collisions occur, the
     * bot will be at the given position when this method returns
     */
    driveTo(pos: Vector): void {
        this._moveRequestTimer.start();
    }

    isAreaTraversable(area?: NavArea): boolean {
        return area?.isBlocked === false;
    }

    isPotentiallyTraversable(from: Vector, to: Vector, canBreak = false): boolean {
        // use a smaller hitbox to test here, since we dont't wanna simulate stuff like
        // collision… but not so small that gaps in world geometry become an issue
        // FIXME debug this function

        const probeWidth = this.bot.getBodyInterface().getHullWidth() / 4;
        const probeMins = Vec.create(-probeWidth, -probeWidth);
        const probeMaxs = Vec.create(probeWidth, probeWidth);

        return !doesHitSweptRect(
            this.game.grid,
            from,
            to,
            probeMins,
            probeMaxs,
            tfBlockPlayers(this.bot.getEntity(), canBreak),
            Layer.Ground,
            Layers.Equal
        );
    }

    /**
     * Like {@link isPotentiallyTraversable}, but also computes/returns where the traversal fails, if applicable
     */
    isPotentiallyTraversableSlow(from: Vector, to: Vector, canBreak = true): [canTraverse: false, failure: RaycastResponse<GameObject>] | [canTraverse: true, failure?: undefined] {
        // use a smaller hitbox to test here, since we dont't wanna simulate stuff like
        // collision… but not so small that gaps in world geometry become an issue

        const probeWidth = this.bot.getBodyInterface().getHullWidth() / 8;
        const probeMins = Vec.create(-probeWidth, -probeWidth);
        const probeMaxs = Vec.create(probeWidth, probeWidth);

        const res = traceRect(
            this.game.grid,
            from,
            to,
            probeMins,
            probeMaxs,
            tfBlockPlayers(this.bot.getEntity(), canBreak),
            Layer.Ground,
            Layers.Equal
        );

        if (res === null) {
            return [true];
        }

        return [false, res];
    }

    /**
     * Rotate 'ourselves' (whatever that may mean) to face `target`
     */
    faceTowards(target: Vector): void { /* does nothing by default */ }

    run(): void { /* does nothing by default */ }

    stop(): void { /* does nothing by default */ }

    /**
     * Current move speed
     */
    getRunSpeed(): number { return GameConstants.player.baseSpeed; }

    /**
     * How fast (in units/ms) do we wanna be moving right now?
     */
    getDesiredSpeed(): number { return 0; }

    /**
     * How fast (in units/ms) do we wanna be moving right now?
     */
    setDesiredSpeed(speed: number): void { /* does nothing */ }

    /**
     * Are we moving right now?
     */
    isMoving(): boolean { return false; }

    /**
     * Speed limit on turning (radians/ms)
     */
    getMaxTurnSpeed(): number { return 0.25; }

    /**
     * Have we called {@link approach} or {@link driveTo} recently?
     */
    isAttemptingToMove(): boolean {
        return this._moveRequestTimer.hasStarted()
            && this._moveRequestTimer.getElapsedTime() < 25;
    }

    protected stuckMonitor(): void {
        // 'grace period' to account for state changes and other situations
        // where the bot isn't "not wanting to move" per se, it's just kinda chilling

        const idleTime = 250;
        if (this._moveRequestTimer.isGreaterThan(idleTime)) {
            // we don't wanna move, therefore we're not really stuck
            // prepare our state for when we want to tho
            this._stuckPos = this.bot.getPosition();
            this._stuckTimer.start();
            return;
        }

        if (this._isStuck) {
            // we were stuck, but did we move enough to be considered "not stuck"?
            if (this.bot.isRangeGreaterThan(this._stuckPos, stuckRadius)) {
                this.clearStuckStatus("strayed far enough from stuckPos");
            } else {
                // still stuck; resend event from time to time
                if (this._stillStuckTimer.isElapsed()) {
                    this._stillStuckTimer.start(1e3);

                    if (debugLocomotion) {
                        console.log(`${this.game.now}: ${this.bot.id} STILL STUCK`);
                    }

                    this.bot.onStuck();
                }
            }
        } else {
            // not stuck yet

            if (this.bot.isRangeGreaterThan(this._stuckPos, stuckRadius)) {
                // update anchor
                this._stuckPos = Vec.clone(this.bot.getPosition());
                this._stuckTimer.start();
            } else {
                const minMoveSpeed = 0.1 * this.getDesiredSpeed() + 1e-7;
                const escapeTime = stuckRadius / minMoveSpeed;

                if (this._stuckTimer.isGreaterThan(escapeTime)) {
                    this._isStuck = true;

                    if (debugLocomotion) {
                        console.log(`${this.game.now}: ${this.bot.id} STUCK at position (${this._stuckPos.x.toFixed(2)}, ${this._stuckPos.y.toFixed(2)})`);
                    }

                    this.bot.onStuck();
                }
            }
        }
    }

    override destroy(): void { super.destroy(); }
}
