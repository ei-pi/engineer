import type { Layer } from "@common/constants";
import { Guns, type GunDefinition } from "@common/definitions/items/guns";
import { Throwables, type ThrowableDefinition } from "@common/definitions/items/throwables";
import { StatusFXIds } from "@common/definitions/statusFX";
import { hammerUnits, TFConstants } from "@common/definitions/tf/tfConstants";
import { type Hitbox } from "@common/utils/hitbox";
import { equivLayer } from "@common/utils/layer";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { type Vector } from "@common/utils/vector";
import type { Game } from "../../../game";
import { GunItem } from "../../../inventory/gunItem";
import type { GameObject } from "../../../objects/gameObject";
import type { Player } from "../../../objects/player";
import { type ProjectileParams } from "../../../objects/projectile";
import { dragonsFuryId, dragonsFuryShotId } from "../tfUtils";
import { UniformVelocityProjectile } from "./uvProjectile";

const dragonsFuryItem = Guns.fromString(dragonsFuryId);
const dragonsFuryProjectile = Throwables.fromString(dragonsFuryShotId);
const projSpeed = hammerUnits(3000);

const shotMaxRangeSquared = hammerUnits(526) ** 2;

export class DragonFuryShot extends UniformVelocityProjectile {
    readonly damagedEntities = new Set<GameObject>();

    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player,
        params: {
            maxRangeSquared: number
            definition: ThrowableDefinition
            itemSrc: GunDefinition
            speed: number
        } = {
            maxRangeSquared: shotMaxRangeSquared,
            definition: dragonsFuryProjectile,
            itemSrc: dragonsFuryItem,
            speed: projSpeed
        },
        projectileParamOverrides: Partial<ProjectileParams> = {}
    ) {
        super(
            game,
            position,
            layer,
            item,
            owner,
            params.definition,
            params.itemSrc,
            params.speed,
            params.maxRangeSquared,
            projectileParamOverrides
        );
        this._angularVelocity = 0;
        this.rotation = owner.rotation;
    }

    protected override getWorkingHitbox(): Hitbox {
        return this.hitbox;
    }

    protected override handleCollisionAgainstObject(object: GameObject): boolean {
        const { isObstacle, isPlayer, isBuilding, isTFBuilding } = object;

        // ignore this object if…
        if (
            !(isBuilding || isObstacle || isPlayer || isTFBuilding)
            || object.dead // …it's dead (duh)
            || object.hitbox === undefined
            || !equivLayer(object as { layer: Layer }, this)
            || ((object.isObstacle || object.isTFBuilding) && object.definition.noCollisions)
            || ( // or…
                !this._collideWithOwner
                && object === this.owner
                // collisions with owner are off
            )
            || this.damagedEntities.has(object)
            || !object.hitbox.collidesWith(this.hitbox)
        ) return false;

        this.damagedEntities.add(object);

        if (isObstacle || isBuilding) {
            if (object.isObstacle && object.definition.isStair) {
                object.handleStairInteraction(this);
                return false;
            }

            if (isObstacle) {
                object.damage({
                    amount: TFConstants.dragonsFuryBaseDamage,
                    position: this.position,
                    source: this.owner,
                    tfAttributes: this.owner.statusFx.asDamageConds(),
                    weaponUsed: this.source
                });
            }

            this._detonate();
            return true;
        }

        if (areFriendlyPlayers(this.owner, object.isPlayer ? object : object.owner)) {
            return false;
        }

        let damage = TFConstants.dragonsFuryBaseDamage;

        if (isPlayer && !object.statusFx.hasItem(StatusFXIds.TFOnFire)) {
            damage *= TFConstants.dragonsFuryNonIgnitedPenalty;
        }

        if (this.source instanceof GunItem) {
            this.source._currentCooldown = TFConstants.dragonsFuryHitFire;
        }

        object.damage({
            amount: damage,
            source: this.owner,
            tfAttributes: this.owner.statusFx.asDamageConds(),
            weaponUsed: this.source
        });

        return false;
    }
}
