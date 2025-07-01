import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { randomPointInsideCircle } from "@common/utils/random";
import { Vec } from "@common/utils/vector";
import { LookAtPriorityType } from "../../../bot/core/interfaces/botBody";
import { BotIntention } from "../../../bot/core/interfaces/botIntention";
import { PlayerBody, PressFireButtonReply } from "../../../bot/integration/playerBody";
import { PlayerBot } from "../../../bot/integration/playerBot";
import { PlayerLocomotion } from "../../../bot/integration/playerLocomotion";
import { PlayerVision } from "../../../bot/integration/playerVision";
import { Player } from "../../../objects/player";
import type { TFDriver } from "../../tfDriver";
import { disableLootDrop, engiMelees, giveGear, giveMeleeFromPool, spawnDispenser, spawnSentry, spawnTelePair } from "./util";

export function ffa(driver: TFDriver): void {
    const game = driver.game;

    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        spawnSentry(p, { forceLevel: 0, mini: true });
        spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        spawnTelePair(p, { forceLevel: 2 });
        giveMeleeFromPool(p, engiMelees);

        disableLootDrop(driver);

        setTimeout(() => {
            const player = new Player(
                game,
                undefined,
                randomPointInsideCircle(
                    Vec.create(50, 50),
                    50
                )
            );

            const bot = new PlayerBot(
                player,
                {
                    locomotion: PlayerLocomotion,
                    body: PlayerBody,
                    intention: BotIntention,
                    vision: PlayerVision
                }
            );

            giveGear(player, 3);

            // const intention = bot.getIntentionInterface();
            const locomotion = bot.getLocomotionInterface();
            const body = bot.getBodyInterface();
            const vision = bot.getVisionInterface();

            setInterval(() => {
                const known = vision.getClosestKnown();
                if (known?.target === undefined) return;

                locomotion.approach(known.lastKnownPosition);
                body.aimTowards(known.lastKnownPosition, LookAtPriorityType.Mandatory, 25, new PressFireButtonReply());
            });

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
        }, 2e3);
    });
}
