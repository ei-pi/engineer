import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { randomPointInsideCircle } from "@common/utils/random";
import { Vec } from "@common/utils/vector";
import { BotIntention } from "../../../bot/core/interfaces/botIntention";
import { PlayerBody } from "../../../bot/integration/playerBody";
import { PlayerBot } from "../../../bot/integration/playerBot";
import { PlayerIntention } from "../../../bot/integration/playerIntention";
import { PlayerLocomotion } from "../../../bot/integration/playerLocomotion";
import { PlayerVision } from "../../../bot/integration/playerVision";
import { makePathCost } from "../../../navigation/path/functors";
import { PathFollower } from "../../../navigation/path/pathFollow";
import { RouteType } from "../../../navigation/pathfind";
import { Player } from "../../../objects/player";
import type { TFDriver } from "../../tfDriver";
import { disableLootDrop, giveGear } from "./util";

const wanderMode = false;

export function ffa(driver: TFDriver): void {
    const game = driver.game;

    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        // spawnSentry(p, { forceLevel: 2 });
        // spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);

        disableLootDrop(driver);

        setTimeout(() => {
            // return;
            const player = new Player(
                game,
                undefined,
                randomPointInsideCircle(
                    Vec.create(50, 50),
                    50
                )
            );

            // const traceFilter = traverseFilter(player, false);

            const bot = new PlayerBot(
                player,
                {
                    locomotion: PlayerLocomotion,
                    body: PlayerBody,
                    intention: wanderMode ? PlayerIntention : BotIntention,
                    vision: PlayerVision
                }
            );

            const path = new PathFollower(game.map.navMesh);
            const cost = makePathCost(bot, RouteType.Default);

            giveGear(player, 3);

            /* const intention =  */bot.getIntentionInterface();
            /* const locomotion =  */bot.getLocomotionInterface();
            /* const body =  */bot.getBodyInterface();
            /* const vision =  */bot.getVisionInterface();

            const target = Vec.create(190, 282);
            let madePath = false;

            setInterval(() => {
                // bot.update();
                if (wanderMode) {
                    const path = bot.getCurrentPath();
                    if (path !== undefined) {
                        p.navPath = path.path.map(s => s.pos);
                        p.dirty.navPath = true;
                    }
                } else {
                    if (madePath) {
                        path.update(bot);
                    }
                }
            }, 25);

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

            driver.on("inv_item_use", i => {
                if (i.owner !== p) return;

                Vec.addInto(target, p.position, Vec.rotate(Vec.create(p.distanceToMouse, 0), p.rotation));

                madePath = path.computeToPos(bot, target, cost, 0, true, false);
                madePath ||= path.isValid();

                p.navPath = path.path.map(s => s.pos);
                p.dirty.navPath = true;
            });

            driver.on("inv_item_use_alt", i => {
                if (i.owner !== p) return;

                if (wanderMode) {
                    const path = bot.getCurrentPath();
                    if (path !== undefined) {
                        player.teleportTo(path.getEndPosition());
                        bot.onMoveToSuccess(path);
                        path.invalidate();
                    }
                } else {
                    bot.onMoveToSuccess(path);
                    path.invalidate();
                    player.teleportTo(target);
                }
            });
        }, 2e3);
    });
}
