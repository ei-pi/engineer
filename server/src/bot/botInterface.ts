import { Config } from "../config";
import type { Game } from "../game";
import { SegmentedNamespacedReentrantProfiler } from "../utils/profiler";
import type { PlayerBot } from "./bot";
import { BotEventPropagator, type EventPropagator } from "./interfaces/botEventPropagator";

export const THE_BIG_ONE = new SegmentedNamespacedReentrantProfiler();

/**
 * Some component of a bot's being. The 4 used are:
 * - {@linkcode BotBody} to control a bot's physical body
 * - {@linkcode BotLocomotion} to control how a bot traverses its environment
 * - {@linkcode BotIntention} to control a bot's goals and behaviors
 * - {@linkcode BotVision} to control how a bot sees its environment
 *
 * These base classes as listed are very bare to the point of probably being
 * dysfunctional (methods are just implemented with stubs); the way these interfaces
 * work is that you're supposed to subclass them to suit the type of bots
 * you want to create.
 */
export abstract class BotComponent extends BotEventPropagator {
    protected readonly game: Game; // === this.bot.manager.game

    private _lastUpdateTime: number;

    private _curInterval: number;
    getUpdateInterval(): number { return this._curInterval; }

    /**
     * You should not have to read/modify this
     */
    _nextComponent: BotComponent | undefined;
    override firstContainedResponder(): EventPropagator | undefined { return this._nextComponent; }
    override nextContainedResponder(current: EventPropagator): EventPropagator | undefined { if (current instanceof BotComponent) return current._nextComponent; }

    readonly bot: PlayerBot;

    constructor(bot: PlayerBot) {
        super();

        this.bot = bot;
        this._curInterval = 1000 / Config.tps;
        this._lastUpdateTime = 0;
        this.game = this.bot.manager.game;

        registerComponent(bot, this);
    }

    computeUpdateInterval(): boolean {
        const now = this.game.now;
        if (this._lastUpdateTime !== 0) {
            const interval = now - this._lastUpdateTime;
            const minInterval = 1e-4;

            if (interval > minInterval) {
                this._curInterval = interval;
                this._lastUpdateTime = now;
                return true;
            }

            return false;
        }

        // first update
        // just choose arbitrary but reasonable defaults
        this._curInterval = 1 / 30;
        this._lastUpdateTime = now - this._curInterval;

        return true;
    }

    reset(): void {
        this._lastUpdateTime = 0;
        this._curInterval = 1000 / Config.tps;
    }

    abstract update(): void;

    upkeep(): void {
        /* does nothing by default */
    }

    lateUpkeep(): void {
        /* does nothing by default */
    }

    destroy(): void {
        /* does nothing by default */
    }
}

function registerComponent(bot: PlayerBot, component: BotComponent): void {
    component._nextComponent = bot._componentList;
    bot._componentList = component;
}

export const enum BotReplyFailureReason {
    Denied,
    Interrupted,
    Failed
}

/**
 * A reply to a certain task that can succeed or fail. Subclassing allows you to create a "type of reply",
 * which can then be "invoked" at will. Similar to a callback factory of sorts
 *
 * As a simplified example:
 * ```ts
 * // let's say we're making an app to post & comment on images
 *
 * // base class, no bot stuff
 * class Reply {
 *     onSuccess(): void { }
 *     onFail(reason: BotReplyFailureReason): void { }
 * }
 *
 * class ImageUploadReply extends Reply {
 *   override onSuccess(): void {
 *     // show message to the user
 *   }
 *
 *   override onFail(reason: BotReplyFailureReason): void {
 *     // show a popup with the failure reason
 *   }
 * }
 *
 * class PostCommentReply extends Reply {
 *   override onSuccess(): void {
 *     // show the updated comment thread
 *   }
 *
 *   override onFail(reason: BotReplyFailureReason): void {
 *     // show a popup with the failure reason
 *   }
 * }
 *
 * // now some functions
 * // if you don't care about the result, don't give anything to 'reply'
 * function postImage(src: string, reply?: ImageUploadReply): void {
 *   try {
 *     // connect to the server
 *     // upload the image
 *     reply?.onSuccess();
 *   } catch (e) {
 *     reply?.onFail(determineReplyFailureReason(e));
 *   }
 * }
 * ```
 */
export class BotReply {
    onSuccess(bot: PlayerBot): void { /* do nothing by default */ }
    onFail(bot: PlayerBot, reason: BotReplyFailureReason): void { /* do nothing by default */ }
}
