import { CircleHitbox } from "@common/utils/hitbox";
import { random } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameMap } from "../map";
import { GamePlugin } from "../pluginManager";
import { Player } from "../objects/player";
import { TFBuilding } from "../objects/tfBuilding";
import { Numeric } from "@common/utils/math";
import { TFConstants } from "@common/definitions/tf/tfConstants";

export class RespawnPlugin extends GamePlugin {
    private readonly respawnChance = 0.9;

    protected initListeners(): void {
        this.on("player_will_die", ({ params: { source }, player }, ev) => {
            if (
                Math.random() > this.respawnChance
                || this.game.gas.getDef().finalStage
            ) return;

            ev.cancel();
            player.cancelAction();
            player.clearAction();
            player.health = player.maxHealth;
            player.lastFreeSwitch = -1;
            player.lastNavArea = undefined;
            if (source instanceof Player) {
                source.tfMetal = Numeric.clamp(source.tfMetal + 100, 0, TFConstants.maxMetal);
            } else if (source instanceof TFBuilding) {
                source.owner.tfMetal = Numeric.clamp(source.owner.tfMetal + 50, 0, TFConstants.maxMetal);
                ++source.kills;
            }

            for (const weapon of player.inventory.weapons) {
                if (!weapon?.isGun) continue;

                weapon.ammo = weapon.currentMaxCapacity();
                weapon.lastUse = -1;
                weapon.lastUseAlt = -1;
                weapon.switchDate = -1;
            }

            player.teleportTo(this.pickSpawnPoint(this.game.map));
        });
    }

    private pickSpawnPoint(map: GameMap): Vector {
        const { width, height, oceanSize } = map;
        const availableWidth = width - 2 * oceanSize;
        const availableHeight = height - 2 * oceanSize;

        const spawnExtents = {
            min: Vec.create(0, 0),
            max: Vec.create(1, 1)
        };

        const getPos = (): Vector => Vec.create(
            random(spawnExtents.min.x * availableWidth + oceanSize, spawnExtents.max.x * availableWidth + oceanSize),
            random(spawnExtents.min.y * availableHeight + oceanSize, spawnExtents.max.y * availableHeight + oceanSize)
        );

        let position: Vector;
        let iter = 0;
        do {
            position = map.getRandomPosition(
                new CircleHitbox(2.25),
                {
                    getPosition: getPos
                }
            ) ?? getPos();
            ++iter;
            if (iter >= 100) break;
        } while (map.game.gas.isInGas(position));

        return position;
    }
}
