import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import { Vec } from "@common/utils/vector";
import { Config } from "../config";
import type { Game } from "../game";
import type { Player } from "../objects/player";
import type { PlayerBot } from "./bot";
import { nb_debug_update, nb_update_frequency, nb_update_max_slide, nb_update_time_limit } from "./debugControl";

/*
    update dispatch:

    the bot manager dispatches updates amongst the bots it manages.

    unconditionally, the manager lets bots perform "upkeep" every tick,
    so that bots may perform lightweight tasks.

    the manager aims to perform "full" updates (henceforth referred to
    as a "frame") every `nb_update_frequency` ms.
    frames are alloted a certain time budget (`nb_update_time_limit`), and
    the cumulation of bot updates for that frame should remain below it.

    all bots which haven't updated in the last `nb_update_frequency` ms are
    flagged.
    this concludes the manager's update.

    in the regular game loop, bots ask the manager whether they are allowed
    to update themselves (they do this by hooking into Player#update).

    if the bot was flagged for an update by the manager, then the update
    request is granted if the current frame hasn't exceeded its budget.

    if the frame has exceeded its budget (or if the bot wasn't flagged for
    an update) the manager checks how long ago the bot was last updated.
    this is converted to a tick count and compared to `nb_update_max_slide`.
    if the bot has slid (aka "not updated") for more than the given maximum
    of ticks, the manager grants the request if the frame is below 200% of
    its budget.
    in all other cases, the update request is rejected.
*/

// or: ideal ms-per-tick (40 tps => 25ms, 100 tps => 1ms, etc)
const tickInterval = 1000 / Config.tps;

export class BotManager {
    readonly bots = new Set<PlayerBot>();

    private _updateTickrate: number;
    private _curUpdateStartTime: number;
    private _sumFrameTime: number;

    private _selectedBot?: PlayerBot;
    select(bot: PlayerBot): void { this._selectedBot = bot; }
    deselectAll(): void { this._selectedBot = undefined; }
    getSelected(): PlayerBot | undefined { return this._selectedBot; }

    protected readonly _playerToBot = new Map<Player, PlayerBot>();

    /**
     * Get the bot associated to a player, or `undefined` if none exists
     */
    forPlayer(player: Player): PlayerBot | undefined {
        return this._playerToBot.get(player);
    }

    /**
     * Whether the given player has a bot associated to it
     */
    hasAssociatedBot(player: Player): boolean {
        return this._playerToBot.has(player);
    }

    constructor(
        public readonly game: Game
    ) {
        this._updateTickrate = 0;
        this._curUpdateStartTime = 0;
        this._sumFrameTime = 0;
        this._selectedBot = undefined;
    }

    private static _isDead(bot: PlayerBot): boolean {
        const entity = bot.player;
        if (entity === undefined) return false;
        return entity.dead || entity.disconnected;
    }

    /**
     * The amount of bots that were updated this frame
     */
    private _run = 0;
    /**
     * The amount of bots whose updates were denied (and thus "slid" by)
     */
    private _slid = 0;
    /**
     * The amount of bots this frame who were granted an update because
     * they hadn't been updated in `nb_update_max_slide` ticks.
     *
     * The term blocked slides" refers to the fact that, having received
     * an update, these bots do not become "sliders".
     */
    private _blockedSlides = 0;
    private _curFrame = -1;
    update(): void {
        for (const bot of this.bots) {
            bot.upkeep();
        }

        if (this.bots.size <= 0) return;

        // do full update
        if (this._curFrame !== this.game.now) {
            this._curFrame = this.game.now;
            this._sumFrameTime = 0;
        } else {
            // don't run multiple updates in a tick
            return;
        }

        const tickrate = Numeric.max(0, Math.ceil(nb_update_frequency / tickInterval));

        if (this._updateTickrate !== tickrate) {
            Logger.log(
                `BotManager tickrate changed from ${this._updateTickrate} (${(this._updateTickrate * tickInterval).toFixed(3)}ms)`
                + ` to ${tickrate} (${(tickrate * tickInterval).toFixed(3)}ms)`
            );
            this._updateTickrate = tickrate;
        }

        const now = this.game.now;
        let dead = 0;
        let targetsToRun = 0;

        if (tickrate > 0) {
            for (const bot of this.bots) {
                if (BotManager._isDead(bot)) ++dead;
            }
            targetsToRun = Math.ceil((this.bots.size - dead) / tickrate);
        }

        if (nb_debug_update) {
            let scheduled = 0;
            let nonResponsive = 0;
            let intentionalSliders = 0;

            if (tickrate > 0) {
                for (const bot of this.bots) {
                    if (targetsToRun <= 0) break;

                    if (bot.isFlaggedForUpdate()) {
                        // Was offered a run last tick but didn't take it, push it back
                        // Leave the flag set so that bot will run right away later, but be ignored
                        // until then
                        ++nonResponsive;
                    } else {
                        if (now - bot.getLastUpdateTime() < tickrate * tickInterval) {
                            break;
                        }

                        if (!BotManager._isDead(bot)) {
                            bot.flagForUpdate();
                            --targetsToRun;
                            ++scheduled;
                        }
                    }
                }

                for (const bot of this.bots) {
                    if (now - bot.getLastUpdateTime() >= tickrate * tickInterval) {
                        ++intentionalSliders;
                    }
                }
            } else {
                scheduled = this.bots.size;
            }

            Logger.log(
                `Tick ${this.game.tickCount}: ${this._run} run of ${this.bots.size - dead}, ${this._slid} sliders, `
                + `${this._blockedSlides} blocked slides, scheduled ${scheduled} for next tick, ${intentionalSliders}`
                + ` intentional sliders, ${nonResponsive} nonresponsive, ${dead} dead`
            );
            this._run = this._slid = this._blockedSlides = 0;
        } else {
            for (const bot of this.bots) {
                if (targetsToRun <= 0) break;
                if (bot.isFlaggedForUpdate()) continue;

                if (now - bot.getLastUpdateTime() < tickrate * tickInterval) {
                    break;
                }

                if (!BotManager._isDead(bot)) {
                    bot.flagForUpdate();
                    --targetsToRun;
                }
            }
        }
    }

    /**
     * Dispatch upkeep _after_ `Player#update` (referred to as "late upkeep")
     */
    lateUpkeep(): void {
        for (const bot of this.bots) {
            bot.lateUpkeep();
        }
    }

    getBotUnderCrosshair(picker?: Player): PlayerBot | undefined {
        if (picker === undefined) return;
        const aimPoint = Vec.addInPlace(Vec.fromPolar(picker.rotation, picker.distanceToMouse), picker.position);

        for (const object of this.bots) {
            if (
                object.player.hitbox.isPointInside(aimPoint)
            ) return object;
        }
    }

    getNextBotCount(): number {
        return this.bots.size;
    }

    shouldUpdate(bot: PlayerBot): boolean {
        if (this._updateTickrate < 1) return true;

        let sumFrameTime = 0;

        if (bot.isFlaggedForUpdate()) {
            bot.flagForUpdate(false);
            sumFrameTime = this._sumFrameTime;

            if (nb_update_time_limit > 0) {
                if (sumFrameTime < nb_update_time_limit) {
                    return true;
                } else if (nb_debug_update) {
                    Logger.log(`Tick ${this.game.tickCount}: frame out of budget (${sumFrameTime.toFixed(2)} ≥ ${nb_update_time_limit.toFixed(2)})`);
                }
            }
        }

        const ticksSlid = (this.game.now - bot.getLastUpdateTime()) / tickInterval - this._updateTickrate;
        if (ticksSlid >= nb_update_max_slide) {
            if (
                nb_update_time_limit as number === 0
                || sumFrameTime < nb_update_time_limit * 2
            ) {
                ++this._blockedSlides;
                return true;
            }
        }

        if (nb_debug_update) {
            if (ticksSlid > 0) {
                ++this._slid;
            }
        }

        return false;
    }

    notifyBeginUpdate(bot: PlayerBot): void {
        if (nb_debug_update) {
            ++this._run;
        }

        // has the effect of making 'bot' be the newest element
        // in the Set
        // since Sets are traversed in insertion order, this is
        // equivalent to putting the bot at the 'end' of a set
        this.bots.delete(bot);
        this.bots.add(bot);

        this._curUpdateStartTime = Date.now();
        bot.setLastUpdateTime(this._curUpdateStartTime);
    }

    notifyEndUpdate(bot: PlayerBot): void {
        this._sumFrameTime += Date.now() - this._curUpdateStartTime;
    }

    register(bot: PlayerBot): number {
        this.bots.add(bot);
        this._playerToBot.set(bot.player, bot);
        return this.bots.size;
    }

    unregister(bot: PlayerBot): void {
        this.bots.delete(bot);
        this._playerToBot.delete(bot.player);

        if (bot === this._selectedBot) {
            this._selectedBot = undefined;
        }
    }

    reset(): void {
        // remove bots that are marked as "vanish during reset"
        for (const bot of this.bots) {
            if (bot.isRemovedOnReset()) {
                this.bots.delete(bot);
            }
        }

        this._playerToBot.clear();
        this._selectedBot = undefined;
    }

    destroy(): void {
        this._playerToBot.clear();
        this._selectedBot = undefined;
        this.bots.clear();
    }
}
