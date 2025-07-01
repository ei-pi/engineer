import { Action } from "../../core/action";
import type { ActionResult, Behavior } from "../../core/behavior";
import { CountdownTimer } from "../../core/util/countdownTimer";
import type { PlayerBot } from "../playerBot";

export class WaitForOopSquadmate extends Action<PlayerBot> {
    protected _waitTimer!: CountdownTimer;

    override invokeOnStart(
        me: PlayerBot,
        behavior: Behavior<PlayerBot>,
        priorAction?: Action<PlayerBot>,
        buriedUnderMeAction?: Action<PlayerBot>
    ): ActionResult<PlayerBot> {
        this._waitTimer = new CountdownTimer(me.game);

        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    override onStart(me: PlayerBot, priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._waitTimer.start(2e3);
        return this.Continue();
    }

    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        if (this._waitTimer.isElapsed()) {
            return this.Done("Timeout");
        }

        const squad = me.getSquad();

        if (!squad?.isLeader(me)) {
            return this.Done("No squad");
        }

        if (squad.isInFormation()) {
            return this.Done("Everyone in formation");
        }

        return this.Continue();
    }

    override getName(): string { return "WaitForOopSquadmate"; }
}
