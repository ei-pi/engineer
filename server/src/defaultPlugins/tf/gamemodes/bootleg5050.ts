import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { CircleHitbox } from "@common/utils/hitbox";
import { random } from "@common/utils/random";
import { TFTeam } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { MainAction } from "../../../bot/behavior/mainAction";
import { PlayerBot } from "../../../bot/bot";
import { BotBody } from "../../../bot/interfaces/botBody";
import { createIntentionInterface } from "../../../bot/interfaces/botIntention";
import { BotLocomotion } from "../../../bot/interfaces/botLocomotion";
import { BotVision } from "../../../bot/interfaces/botVision";
import type { TFDriver } from "../../tfDriver";
import { assignToTeam, botFriendlyWeapons, disableLootDrop, giveGear, giveGunFromPool, giveStandardHealingItems } from "./util";

export function bootleg5050(driver: TFDriver): void {
    const game = driver.game;

    disableLootDrop(driver);

    driver.on("player_did_connect", p => {
        const { width, height, oceanSize } = game.map;
        const availableWidth = width - 2 * oceanSize;
        const availableHeight = height - 2 * oceanSize;

        const getSpawnPos = (isRed: boolean): Vector => {
            const spawnExtents = isRed
                ? { min: Vec.create(0, 0), max: Vec.create(0.5, 0.5) }
                : { min: Vec.create(0.5, 0.5), max: Vec.create(1, 1) };

            const getPos = (): Vector => Vec.create(
                random(spawnExtents.min.x * availableWidth + oceanSize, spawnExtents.max.x * availableWidth - oceanSize),
                random(spawnExtents.min.x * availableHeight + oceanSize, spawnExtents.max.x * availableHeight - oceanSize)
            );

            return game.map.getRandomPosition(
                new CircleHitbox(2.25),
                {
                    getPosition: getPos
                }
            ) ?? getPos();
        };

        giveGear(p, 3);

        assignToTeam(p, TFTeam.RED);
        p.teleportTo(getSpawnPos(true));

        // spawnSentry(p, { forceLevel: 2 });
        // spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);

        giveGunFromPool(p, botFriendlyWeapons, { preload: true });
        giveGunFromPool(p, botFriendlyWeapons, { preload: true });
        giveStandardHealingItems(p);

        setTimeout(() => {
            const count = 99 as number;
            for (let i = 0; i < count; ++i) {
                const isRed = i % 2 === 1;

                const bot = new PlayerBot(
                    game,
                    getSpawnPos(isRed),
                    {
                        locomotion: BotLocomotion,
                        body: BotBody,
                        intention: createIntentionInterface(MainAction),
                        vision: BotVision
                    }
                );

                assignToTeam(bot, isRed ? TFTeam.RED : TFTeam.BLU);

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
                        skin: Skins.fromString(isRed ? "red_tomato" : "blue_blood")
                    }
                );
            }
        }, 2e3);
    });
}
