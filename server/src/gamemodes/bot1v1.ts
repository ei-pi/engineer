import { MainAction } from "@bot/behavior/mainAction";
import { Difficulty, PlayerBot } from "@bot/bot";
import { THE_BIG_ONE } from "@bot/botInterface";
import { BotBody } from "@bot/interfaces/botBody";
import { createIntentionInterface } from "@bot/interfaces/botIntention";
import { BotLocomotion } from "@bot/interfaces/botLocomotion";
import { BotVision } from "@bot/interfaces/botVision";
import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { random } from "@common/utils/random";
import { Vec } from "@common/utils/vector";
import type { GamePlugin } from "../pluginManager";
import { botFriendlyWeapons, disableLootDrop, giveGear, giveGunFromPool, giveStandardHealingItems } from "./util";

export function bot1v1(driver: GamePlugin): void {
    const game = driver.game;

    let fst = true;
    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        // spawnSentry(p, { forceLevel: 2 });
        // spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);
        giveGunFromPool(p, botFriendlyWeapons, { preload: true });
        giveGunFromPool(p, botFriendlyWeapons, { preload: true });
        giveStandardHealingItems(p);

        disableLootDrop(driver);

        setTimeout(() => {
            if (fst) fst = false;
            else {
                p.piercingDamage({ amount: 1e10 });
                p.sendGameOverPacket();
                return;
            }

            const count = 1 as number;
            for (let i = 0; i < count; ++i) {
                const bot = new PlayerBot(
                    game,
                    Vec.create(
                        random(0, game.map.width),
                        random(0, game.map.height)
                    ),
                    {
                        locomotion: BotLocomotion,
                        body: BotBody,
                        intention: createIntentionInterface(MainAction),
                        vision: BotVision
                    }
                );
                bot.difficulty = Difficulty.Hard;

                if (count === 1) {
                    setInterval(() => {
                        const path = bot.getCurrentPath();
                        if (path !== undefined) {
                            p.navPath = path.path.map(s => s.pos);
                            p.dirty.navPath = true;
                        }
                    }, 25);
                }

                giveGear(bot, 3);
                giveGunFromPool(bot, botFriendlyWeapons, { preload: true });
                giveGunFromPool(bot, botFriendlyWeapons, { preload: true });
                giveStandardHealingItems(bot);

                /* const intention =  */bot.getIntentionInterface();
                /* const locomotion =  */bot.getLocomotionInterface();
                /* const body =  */bot.getBodyInterface();
                /* const vision =  */bot.getVisionInterface();

                game.activatePlayer(
                    bot,
                    {
                        name: "BOT",
                        protocolVersion: GameConstants.protocolVersion,
                        type: PacketType.Join,
                        isMobile: false,
                        emotes: [],
                        skin: Skins.fromString("hazel_jumpsuit")
                    }
                );
            }
        }, 2e3);
    });

    driver.on("game_end", () => {
        console.log(THE_BIG_ONE.toString());
    });
}
