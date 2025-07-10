import { Action } from "../../core/action";
import type { ActionResult, Behavior } from "../../core/behavior";
import { IntervalTimer } from "../../core/util/intervalTimer";
import type { PlayerBot } from "../playerBot";
import { MainAction } from "./mainAction";

export class BotDead extends Action<PlayerBot> {
    protected _deadTimer!: IntervalTimer;

    override getName(): string { return "Dead"; }

    override invokeOnStart(me: PlayerBot, behavior: Behavior<PlayerBot>, priorAction?: Action<PlayerBot>, buriedUnderMeAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._deadTimer = new IntervalTimer(me.game);
        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    override onStart(me: PlayerBot, priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._deadTimer.start();
        return this.Continue();
    }

    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        if (!me.getEntity().dead) {
            // what
            return this.ChangeTo(new MainAction(), "This should not happen!");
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
