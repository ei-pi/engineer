import { Action } from "../../core/action";
import type { ActionResult, Behavior } from "../../core/behavior";
import { CountdownTimer } from "../../core/util/countdownTimer";
import type { PlayerBot } from "../playerBot";
import { BotAttack } from "./botAttack";

export class SeekAndDestroy extends Action<PlayerBot> {
    protected _giveUpTimer!: CountdownTimer;

    private readonly _duration: number | undefined;

    constructor(duration = -1) {
        super();

        this._duration = undefined;
        if (duration > 0) {
            this._duration = duration;
        }
    }

    override invokeOnStart(
        me: PlayerBot,
        behavior: Behavior<PlayerBot>,
        priorAction?: Action<PlayerBot>,
        buriedUnderMeAction?: Action<PlayerBot>
    ): ActionResult<PlayerBot> {
        if (this._duration !== undefined) {
            this._giveUpTimer = new CountdownTimer(me.game);
            this._giveUpTimer.start(this._duration);
        }

        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        if (this._giveUpTimer.hasStarted() && this._giveUpTimer.isElapsed()) {
            return this.Done("Behavior duration elapsed");
        }

        const threat = me.getVisionInterface().getPrimaryKnownThreat();
        if (threat !== undefined) {
            const engageRange = 90;

            if (me.isRangeLessThan(threat.lastKnownPosition, engageRange)) {
                return this.SuspendFor(new BotAttack(), "Going after an enemy");
            }
        }

        return this.Continue();
    }

    override getName(): string { return "SeekAndDestroy"; }
}
