import type { AbstractBot } from "../core/bot";
import { createIntentionInterface } from "../core/interfaces/botIntention";
import { MainAction as MainPlayerAction } from "./behavior/mainAction";

export const PlayerIntention = createIntentionInterface<AbstractBot>(MainPlayerAction);
