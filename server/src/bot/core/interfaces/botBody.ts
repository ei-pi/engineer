import { GameConstants } from "@common/constants";
import { Vec, type Vector } from "@common/utils/vector";
import { BotComponent, BotReplyFailureReason, type BotReply } from "../botInterface";
import type { GameplayEntity } from "../knownEntity";
import { randomFloat } from "@common/utils/random";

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
 * Interface for controlling a bot's body
 */
export class BotBody extends BotComponent {
    override reset(): void { super.reset(); }

    override update(): void { /* do nothing */ }

    getEyePosition(): Vector {
        return Vec.clone(this.bot.getEntity().position);
    }

    /**
     * Returns a unit vector pointing in the direction of view
     */
    getViewVector(): Vector {
        return Vec.fromPolar(this.bot.getEntity().rotation, 1);
    }

    aimTowards(
        target: Vector | GameplayEntity | undefined,
        priority = LookAtPriorityType.Boring,
        duration = 0,
        replyWhenAimed?: BotReply,
        reason?: string
    ): void {
        replyWhenAimed?.onFail(this.bot, BotReplyFailureReason.Failed);
    }

    /**
     * Whether the bot has achieved its most recent `lookat` target
     */
    isAimingOnTarget(): boolean { return false; }

    /**
     * Whether the bot is not rapidly turning to look somewhere else
     */
    isAimSteady(): boolean { return true; }

    /**
     * Return the duration in ms that the bot has not been rotating
     */
    getAimSteadyDuration(): number { return 0; }

    /**
     * Return how far into the future we should predict (in milliseconds) our
     * moving subject's position to aim at when tracking subject look-ats
     */
    getAimSubjectLeadTime(): number { return 0; }

    /**
     * Return how often (in ms) we should sample our target's position and velocity
     * to update our aim tracking, to allow realistic slop in tracking
     */
    getAimTrackingInterval(): number { return 0; }

    /**
     * Clear out currently pending `replyWhenAimed` callback
     */
    clearPendingAimReply(): void { /* does nothing by default */ }

    /**
     * Maximum speed for this bot's "virtual mouse", units/ms
     */
    getMaxMouseSpeed(): number { return 1; }

    /**
     * Error for timing events
     *
     * 0.5 = 50%, 0.1 = 10%, etc
     */
    getTimingError(): number { return 0; }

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

    getHullWidth(): number { return 2 * GameConstants.player.radius; }
    getHullHeight(): number { return 2 * GameConstants.player.radius; }

    getHullMins(): Vector {
        const width = this.getHullWidth();
        const height = this.getHullHeight();

        return Vec.create(-width / 2, -height / 2);
    }

    getHullMaxs(): Vector {
        const width = this.getHullWidth();
        const height = this.getHullHeight();

        return Vec.create(width / 2, height / 2);
    }

    destroy(): void { super.destroy(); }
}
