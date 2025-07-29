import { GameConstants } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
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
import { disableLootDrop, giveGear, giveGunFromPool } from "./util";

export function ffa(driver: TFDriver): void {
    const game = driver.game;

    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        // spawnSentry(p, { forceLevel: 2 });
        // spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);
        // giveGunFromPool(p, Guns.definitions.map(v => v.idString), { preload: true });
        // giveGunFromPool(p, Guns.definitions.map(v => v.idString), { preload: true });

        disableLootDrop(driver);

        setTimeout(() => {
            for (let i = 0; i < 100; ++i) {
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

                giveGear(player, 3);
                giveGunFromPool(player, Guns.definitions.map(v => v.idString), { preload: true });
                giveGunFromPool(player, Guns.definitions.map(v => v.idString), { preload: true });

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
