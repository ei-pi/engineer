import { createIntentionInterface } from "../core/interfaces/botIntention";
import { MainAction as MainPlayerAction } from "./behavior/mainAction";
import type { PlayerBot } from "./playerBot";

export const PlayerIntention = createIntentionInterface<PlayerBot>(MainPlayerAction);
