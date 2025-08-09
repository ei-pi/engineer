import { Action } from "../../core/action";
import type { ActionResult } from "../../core/behavior";
import { IntervalTimer } from "../../core/util/intervalTimer";
import type { PlayerBot } from "../playerBot";
import { MainAction } from "./mainAction";

export class BotDead extends Action<PlayerBot> {
    protected _deadTimer: IntervalTimer;

    constructor(actor: PlayerBot) {
        super(actor);

        this._deadTimer = new IntervalTimer(this.actor.game);
    }

    override getName(): string { return "Dead"; }

    override onStart(priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._deadTimer.start();
        return this.Continue();
    }

    override update(interval: number): ActionResult<PlayerBot> {
        if (!this.actor.getEntity().dead) {
            // what
            return this.ChangeTo(new MainAction(this.actor), "This should not happen!");
        }

        if (this._deadTimer.isGreaterThan(5e3)) {
            // TODO
        }

        return this.Continue();
    }

    override destroy(): void {
        super.destroy();
        // @ts-expect-error destructor
        this._deadTimer = undefined;
    }
}
