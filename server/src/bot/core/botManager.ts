import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import { Vec } from "@common/utils/vector";
import { Config } from "../../config";
import type { Game } from "../../game";
import type { Player } from "../../objects/player";
import type { AbstractBot } from "./bot";
import { nb_debug_update, nb_update_time_limit as nb_update_time_limit, nb_update_frequency, nb_update_max_slide } from "./debugControl";

export class BotManager {
    readonly bots = new Set<AbstractBot>();

    private _updateTickrate: number;
    private _curUpdateStartTime: number;
    private _sumFrameTime: number;

    private _selectedBot?: AbstractBot;
    select(bot: AbstractBot): void { this._selectedBot = bot; }
    deselectAll(): void { this._selectedBot = undefined; }
    getSelected(): AbstractBot | undefined { return this._selectedBot; }

    protected readonly _playerToBot = new Map<Player, AbstractBot>();

    /**
     * Get the bot associated to a player, or `undefined` if none exists
     */
    forPlayer(player: Player): AbstractBot | undefined {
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

    private static _isDead(bot: AbstractBot): boolean {
        const entity = bot.getEntity();
        if (entity === undefined) return false;
        return entity.dead || entity.disconnected;
    }

    private _run = 0;
    private _slid = 0;
    private _blockedSlides = 0;
    private _curFrame = -1;
    update(): void {
        for (const bot of this.bots) {
            bot.upkeep();
        }

        // do full update
        if (this.bots.size > 0) {
            if (this._curFrame !== this.game.now) {
                this._curFrame = this.game.now;
                this._sumFrameTime = 0;
            } else {
                // don't run multiple ticks in a frame
                return;
            }

            const tickInterval = 1000 / Config.tps;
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

                if (tickrate > 0) {
                    for (const bot of this.bots) {
                        if (targetsToRun <= 0) break;

                        if (bot.isFlaggedForUpdate()) {
                            // Was offered a run last tick but didn't take it, push it back
                            // Leave the flag set so that bot will run right away later, but be ignored
                            // until then
                            ++nonResponsive;
                        } else {
                            if (now - bot.getTickLastUpdate() < tickrate) {
                                break;
                            }

                            if (!BotManager._isDead(bot)) {
                                bot.flagForUpdate();
                                --targetsToRun;
                                ++scheduled;
                            }
                        }
                    }
                } else {
                    scheduled = this.bots.size;
                }

                let intentionalSliders = 0;

                if (tickrate > 0) {
                    for (const bot of this.bots) {
                        if (now - bot.getTickLastUpdate() >= tickrate) {
                            ++intentionalSliders;
                        }
                    }
                }

                Logger.log(
                    `Time ${now}: ${this._run} run of ${this.bots.size - dead}, ${this._slid} sliders, ${this._blockedSlides} blocked slides, scheduled ${scheduled} for next tick, ${intentionalSliders} intentional sliders, ${nonResponsive} nonresponsive, ${dead} dead`
                );
                this._run = this._slid = this._blockedSlides = 0;
            } else {
                for (const bot of this.bots) {
                    if (targetsToRun <= 0) break;

                    if (!bot.isFlaggedForUpdate()) {
                        if (now - bot.getTickLastUpdate() < tickrate) {
                            break;
                        }

                        if (!BotManager._isDead(bot)) {
                            bot.flagForUpdate();
                            --targetsToRun;
                        }
                    }
                }
            }
        }
    }

    getBotUnderCrosshair(picker?: Player): AbstractBot | undefined {
        if (picker !== undefined) {
            const aimPoint = Vec.add(picker.position, Vec.fromPolar(picker.rotation, picker.distanceToMouse));

            for (const object of this.bots) {
                if (
                    object.getEntity().hitbox.isPointInside(aimPoint)
                ) return object;
            }
        }
    }

    getNextBotCount(): number {
        return this.bots.size;
    }

    shouldUpdate(bot: AbstractBot): boolean {
        if (this._updateTickrate < 1) return true;

        let sumFrameTime = 0;

        if (bot.isFlaggedForUpdate()) {
            bot.flagForUpdate(false);
            sumFrameTime = this._sumFrameTime;

            if (nb_update_time_limit > 0) {
                if (sumFrameTime < nb_update_time_limit) {
                    return true;
                } else if (nb_debug_update) {
                    Logger.log(`Time ${this.game.now}: frame out of budget ${sumFrameTime.toFixed(2)}ms > ${nb_update_time_limit.toFixed(2)}`);
                }
            }
        }

        const ticksSlid = this.game.now - bot.getTickLastUpdate() - this._updateTickrate;
        if (ticksSlid >= nb_update_max_slide) {
            if (
                nb_update_time_limit as number === 0
                || sumFrameTime < nb_update_time_limit * 2
            ) {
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

    notifyBeginUpdate(bot: AbstractBot): void {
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
    }

    notifyEndUpdate(bot: AbstractBot): void {
        this._sumFrameTime += Date.now() - this._curUpdateStartTime;
    }

    register(bot: AbstractBot): number {
        this.bots.add(bot);
        this._playerToBot.set(bot.getEntity(), bot);
        return this.bots.size;
    }

    unregister(bot: AbstractBot): void {
        this.bots.delete(bot);
        this._playerToBot.delete(bot.getEntity());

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
