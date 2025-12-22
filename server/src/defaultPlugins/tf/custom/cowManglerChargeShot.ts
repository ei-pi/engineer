import type { Layer } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { Throwables } from "@common/definitions/items/throwables";
import { hammerUnits } from "@common/definitions/tf/tfConstants";
import { CircleHitbox } from "@common/utils/hitbox";
import { equivLayer } from "@common/utils/layer";
import { Angle, Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../../../game";
import type { Player } from "../../../objects/player";
import { Projectile, type ProjectileParams } from "../../../objects/projectile";
import { cowManglerChargeShotId, cowManglerId } from "../tfUtils";

const cowManglerItem = Guns.fromString(cowManglerId);
const cowManglerChargeShot = Throwables.fromString(cowManglerChargeShotId);

const damageHitboxBase = new CircleHitbox(3);

const maxRangeSquared = 200 ** 2;
const cowManglerShotVelocity = hammerUnits(1100);
const graceZoneSquared = hammerUnits(300) ** 2;

export class CowManglerChargeShot extends Projectile {
    readonly damageHitbox = damageHitboxBase.clone();

    readonly startPosition: Vector;

    protected _collideWithOwner = false;
    protected _spawnTime: number;

    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        readonly owner: Player
    ) {
        super(
            game,
            {
                position,
                layer,
                definition: cowManglerChargeShot,
                owner,
                source: item,
                height: 0,
                fuseTime: Infinity,
                tfAttributes: { ...owner.statusFx.asDamageConds(), tfCrit: false },
                velocity: Vec.fromPolar(
                    owner.rotation + (
                        randomFloat(-1, 1) * Angle.degreesToRadians(
                            (owner.isMoving ? cowManglerItem.moveSpread : cowManglerItem.shotSpread) / 2
                        )
                    ),
                    cowManglerShotVelocity
                )
            }
        );
        this._angularVelocity = 0;
        this.rotation = owner.rotation;

        this._spawnTime = this.game.now;
        this.startPosition = Vec.clone(position);
    }

    override push(angle: number, speed: number): void {
        // cannot push cow mangler shots
    }

    override update(): void {
        if (this.dead) {
            return;
        }

        const dt = this.game.dt / 1000;
        this.damageHitbox.position = this.hitbox.position = Vec.add(this.hitbox.position, Vec.scale(this._velocity, dt));

        const selfRadius = this.hitbox.radius;
        if (
            Geometry.distanceSquared(this.hitbox.position, this.startPosition) > maxRangeSquared

            // out of bounds
            || this._position.x - selfRadius < 0
            || this._position.x + selfRadius > this.game.map.width
            || this._position.y - selfRadius < 0
            || this._position.y + selfRadius > this.game.map.height
        ) {
            this._detonate();
            return;
        }

        for (const object of this.game.grid.intersectsHitbox(this.damageHitbox, this.layer)) {
            const { isObstacle, isPlayer, isBuilding, isTFBuilding } = object;

            // ignore this object if…
            if (
                !(isBuilding || isObstacle || isPlayer || isTFBuilding)
                || object.dead // …it's dead (duh)
                || object.hitbox === undefined
                || !equivLayer(object as { layer: Layer }, this)
                || ((object.isObstacle || object.isTFBuilding) && object.definition.noCollisions)
                || (isTFBuilding && areFriendlyPlayers(this.owner, object.owner))
                || ( // or…
                    !this._collideWithOwner
                    && object === this.owner
                    // collisions with owner are off
                )
            ) continue;

            const hitbox = object.hitbox;
            const collidingWithInnerHitbox = hitbox.collidesWith(this.hitbox);
            const collidingWithOuterHitbox = hitbox.collidesWith(this.damageHitbox);

            if (isObstacle || isBuilding || isTFBuilding) {
                if (collidingWithInnerHitbox) {
                    if (object.isObstacle && object.definition.isStair) {
                        object.handleStairInteraction(this);
                        continue;
                    }

                    this._detonate();
                    break;
                }
            }

            if (collidingWithOuterHitbox && isPlayer) {
                // outer hitbox: explode on enemy players, and friends who are outside the grace zone
                if (
                    !areFriendlyPlayers(this.owner, object)
                    || Geometry.distanceSquared(this.position, this.startPosition) >= graceZoneSquared
                ) {
                    this._detonate();
                    break;
                }
            }
        }

        this._collideWithOwner ||= this.game.now - this._spawnTime >= 250;

        if (!this.dead) {
            this.game.grid.updateObject(this);
        }
        this.setPartialDirty();
    }
}
