import { Angle, Geometry, Numeric } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import { BaseGameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import { Difficulty, PlayerBot } from "../bot";
import { BotComponent, BotReply, BotReplyFailureReason } from "../botInterface";
import { nb_aim_resettle_distance, nb_aim_resettle_time, nb_aim_settle_duration, nb_aim_steady_max_rate, nb_saccade_speed } from "../debugControl";
import type { GameplayEntity } from "../knownEntity";
import { isSimplePlayerInput, type SimplePlayerInput } from "../playerInput";
import { CountdownTimer } from "../util/countdownTimer";
import { IntervalTimer } from "../util/intervalTimer";
import { dynamicCast } from "../util/misc";

export const enum LookAtPriorityType {
    /**
     * Normal
     */
    Boring,
    /**
     * Last known enemy location, dangerous sound location
     */
    Interesting,
    /**
     * A danger
     */
    Important,
    /**
     * An active threat to our safety
     */
    Critical,
    /**
     * Nothing can interrupt this look at—two simultaneous look ats with this priority is an error
     */
    Mandatory
};

/**
 * Convenience reply for pressing the fire button at the
 * end of an action (such as 'aim head towards')
 */
export class PressFireButtonReply extends BotReply {
    onSuccess(bot: PlayerBot): void {
        dynamicCast(isSimplePlayerInput)<SimplePlayerInput>(bot)
            ?.pressFireButton();
    }
}

/**
 * Convenience reply for pressing the altfire button at the
 * end of an action (such as 'aim head towards')
 */
export class PressAltFireButtonReply extends BotReply {
    onSuccess(bot: PlayerBot): void {
        dynamicCast(isSimplePlayerInput)<SimplePlayerInput>(bot)
            ?.pressAltFireButton();
    }
}

/**
 * Interface for controlling a bot's body
 */
export class BotBody extends BotComponent {
    private readonly _player: Player; // not owned; proxy

    /**
     * If `_lookAtSubject` is not `undefined`, it continually overwrites
     * this position with its own
     */
    private _lookAtPos: Vector;

    private _lookAtSubject: GameplayEntity | undefined;
    get lookAtSubject(): GameplayEntity | undefined { return this._lookAtSubject; }

    /**
     * World velocity of `_lookAtPos` point, for tracking moving subjects
     */
    private _lookAtVelocity: Vector;
    private readonly _lookAtTrackingTimer: CountdownTimer;

    private _lookAtPriority: LookAtPriorityType;
    /**
     * How long until this `_lookAtPos` expires
     */
    private readonly _lookAtExpireTimer: CountdownTimer;
    /**
     * How long have we been looking at this target (`_lookAtPos`)
     */
    private readonly _lookAtDuration: IntervalTimer;
    private _lookAtReplyWhenAimed: BotReply | undefined; // not owned; proxy

    /**
     * Whether we are looking at our last `_lookAtPos` target
     */
    private _isSightedIn: boolean;
    /**
     * Whether we have hit the current `_lookAtPos` target
     */
    private _hasBeenSightedIn: boolean;

    private readonly _aimSteadyTimer: IntervalTimer;
    /**
     * Last update's angle
     */
    private _lastAngle: number;

    /**
     * The time it takes us to recenter our virtual mouse
     */
    private readonly _anchorRepositionTimer: CountdownTimer;
    private _anchorPoint: Vector;

    constructor(bot: PlayerBot) {
        super(bot);

        this._lookAtTrackingTimer = new CountdownTimer(this.game);
        this._lookAtExpireTimer = new CountdownTimer(this.game);
        this._lookAtDuration = new IntervalTimer(this.game);
        this._aimSteadyTimer = new IntervalTimer(this.game);
        this._anchorRepositionTimer = new CountdownTimer(this.game);
        this._player = bot.getEntity();

        this._lookAtPos = Vec.create(0, 0);
        this._lookAtSubject = undefined;
        this._lookAtReplyWhenAimed = undefined;
        this._lookAtVelocity = Vec.create(0, 0);

        this._lookAtPriority = LookAtPriorityType.Boring;
        this._isSightedIn = false;
        this._hasBeenSightedIn = false;
        this._lastAngle = 0;
        this._anchorPoint = Vec.create(0, 0);
    }

    override reset(): void {
        super.reset();

        this._lookAtPos = Vec.create(0, 0);
        this._lookAtSubject = undefined;
        this._lookAtReplyWhenAimed = undefined;
        this._lookAtVelocity = Vec.create(0, 0);

        this._lookAtPriority = LookAtPriorityType.Boring;
        this._lookAtExpireTimer.invalidate();
        this._lookAtDuration.invalidate();
        this._isSightedIn = false;
        this._hasBeenSightedIn = false;
        this._aimSteadyTimer.invalidate();
        this._lastAngle = 0;
        this._anchorRepositionTimer.invalidate();
        this._anchorPoint = Vec.create(0, 0);
    }

    override update(): void { /* do nothing */ }

    override upkeep(): void {
        const dt = this.game.dt;
        const player = this._player;
        const currentAngle = player.rotation;

        let isSteady = true;

        const pitchRate = Angle.minimize(currentAngle, this._lastAngle);
        if (Math.abs(pitchRate) > nb_aim_steady_max_rate * dt) {
            isSteady = false;
        }

        if (isSteady) {
            if (!this._aimSteadyTimer.hasStarted()) {
                this._aimSteadyTimer.start();
            }
        } else {
            this._aimSteadyTimer.invalidate();
        }

        this._lastAngle = currentAngle;

        // if our current target has expired, we're done
        if (this._hasBeenSightedIn && this._lookAtExpireTimer.isElapsed()) {
            return;
        }

        const aimPoint = Vec.add(player.position, Vec.fromPolar(player.rotation, player.distanceToMouse));
        const target = this._anchorPoint;

        if (Geometry.distanceSquared(aimPoint, target) > nb_aim_resettle_distance ** 2) {
            // time to recenter our "virtual mouse"
            this._anchorRepositionTimer.start(randomFloat(0.9, 1.1) * nb_aim_resettle_time);
            this._anchorPoint = aimPoint;
            return;
        }

        // re-centering "virtual mouse", please wait…
        if (this._anchorRepositionTimer.hasStarted() && !this._anchorRepositionTimer.isElapsed()) {
            return;
        }
        this._anchorRepositionTimer.invalidate();

        const subject = this._lookAtSubject;
        if (subject !== undefined) {
            if (this._lookAtTrackingTimer.isElapsed()) {
                let desiredAimPos: Vector;

                if (subject.isPlayer) {
                    desiredAimPos = this.bot.getIntentionInterface().selectTargetPoint(this.bot, subject);
                } else {
                    desiredAimPos = subject.position;
                }

                desiredAimPos = Vec.add(
                    desiredAimPos,
                    Vec.scale(subject.velocity, this.getAimSubjectLeadTime())
                );

                const errorVector = Vec.sub(desiredAimPos, this._lookAtPos);
                let trackingInterval = this.getAimTrackingInterval();
                let usingDt = false;

                if (trackingInterval < dt) {
                    trackingInterval = dt;
                    usingDt = true;
                }

                this._lookAtVelocity = Vec.add(Vec.scale(errorVector, 1 / trackingInterval), subject.velocity);
                this._lookAtTrackingTimer.start(
                    randomFloat(
                        0.8,
                        // if we're "limited" by the game loop, then stay strictly
                        // underneath it for the purposes of rescheduling
                        // helps prevent jittery aim caused by overcompensation
                        usingDt ? 0.99 : 1.2
                    ) * trackingInterval
                );
            }

            this._lookAtPos.x += this._lookAtVelocity.x * dt;
            this._lookAtPos.y += this._lookAtVelocity.y * dt;
        }

        const to = Vec.normalizeSafe(Vec.sub(this._lookAtPos, this.getEyePosition()));

        const onTargetTolerance = 0.98;
        const dot = Vec.dotProduct(to, this.getViewVector());

        if (dot > onTargetTolerance) {
            // on target
            this._isSightedIn = true;
            this._hasBeenSightedIn = true;

            if (this._lookAtReplyWhenAimed !== undefined) {
                this._lookAtReplyWhenAimed.onSuccess(this.bot);
                this._lookAtReplyWhenAimed = undefined;
            }
        } else {
            this._isSightedIn = false;
        }

        /*
            give mouse movements a certain "easing" to prevent unnatural-looking aim

            again, original code was based on angles; for top-down 2d, we
            translate the idea to cartesian 2d
        */

        let approachRate = this.getMaxMouseSpeed();
        const aimPointToTarget = Vec.sub(this._lookAtPos, aimPoint);
        const dist = Vec.length(aimPointToTarget);

        const easeOut = 10;
        if (dist < easeOut) {
            const ease = Math.sin(Numeric.remap(dist, 0, easeOut, 0.02, 1));
            // if you don't know why this works, desmos it!
            approachRate *= ease;
        }

        const easeInTime = 250;
        const lookAtDuration = this._lookAtDuration.getElapsedTime();
        if (lookAtDuration < easeInTime) {
            approachRate *= lookAtDuration / easeInTime;
        }

        const newAimPoint = Vec.add(
            aimPoint,
            Vec.scale(
                aimPointToTarget,
                Numeric.min(dist, approachRate * dt) / (dist || 1e-9)
            )
        );

        const offset = Vec.sub(newAimPoint, player.position);

        player.rotation = Math.atan2(offset.y, offset.x);
        player.distanceToMouse = Vec.length(offset);
        player.setDirty();
    }

    getEyePosition(): Vector {
        return Vec.clone(this.bot.getEntity().position);
    }

    /**
     * Returns a unit vector pointing in the direction of view
     */
    getViewVector(): Vector {
        return Vec.fromPolar(this._player.rotation, 1);
    }

    aimTowards(
        target: Vector | GameplayEntity | undefined,
        priority = LookAtPriorityType.Boring,
        duration = 0,
        replyWhenAimed?: BotReply,
        reason?: string
    ): void {
        if (target === undefined) return;
        const isGameObject = target instanceof BaseGameObject;

        if (duration <= 0) {
            duration = 0.1;
        }

        // resolve priorities
        // "current" is _lookAtPos, and "incoming" is the 'target' parameter

        // tied priority… only switch to the new target if we haven't recently found our old one
        // this prevents spastic movement caused by the bot quickly finding and switching targets
        if (this._lookAtPriority === priority) {
            if (!this.isAimSteady() || this.getAimSteadyDuration() < nb_aim_settle_duration) {
                // we're still finishing a look-at of the same priority, ignore incoming
                replyWhenAimed?.onFail(
                    this.bot,
                    BotReplyFailureReason.Denied
                );
                return;
            }
        }

        // sorry, our current target is more important than the incoming on
        if (this._lookAtPriority > priority && !this._lookAtExpireTimer.isElapsed()) {
            replyWhenAimed?.onFail(
                this.bot,
                BotReplyFailureReason.Denied
            );
            return;
        }

        // notify our current reply that they've been interrupted
        this._lookAtReplyWhenAimed?.onFail(this.bot, BotReplyFailureReason.Interrupted);

        // refresh reply & expiration
        this._lookAtReplyWhenAimed = replyWhenAimed;
        this._lookAtExpireTimer.start(duration);

        if (
            isGameObject
                ? this._lookAtSubject === target
                : Vec.equals(this._lookAtPos, target, 0.1)
        ) {
            // well we just got told to look at what/where we were already looking…
            // update priority and do nothing else
            this._lookAtPriority = priority;
            return;
        }

        if (isGameObject) {
            this._lookAtSubject = target;
        } else {
            this._lookAtPos = target;
            this._lookAtSubject = undefined;
        }
        this._lookAtPriority = priority;
        this._lookAtDuration.start();

        this._hasBeenSightedIn = false;
    }

    /**
     * Whether the bot has achieved its most recent `lookat` target
     */
    isAimingOnTarget(): boolean { return this._isSightedIn; }

    /**
     * Whether the bot is not rapidly turning to look somewhere else
     */
    isAimSteady(): boolean { return this._aimSteadyTimer.hasStarted(); }

    /**
     * Return the duration in ms that the bot has not been rotating
     */
    getAimSteadyDuration(): number {
        return this._aimSteadyTimer.hasStarted()
            ? this._aimSteadyTimer.getElapsedTime()
            : 0;
    }

    /**
     * Return how far into the future we should predict (in milliseconds) our
     * moving subject's position to aim at when tracking subject look-ats
     */
    getAimSubjectLeadTime(): number { return 0; }

    /**
     * Return how often (in ms) we should sample our target's position and velocity
     * to update our aim tracking, to allow realistic slop in tracking
     */
    getAimTrackingInterval(): number {
        if (this.bot instanceof PlayerBot) {
            switch (this.bot.difficulty) {
                case Difficulty.Easy: { return 500; }
                case Difficulty.Normal: { return 250; }
                case Difficulty.Hard: { return 100; }
                case Difficulty.Expert: { return 50; }
                case Difficulty.Cheating: { return 0; }
            }
        }

        return 1000;
    }

    /**
     * Clear out currently pending `replyWhenAimed` callback
     */
    clearPendingAimReply(): void { this._lookAtReplyWhenAimed = undefined; }

    /**
     * Maximum speed for this bot's "virtual mouse", units/ms
     */
    getMaxMouseSpeed(): number { return nb_saccade_speed; }

    /**
     * Error for timing events
     *
     * 0.5 = 50%, 0.1 = 10%, etc
     */
    getTimingError(): number {
        if (this.bot instanceof PlayerBot) {
            switch (this.bot.difficulty) {
                case Difficulty.Easy: { return 0.2; }
                case Difficulty.Normal: { return 0.1; }
                case Difficulty.Hard: { return 0.05; }
                case Difficulty.Expert: { return 0.02; }
                case Difficulty.Cheating: { return 0; }
            }
        }

        return 0.2;
    }

    /**
     * Apply this bot's timing error to a timing event. Biased towards overshooting, uses {@link getTimingError}
     *
     * For an error `e`, the relative error is `[1 - e/4, 1 + 3e/4]`.
     * Example: 10% -> 0.1 -> `[92.5%, 107.5%]`
     * @param interval The timing
     */
    applyTimingError(timing: number): number {
        const err = this.getTimingError();
        const qerr = err / 4;

        return randomFloat(1 - qerr, 1 + 3 * qerr) * timing;
    }

    /**
     * Move the bot to a new position.
     * If the body is not currently movable or if it is in a motion-controlled
     * animation activity, the position will not be changed and false will be returned.
     */
    setPosition(pos: Vector): boolean {
        this.bot.getEntity().teleportTo(Vec.clone(pos));
        return true;
    }

    getHullWidth(): number { return 2 * this._player.hitbox.radius; }
    getHullHeight(): number { return 2 * this._player.hitbox.radius; }

    getHullMins(): Vector {
        const rad = this._player.hitbox.radius;
        return Vec.create(-rad, -rad);
    }

    getHullMaxs(): Vector {
        const rad = this._player.hitbox.radius;
        return Vec.create(rad, rad);
    }

    destroy(): void { super.destroy(); }
}
