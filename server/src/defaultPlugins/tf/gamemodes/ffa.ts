import { GameConstants } from "@common/constants";
import { Skins } from "@common/definitions/items/skins";
import { PacketType } from "@common/packets/packet";
import { Vec } from "@common/utils/vector";
import { BotIntention } from "../../../bot/core/interfaces/botIntention";
import { PlayerBody } from "../../../bot/integration/playerBody";
import { PlayerBot } from "../../../bot/integration/playerBot";
import { PlayerLocomotion } from "../../../bot/integration/playerLocomotion";
import { PlayerVision } from "../../../bot/integration/playerVision";
import { makePathCost } from "../../../navigation/path/functors";
import { PathResultType } from "../../../navigation/path/path";
import { PathFollower } from "../../../navigation/path/pathFollow";
import { RouteType } from "../../../navigation/pathfind";
import { Player } from "../../../objects/player";
import type { TFDriver } from "../../tfDriver";
import { disableLootDrop, giveGear } from "./util";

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
                // randomPointInsideCircle(
                    Vec.create(50, 50),
                //     50
                // )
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

            const path = new PathFollower(game.map.navMesh);

            const cost = makePathCost(bot, RouteType.Default);

            giveGear(player, 3);

            const intention = bot.getIntentionInterface();
            const locomotion = bot.getLocomotionInterface();
            const body = bot.getBodyInterface();
            const vision = bot.getVisionInterface();

            let done = false;
            setInterval(() => {
                if (!done && player.lastNavArea !== undefined) {
                    path.computeToPos(bot, Vec.create(220, 220), cost);
                    done = true;
                    console.log(path._path.map(s => s.pos));
                }

                // bot.update();
                if (done) {
                    path.update(bot);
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
        }, 5e3);
    });
}
