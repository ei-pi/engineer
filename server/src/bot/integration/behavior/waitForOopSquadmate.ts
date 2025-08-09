import { Action } from "../../core/action";
import type { ActionResult } from "../../core/behavior";
import { CountdownTimer } from "../../core/util/countdownTimer";
import type { PlayerBot } from "../playerBot";

export class WaitForOopSquadmate extends Action<PlayerBot> {
    protected _waitTimer: CountdownTimer;

    constructor(actor: PlayerBot) {
        super(actor);

        this._waitTimer = new CountdownTimer(actor.game);
    }

    override onStart(priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._waitTimer.start(2e3);
        return this.Continue();
    }

    override update(interval: number): ActionResult<PlayerBot> {
        if (this._waitTimer.isElapsed()) {
            return this.Done("Timeout");
        }

        const squad = this.actor.getSquad();

        if (!squad?.isLeader(this.actor)) {
            return this.Done("No squad");
        }

        if (squad.isInFormation()) {
            return this.Done("Everyone in formation");
        }

        return this.Continue();
    }

    override getName(): string { return "WaitForOopSquadmate"; }
}
