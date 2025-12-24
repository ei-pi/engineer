import type { Layer } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { Throwables, type ThrowableDefinition } from "@common/definitions/items/throwables";
import { hammerUnits } from "@common/definitions/tf/tfConstants";
import { CircleHitbox, type Hitbox } from "@common/utils/hitbox";
import { equivLayer } from "@common/utils/layer";
import { Geometry } from "@common/utils/math";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { type Vector } from "@common/utils/vector";
import type { Game } from "../../../game";
import type { GameObject } from "../../../objects/gameObject";
import type { Player } from "../../../objects/player";
import { type ProjectileParams } from "../../../objects/projectile";
import { cowManglerChargeShotId, cowManglerId, cowManglerShotId } from "../tfUtils";
import { UniformVelocityProjectile } from "./uvProjectile";

const cowManglerItem = Guns.fromString(cowManglerId);
const cowManglerShot = Throwables.fromString(cowManglerShotId);
const cowManglerChargeShot = Throwables.fromString(cowManglerChargeShotId);

const damageHitboxBase = new CircleHitbox(3);

const shotMaxRangeSquared = 140 ** 2;
const chargeShotMaxRangeSquared = 200 ** 2;

const cowManglerShotVelocity = hammerUnits(1100);
const graceZoneSquared = hammerUnits(300) ** 2;

export class CowManglerShot extends UniformVelocityProjectile {
    readonly damageHitbox = damageHitboxBase.clone();

    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player,
        params: {
            maxRangeSquared: number
            definition: ThrowableDefinition
        } = {
            maxRangeSquared: shotMaxRangeSquared,
            definition: cowManglerShot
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
            cowManglerItem,
            cowManglerShotVelocity,
            params.maxRangeSquared,
            {
                tfAttributes: {
                    ...owner.statusFx.asDamageConds(),
                    tfCrit: false
                },
                ...projectileParamOverrides
            }
        );
        this._angularVelocity = 0;
        this.rotation = owner.rotation;
    }

    protected override updateHitboxPosition(dt: number): void {
        super.updateHitboxPosition(dt);
        this.damageHitbox.position = this.hitbox.position;
    }

    protected override getWorkingHitbox(): Hitbox {
        return this.damageHitbox;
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
        ) return false;

        const hitbox = object.hitbox;
        const collidingWithInnerHitbox = hitbox.collidesWith(this.hitbox);
        const collidingWithOuterHitbox = hitbox.collidesWith(this.damageHitbox);

        if (isObstacle || isBuilding || isTFBuilding) {
            if (collidingWithInnerHitbox) {
                if (object.isObstacle && object.definition.isStair) {
                    object.handleStairInteraction(this);
                    return false;
                }

                this._detonate();
                return true;
            }
        }

        if (collidingWithOuterHitbox && isPlayer) {
            // outer hitbox: explode on enemy players, and friends who are outside the grace zone
            if (
                !areFriendlyPlayers(this.owner, object)
                || Geometry.distanceSquared(this.position, this.startPosition) >= graceZoneSquared
            ) {
                this._detonate();
                return true;
            }
        }

        return false;
    }
}

export class CowManglerChargeShot extends CowManglerShot {
    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player
    ) {
        super(
            game,
            position,
            layer,
            item,
            owner,
            {
                definition: cowManglerChargeShot,
                maxRangeSquared: chargeShotMaxRangeSquared
            },
            {
                tfAttributes: {
                    ...owner.statusFx.asDamageConds(),
                    tfMiniCrit: true,
                    tfCrit: false
                }
            }
        );
    }
}
