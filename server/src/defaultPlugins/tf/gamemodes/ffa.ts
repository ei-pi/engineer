import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { random } from "@common/utils/random";
import { Vec } from "@common/utils/vector";
import { MainAction } from "../../../bot/behavior/mainAction";
import { PlayerBot } from "../../../bot/bot";
import { BotBody } from "../../../bot/interfaces/botBody";
import { createIntentionInterface } from "../../../bot/interfaces/botIntention";
import { BotLocomotion } from "../../../bot/interfaces/botLocomotion";
import { BotVision } from "../../../bot/interfaces/botVision";
import { Player } from "../../../objects/player";
import type { TFDriver } from "../../tfDriver";
import { disableLootDrop, giveGear, giveGunFromPool, giveItem, noAirdropGuns } from "./util";

export function ffa(driver: TFDriver): void {
    const game = driver.game;

    let fst = true;
    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        // spawnSentry(p, { forceLevel: 2 });
        // spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);
        giveGunFromPool(p, noAirdropGuns, { preload: true });
        giveGunFromPool(p, noAirdropGuns, { preload: true });
        giveItem(p, "cola");
        giveItem(p, "tablets");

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
                const player = new Player(
                    game,
                    undefined,
                    Vec.create(
                        random(0, game.map.width),
                        random(0, game.map.height)
                    )
                );

                const bot = new PlayerBot(player, {
                    locomotion: BotLocomotion,
                    body: BotBody,
                    intention: createIntentionInterface(MainAction),
                    vision: BotVision
                });

                if (count === 1) {
                    setInterval(() => {
                        const path = bot.getCurrentPath();
                        if (path !== undefined) {
                            p.navPath = path.path.map(s => s.pos);
                            p.dirty.navPath = true;
                        }
                    }, 25);
                }

                giveGear(player, 3);
                giveGunFromPool(player, noAirdropGuns, { preload: true });
                giveGunFromPool(player, noAirdropGuns, { preload: true });
                giveItem(player, "cola");
                giveItem(player, "tablets");

                /* const intention =  */bot.getIntentionInterface();
                /* const locomotion =  */bot.getLocomotionInterface();
                /* const body =  */bot.getBodyInterface();
                /* const vision =  */bot.getVisionInterface();

                game.activatePlayer(
                    player,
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
}
