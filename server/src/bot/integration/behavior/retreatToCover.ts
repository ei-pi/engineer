import { Action } from "../../core/action";
import type { PlayerBot } from "../playerBot";

export class RetreatToCover extends Action<PlayerBot> {
    override getName(): string { return "RetreatToCover"; }
}
