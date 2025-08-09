import { Action } from "../../core/action";
import type { PlayerBot } from "../playerBot";
import { SeekAndDestroy } from "./seekAndDestroy";
import { SquadAttack } from "./squadAttack";

export class ScenarioMonitor extends Action<PlayerBot> {
    override getName(): string { return "ScenarioMonitor"; }

    override initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined {
        return this.desiredScenarioAndClassAction(me);
    }

    private desiredScenarioAndClassAction(me: PlayerBot): Action<PlayerBot> {
        if (me.isInASquad()) {
            return new SquadAttack(me);
        }

        return new SeekAndDestroy(me);
    }
}
