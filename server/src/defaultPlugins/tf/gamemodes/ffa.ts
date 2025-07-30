import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { random } from "@common/utils/random";
import { Vec } from "@common/utils/vector";
import { PlayerBody } from "../../../bot/integration/playerBody";
import { PlayerBot } from "../../../bot/integration/playerBot";
import { PlayerIntention } from "../../../bot/integration/playerIntention";
import { PlayerLocomotion } from "../../../bot/integration/playerLocomotion";
import { PlayerVision } from "../../../bot/integration/playerVision";
import { Player } from "../../../objects/player";
import type { TFDriver } from "../../tfDriver";
import { disableLootDrop, giveGear, giveGunFromPool, noAirdropGuns } from "./util";

export function ffa(driver: TFDriver): void {
    const game = driver.game;

    let fst = true;
    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        // spawnSentry(p, { forceLevel: 2 });
        // spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);
        // giveGunFromPool(p, noAirdropGuns, { preload: true });
        // giveGunFromPool(p, noAirdropGuns, { preload: true });

        disableLootDrop(driver);

        setTimeout(() => {
            if (fst) fst = false;
            else {
                p.piercingDamage({ amount: 1e10 });
                p.sendGameOverPacket();
                return;
            }

            const count = 2 as number;
            for (let i = 0; i < count; ++i) {
                const player = new Player(
                    game,
                    undefined,
                    Vec.create(
                        random(0, game.map.width),
                        random(0, game.map.height)
                    )
                );

                const bot = new PlayerBot(
                    player,
                    {
                        locomotion: PlayerLocomotion,
                        body: PlayerBody,
                        intention: PlayerIntention,
                        vision: PlayerVision
                    }
                );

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
