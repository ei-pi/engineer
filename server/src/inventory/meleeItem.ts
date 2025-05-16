import { AnimationType, FireMode } from "@common/constants";
import type { MeleeDefinition } from "@common/definitions/items/melees";
import { PerkIds } from "@common/definitions/items/perks";
import { type Hitbox } from "@common/utils/hitbox";
import { ItemType, type ReifiableDef } from "@common/utils/objectDefinitions";
import type { Building } from "../objects/building";
import type { ItemData } from "../objects/loot";
import type { Obstacle } from "../objects/obstacle";
import type { Player } from "../objects/player";
import type { Projectile } from "../objects/projectile";
import { InventoryItemBase } from "./inventoryItem";
import { getMeleeHitbox, getMeleeTargets } from "@common/utils/gameHelpers";

/**
 * A class representing a melee weapon
 */
export class MeleeItem extends InventoryItemBase.derive(ItemType.Melee) {
    private _autoUseTimeoutID?: NodeJS.Timeout;

    /**
     * Constructs a new melee weapon
     * @param idString The `idString` of a `MeleeDefinition` in the item schema that this object is to base itself off of
     * @param owner The `Player` that owns this melee weapon
     * @throws {TypeError} If the `idString` given does not point to a definition for a melee weapon
     */
    constructor(idString: ReifiableDef<MeleeDefinition>, owner: Player, data?: ItemData<MeleeDefinition>) {
        super(idString, owner);

        if (this.category !== ItemType.Melee) {
            throw new TypeError(`Attempted to create a Melee object based on a definition for a non-melee object (Received a ${this.category as unknown as string} definition)`);
        }

        if (data) {
            this.stats.kills = data.kills;
            this.stats.damage = data.damage;
        }
    }

    /**
     * As the name implies, this version does not check whether the firing delay
     * has been respected. Used in conjunction with other time-keeping mechanisms,
     * namely setTimeout
     */
    private _useItemNoDelayCheck(skipAttackCheck: boolean): void {
        const owner = this.owner;

        const satisfiesPreflights = (): boolean => owner.activeItem === this
            && (owner.attacking || skipAttackCheck)
            && !owner.dead
            && !owner.downed
            && !owner.disconnected;

        if (
            !satisfiesPreflights()
            || this.owner.game.pluginManager.emit("inv_item_use", this) !== undefined
        ) {
            return;
        }
        clearTimeout(this._autoUseTimeoutID);

        const definition = this.definition;

        this.lastUse = owner.game.now;
        owner.animation = AnimationType.Melee;
        owner.setPartialDirty();

        owner.action?.cancel();

        const hitDelay = definition.hitDelay ?? 50;
        this.owner.game.addTimeout((): void => {
            if (!satisfiesPreflights()) return;

            type MeleeObject = (Player | Obstacle | Building | Projectile) & { hitbox: Hitbox };

            const hitbox = getMeleeHitbox(owner, definition);
            const objects = owner.game.grid.intersectsHitbox(hitbox);
            const targets = getMeleeTargets<MeleeObject>(hitbox, definition, owner, owner.game.teamMode, objects);

            for (const target of targets) {
                const object = target.object;

                let multiplier = 1;

                multiplier *= this.owner.mapPerkOrDefault(PerkIds.Berserker, ({ damageMod }) => damageMod, 1);
                multiplier *= this.owner.mapPerkOrDefault(PerkIds.Lycanthropy, ({ damageMod }) => damageMod, 1);
                multiplier *= this.owner.mapPerkOrDefault(PerkIds.Infected, ({ damageMod }) => damageMod, 1);

                if (object.isObstacle) {
                    multiplier *= definition.piercingMultiplier !== undefined && object.definition.impenetrable
                        ? definition.piercingMultiplier
                        : definition.obstacleMultiplier;

                    if (object.definition.material === "ice") {
                        multiplier *= definition.iceMultiplier ?? 0.01;
                    }
                }

                if (object.isProjectile) {
                    multiplier *= definition.obstacleMultiplier;
                }

                object.damage({
                    amount: definition.damage * multiplier,
                    source: owner,
                    weaponUsed: this
                });

                if (object.isObstacle && !object.dead) {
                    object.interact(this.owner);
                }
            }

            if (definition.fireMode === FireMode.Auto || owner.isMobile) {
                clearTimeout(this._autoUseTimeoutID);
                this._autoUseTimeoutID = setTimeout(
                    () => this._useItemNoDelayCheck(false),
                    (
                        targets.length && definition.attackCooldown
                            ? definition.attackCooldown
                            : definition.cooldown
                    ) - hitDelay
                );
            }
        }, hitDelay);
    }

    stopUse(): void {
        // if (this.owner.game.pluginManager.emit("inv_item_stop_use", this) !== undefined) return;
        // there's no logic in this method, so just emit the event and exit. if there ever comes
        // the need to put logic here, uncomment the line above and remove the current one

        this.owner.game.pluginManager.emit("inv_item_stop_use", this);
    }

    override itemData(): ItemData<MeleeDefinition> {
        return {
            kills: this.stats.kills,
            damage: this.stats.damage
        };
    }

    override useItem(): void {
        super._bufferAttack(
            this.definition.cooldown,
            () => this._useItemNoDelayCheck(true)
        );
    }
}
