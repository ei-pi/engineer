import { GameConstants, Layer, Layers } from "@common/constants";
import { doesHitSweptRect, traceRect, type RaycastResponse } from "@common/utils/gameHelpers";
import { tfBlockPlayers } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import { type PlayerBot } from "../bot";
import { BotComponent } from "../botInterface";
import { nb_debug_locomotion, nb_stuck_radius } from "../debugControl";
import { isExtendedPlayerInput, isSimplePlayerInput, type ExtendedPlayerInput, type SimplePlayerInput } from "../playerInput";
import { CountdownTimer } from "../util/countdownTimer";
import { IntervalTimer } from "../util/intervalTimer";
import { dynamicCast } from "../util/misc";
import { LookAtPriorityType } from "./botBody";

/**
 * Class encapsulating how a bot moves through the world
 */
export class BotLocomotion extends BotComponent {
    private _motionVector: Vector;
    /**
     * Unit vector pointing in the direction of our movement—even if we're not moving
     */
    get motionVector(): Vector { return this._motionVector; }

    private readonly _player: Player; // not owned; proxy

    get velocity(): Vector { return this._player.velocity; }

    private _desiredSpeed: number;
    /**
     * How fast (in units/ms) do we wanna be moving right now?
     */
    getDesiredSpeed(): number { return this._desiredSpeed; }

    /**
     * How fast (in units/ms) do we wanna be moving right now?
     */
    setDesiredSpeed(speed: number): void { this._desiredSpeed = speed; }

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

        if (nb_debug_locomotion) {
            console.log(`${this.game.now}: ClearStuckStatus: ${this.bot.id} ${reason}`);
        }
    }

    private readonly _moveRequestTimer: IntervalTimer;

    constructor(bot: PlayerBot) {
        super(bot);
        const game = bot.manager.game;

        this._motionVector = Vec.create(1, 0);
        this._speed = 0;

        this._stuckTimer = new IntervalTimer(game);
        this._stillStuckTimer = new CountdownTimer(game);
        this._moveRequestTimer = new IntervalTimer(game);

        this._player = bot.getEntity();

        this._isStuck = false;
        this._stuckPos = Vec.create(0, 0);
        this._motionVector = Vec.create(1, 0);
        this._speed = 0;
        this._desiredSpeed = 0;
    }

    override reset(): void {
        super.reset();

        this._motionVector = Vec.create(1, 0);
        this._speed = 0;
        this._desiredSpeed = 0;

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
    approach(goal: Vector, goalWeight?: number): void {
        this._moveRequestTimer.start();
        this.run();

        let buttons: SimplePlayerInput | ExtendedPlayerInput | undefined;
        let useExtended = true;

        buttons = dynamicCast(isExtendedPlayerInput)<ExtendedPlayerInput>(this.bot);
        if (buttons === undefined) {
            buttons = dynamicCast(isSimplePlayerInput)<SimplePlayerInput>(this.bot);
            useExtended = false;

            if (buttons === undefined) {
                console.error("PlayerLocomotion.approach: bot lacks player input methods");
                return;
            }
        }

        const player = this._player;

        const to = Vec.sub(goal, player.position);
        const dir = Vec.normalizeSafe(to);

        const epsilon = 0.1;
        if (dir.y > epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideDownButton();
            } else {
                buttons.pressDownButton();
            }
        } else if (dir.y < -epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideUpButton();
            } else {
                buttons.pressUpButton();
            }
        }

        if (dir.x > epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideRightButton();
            } else {
                buttons.pressRightButton();
            }
        } else if (dir.x < -epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideLeftButton();
            } else {
                buttons.pressLeftButton();
            }
        }
    }

    /**
     * Move the bot to the precise given position immediately, updating internal state as needed
     * Collision resolution is done to prevent interpenetration, which may prevent
     * the bot from reaching the given position. If no collisions occur, the
     * bot will be at the given position when this method returns
     */
    driveTo(pos: Vector): void {
        this._moveRequestTimer.start();
        this.approach(pos);
    }

    isPotentiallyTraversable(from: Vector, to: Vector, canBreak = false): boolean {
        // use a smaller hitbox to test here, since we don't wanna simulate stuff like
        // collision… but not so small that gaps in world geometry become an issue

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
    faceTowards(target: Vector): void {
        this.bot.getBodyInterface().aimTowards(
            target,
            LookAtPriorityType.Boring,
            0.1,
            undefined,
            "body facing"
        );
    }

    run(): void { this._desiredSpeed = this._player.calculateSpeed(); }
    stop(): void { this._desiredSpeed = 0; }

    /**
     * Current move speed
     */
    getRunSpeed(): number { return GameConstants.player.baseSpeed; }

    /**
     * Are we moving right now?
     */
    isMoving(): boolean { return Vec.squaredLength(this.velocity) > 1e-8; }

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
            if (this.bot.isRangeGreaterThan(this._stuckPos, nb_stuck_radius)) {
                this.clearStuckStatus("strayed far enough from stuckPos");
            } else {
                // still stuck; resend event from time to time
                if (this._stillStuckTimer.isElapsed()) {
                    this._stillStuckTimer.start(1e3);

                    if (nb_debug_locomotion) {
                        console.log(`${this.game.now}: ${this.bot.id} STILL STUCK`);
                    }

                    this.bot.onStuck();
                }
            }
        } else {
            // not stuck yet

            if (this.bot.isRangeGreaterThan(this._stuckPos, nb_stuck_radius)) {
                // update anchor
                this._stuckPos = Vec.clone(this.bot.getPosition());
                this._stuckTimer.start();
            } else {
                const minMoveSpeed = 0.1 * this.getDesiredSpeed() + 1e-7;
                const escapeTime = nb_stuck_radius / minMoveSpeed;

                if (this._stuckTimer.isGreaterThan(escapeTime)) {
                    this._isStuck = true;

                    if (nb_debug_locomotion) {
                        console.log(`${this.game.now}: ${this.bot.id} STUCK at position (${this._stuckPos.x.toFixed(2)}, ${this._stuckPos.y.toFixed(2)})`);
                    }

                    this.bot.onStuck();
                }
            }
        }
    }

    override destroy(): void { super.destroy(); }
}
