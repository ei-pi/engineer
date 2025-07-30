import { Angle, Geometry, Numeric } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import { BaseGameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import type { AbstractBot } from "../core/bot";
import { BotReply, BotReplyFailureReason } from "../core/botInterface";
import { BotBody, LookAtPriorityType } from "../core/interfaces/botBody";
import type { GameplayEntity } from "../core/knownEntity";
import { CountdownTimer } from "../core/util/countdownTimer";
import { IntervalTimer } from "../core/util/intervalTimer";
import { dynamicCast } from "../core/util/misc";
import { Difficulty, isSimplePlayerInput, PlayerBot, type SimplePlayerInput } from "./playerBot";

// these could vary based on bot difficulty?
const nbSaccadeSpeed = 0.5;
const nbAimSteadyMaxRate = 0.1;
const nbAimSettleDuration = 300;
const nbAimResettleDistance = 100;
const nbAimResettleTime = 0.3;

/**
 * Convenience reply for pressing the fire button at the
 * end of an action (such as 'aim head towards')
 */
export class PressFireButtonReply extends BotReply {
    onSuccess(bot: AbstractBot): void {
        dynamicCast(isSimplePlayerInput)<SimplePlayerInput>(bot)
            ?.pressFireButton();
    }
}

/**
 * Convenience reply for pressing the altfire button at the
 * end of an action (such as 'aim head towards')
 */
export class PressAltFireButtonReply extends BotReply {
    onSuccess(bot: AbstractBot): void {
        dynamicCast(isSimplePlayerInput)<SimplePlayerInput>(bot)
            ?.pressAltFireButton();
    }
}

export class PlayerBody extends BotBody {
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

    constructor(bot: AbstractBot) {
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

    override getViewVector(): Vector { return Vec.fromPolar(this._player.rotation, 1); }

    override upkeep(): void {
        const dt = this.game.dt;
        const player = this._player;
        const currentAngle = player.rotation;

        let isSteady = true;

        const pitchRate = Angle.minimize(currentAngle, this._lastAngle);
        if (Math.abs(pitchRate) > nbAimSteadyMaxRate * dt) {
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

        /*
            simulate the limited range of mouse movements
            the idea is this: the center of your mousepad corresponds to a certain point on your screen
            this is the "anchor"
            when using a mouse, you recenter it every once in a while to keep things ergonomic
            we attempt to emulate this behavior by comparing the current aim position to the anchor
            if the deviation is too great, it's as if our "virtual mouse" has gone too far from the center of our mousepad
            and so we take some time to recenter it

            unlike a first-person shooter, base the criteria on distance, rather than aim angle
            to not be completely inane, we'll also just be generous and say "the bots are all using a high scope", thus
            making the distance large
        */
        const aimPoint = Vec.add(player.position, Vec.fromPolar(player.rotation, player.distanceToMouse));
        const target = this._anchorPoint;

        if (Geometry.distanceSquared(aimPoint, target) > nbAimResettleDistance ** 2) {
            // time to recenter our "virtual mouse"
            this._anchorRepositionTimer.start(randomFloat(0.9, 1.1) * nbAimResettleTime);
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

    override aimTowards(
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
        // this prevents spastic, movement caused by the bot quickly finding and switching targets
        if (this._lookAtPriority === priority) {
            if (!this.isAimSteady() || this.getAimSteadyDuration() < nbAimSettleDuration) {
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

    override isAimSteady(): boolean { return this._aimSteadyTimer.hasStarted(); }

    override getAimSteadyDuration(): number {
        return this._aimSteadyTimer.hasStarted()
            ? this._aimSteadyTimer.getElapsedTime()
            : 0;
    }

    override clearPendingAimReply(): void { this._lookAtReplyWhenAimed = undefined; }

    override getMaxMouseSpeed(): number { return nbSaccadeSpeed; }

    override getHullWidth(): number { return 2 * this._player.hitbox.radius; }
    override getHullHeight(): number { return 2 * this._player.hitbox.radius; }

    override getHullMins(): Vector {
        const rad = this._player.hitbox.radius;
        return Vec.create(-rad, -rad);
    }

    override getHullMaxs(): Vector {
        const rad = this._player.hitbox.radius;
        return Vec.create(rad, rad);
    }

    override isAimingOnTarget(): boolean { return this._isSightedIn; }

    override getAimTrackingInterval(): number {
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

    override getTimingError(): number {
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

    override destroy(): void { super.destroy(); }
}
