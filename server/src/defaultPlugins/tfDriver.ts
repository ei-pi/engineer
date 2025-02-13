import { AnimationType } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { Numeric } from "@common/utils/math";
import { GamePlugin } from "../pluginManager";
import { Logger } from "@common/utils/logging";
import type { Player } from "../objects/player";

/**
 * Plugin to teleport a player to a map ping when they send one
 */
export class TFDriver extends GamePlugin {
    protected override initListeners(): void {
        const widowmakerId = "widowmaker";
        const rescueRangerId = "rescue_ranger";
        if (!Guns.hasString(widowmakerId)) { Logger.warn("Couldn't find Widowmaker item"); }
        if (!Guns.hasString(rescueRangerId)) { Logger.warn("Couldn't find Rescue Ranger item"); }

        const updateMetalCount = (player: Player): void => {
            for (const weapon of player.inventory.weapons) {
                if (!weapon?.isGun || weapon.definition.idString !== widowmakerId) continue;

                weapon.ammo = player.tfMetal;
            }
        };

        this.on("loot_did_interact", ({ loot, player }) => {
            if (loot.definition.idString !== widowmakerId) {
                return;
            }

            updateMetalCount(player);
        });

        this.on("inv_item_use", (item, ev) => {
            const player = item.owner;

            if (!item.isGun || item.definition.idString !== widowmakerId) {
                return;
            }

            if (player.tfMetal < 30) {
                ev.cancel();
                player.startedAttacking = false;
                player.disableInvulnerability();
                player.animation = AnimationType.GunClick;
                player.setPartialDirty();
                // @ts-expect-error silli
                item._consecutiveShots = 0;
                return;
            }

            player.tfMetal -= 30;

            updateMetalCount(player);
            item.ammo = player.tfMetal + 1; // off-by-one error
        });

        this.on("tf_building_will_damage", ({ tfBuilding, source, weaponUsed }, ev) => {
            if (
                weaponUsed?.definition.idString !== rescueRangerId
                || source === undefined
                || typeof source === "number"
                || !source.isPlayer
                || source.tfTeam !== tfBuilding.tfTeam
            ) return;

            ev.cancel();

            const canRegen = Numeric.min(tfBuilding.definition.maxHealth - tfBuilding.health, 60);
            const spent = Numeric.min(source.tfMetal, canRegen / 4);
            source.tfMetal -= Math.floor(spent);
            tfBuilding.health = Numeric.min(
                tfBuilding.health + spent * 4,
                tfBuilding.definition.maxHealth
            );

            tfBuilding.setPartialDirty();
            updateMetalCount(source);
            source.dirty.weapons = true;
            source.setPartialDirty();
        });

        this.on("player_did_piercing_damaged", ({ player, amount, source, weaponUsed }) => {
            if (
                weaponUsed?.definition.idString !== widowmakerId
                || source === undefined
                || typeof source === "number"
                || !source.isPlayer
                || source === player
            ) return;

            source.tfMetal = Numeric.clamp(Math.ceil(source.tfMetal + amount), 0, 200);
            updateMetalCount(source);
        });
    }
}
