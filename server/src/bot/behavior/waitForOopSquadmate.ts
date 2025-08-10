import { Action } from "../action";
import type { ActionResult } from "../behavior";
import type { PlayerBot } from "../bot";
import { CountdownTimer } from "../util/countdownTimer";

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
