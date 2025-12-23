import { spawn5050 } from "./spawn5050";
import { bot1v1 } from "./bot1v1";
import { ffa } from "./ffa";
import { vsBotsDefense } from "./vsBotsDefense";
import { vsBotsOffense } from "./vsBotsOffense";
import { full5050 } from "./full5050";
import { botFfa } from "./botFfa";
import type { GamePlugin } from "../pluginManager";

export type Gamemode = (plugin: GamePlugin) => void;

export const gamemodes = {
    ffa,
    vsBotsDefense,
    vsBotsOffense,
    spawn5050,
    full5050,
    bot1v1,
    botFfa
} satisfies Record<string, Gamemode>;
