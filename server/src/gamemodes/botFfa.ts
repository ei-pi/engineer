import { MainAction } from "@bot/behavior/mainAction";
import { PlayerBot } from "@bot/bot";
import { BotBody } from "@bot/interfaces/botBody";
import { createIntentionInterface } from "@bot/interfaces/botIntention";
import { BotLocomotion } from "@bot/interfaces/botLocomotion";
import { BotVision } from "@bot/interfaces/botVision";
import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { CircleHitbox } from "@common/utils/hitbox";
import { random } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { GamePlugin } from "../pluginManager";
import { botFriendlyWeapons, giveGear, giveGunFromPool, giveStandardHealingItems } from "./util";

export function botFfa(driver: GamePlugin): void {
    const game = driver.game;

    // disableLootDrop(driver);

    let getSpawnPos!: () => Vector;

    driver.on("game_created", () => {
        const { width, height, oceanSize } = game.map;
        const availableWidth = width - 2 * oceanSize;
        const availableHeight = height - 2 * oceanSize;
        getSpawnPos = (): Vector => {
            const spawnExtents = { min: Vec.create(0, 0), max: Vec.create(1, 1) };

            const getPos = (): Vector => Vec.create(
                random(spawnExtents.min.x * availableWidth + oceanSize, spawnExtents.max.x * availableWidth + oceanSize),
                random(spawnExtents.min.y * availableHeight + oceanSize, spawnExtents.max.y * availableHeight + oceanSize)
            );

            return game.map.getRandomPosition(
                new CircleHitbox(2.25),
                {
                    getPosition: getPos
                }
            ) ?? getPos();
        };
    });

    driver.on("player_did_connect", p => {
        giveGear(p, 3);

        p.teleportTo(getSpawnPos());
        p.adrenaline = p.maxAdrenaline;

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
                const bot = new PlayerBot(
                    game,
                    getSpawnPos(),
                    {
                        locomotion: BotLocomotion,
                        body: BotBody,
                        intention: createIntentionInterface(MainAction),
                        vision: BotVision
                    }
                );

                giveGear(bot, 3);
                giveGunFromPool(bot, botFriendlyWeapons, { preload: true });
                giveGunFromPool(bot, botFriendlyWeapons, { preload: true });
                giveStandardHealingItems(bot);
                bot.adrenaline = bot.maxAdrenaline;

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

    const cheatDeathChance = 0.8;
    driver.on("player_will_die", ({ params, player }, event) => {
        if (Math.random() >= cheatDeathChance || game.gas.getDef().finalStage) return;

        event.cancel();
        let pos: Vector;
        do {
            pos = getSpawnPos();
        } while (game.gas.isInGas(pos));

        player.teleportTo(pos);
        player.dead = false;
        player.health = player.maxHealth;
        player.adrenaline = player.maxAdrenaline;

        for (const weapon of player.inventory.weapons) {
            if (weapon?.isGun) {
                weapon.ammo = weapon.currentMaxCapacity();
            }
        }

        player.cancelAction();
        player.setDirty();
    });
}
