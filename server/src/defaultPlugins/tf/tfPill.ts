import { GameConstants, type Layer } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { PerkData, PerkIds } from "@common/definitions/items/perks";
import { Throwables } from "@common/definitions/items/throwables";
import { hammerUnits } from "@common/definitions/tf/tfConstants";
import { HitboxType, RectangleHitbox } from "@common/utils/hitbox";
import { equivLayer } from "@common/utils/layer";
import { Angle, Geometry, Numeric } from "@common/utils/math";
import { randomFloat, randomSign } from "@common/utils/random";
import { FloorTypes } from "@common/utils/terrain";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../../game";
import type { Building } from "../../objects/building";
import type { Obstacle } from "../../objects/obstacle";
import type { Player } from "../../objects/player";
import { Projectile, type ProjectileParams } from "../../objects/projectile";
import type { TFBuilding } from "../../objects/tfBuilding";
import { directPillExplosionId, grenadeLauncherId, grenadeLauncherPill } from "./tfUtils";

const glItem = Guns.fromString(grenadeLauncherId);
const glPIll = Throwables.fromString(grenadeLauncherPill);

const glPillVelocity = hammerUnits(1216);
const glFuseTime = 2.3e3;

export class TFPill extends Projectile {
    // once a pill has bounced on world geometry (e.g. a crate or house),
    // it no longer impact-detonates and is effectively just a regular grenade
    // it therefore also uses the "weak" 60-damage explosion
    hasBounced = false;

    declare readonly owner: Player;

    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player
    ) {
        super(
            game,
            {
                position,
                layer,
                definition: glPIll,
                owner,
                source: item,
                height: 0.5,
                fuseTime: glFuseTime,
                tfAttributes: owner.statusFx.asDamageConds(),
                velocity: Vec.fromPolar(
                    owner.rotation + (
                        randomFloat(-1, 1) * Angle.degreesToRadians(
                            (owner.isMoving ? glItem.moveSpread : glItem.shotSpread) / 2
                        )
                    ),
                    glPillVelocity
                )
            }
        );

        this.rotation = this.owner.rotation;
        this._angularVelocity = randomSign() * 5;
    }

    protected _detonate(def = this.definition.detonation.explosion): void {
        if (this.detonated) return;

        this.detonated = true;
        const explosion = def;

        const particles
            = (this.halloweenSkin && this.definition.detonation.spookyParticles)
                ? this.definition.detonation.spookyParticles
                : this.definition.detonation.particles;

        const game = this.game;

        if (explosion !== undefined) {
            game.addExplosion(
                explosion,
                this.position,
                this.owner,
                this.layer,
                {
                    weapon: this.source,
                    damageMod: this.halloweenSkin ? PerkData[PerkIds.PlumpkinBomb].damageMod : 1,
                    objectsToIgnore: this._obstaclesBelow,
                    tfTeam: this.tfTeam,
                    tfAttributes: this.tfAttributes
                }
            );
        }

        if (particles !== undefined) {
            game.addSyncedParticles(particles, this.position, this.layer);
        }

        this.game.removeProjectile(this);
    }

    override update(): void {
        this._fuseTime -= this.game.dt;

        if (this._fuseTime < 0) {
            this._detonate();
            return;
        }

        const initialLastPosition = Vec.clone(this.position);
        const dt = this.game.dt / 1000;

        const objects = this.game.grid.intersectsHitbox(
            RectangleHitbox.fromLine(this._lastPosition, this.position),
            this.layer
        );

        const collisions: Array<{
            position: Vector
            normal: Vector
            object: Building | Obstacle | Player | TFBuilding
            distance: number
            isLine?: boolean
        }> = [];

        for (const object of objects) {
            if (
                !(object.isBuilding || object.isObstacle || object.isPlayer || object.isTFBuilding)
                || object.dead
                || !object.hitbox
                || object === this.owner
                || !equivLayer(object as { layer: Layer }, this)
                || ((object.isObstacle || object.isTFBuilding) && object.definition.noCollisions)
            ) continue;

            const hitbox = object.hitbox;
            const hitboxes = hitbox.type === HitboxType.Group ? hitbox.hitboxes : [hitbox];

            for (const hitbox of hitboxes) {
                const intersection = hitbox.getIntersection(this.hitbox);
                if (intersection) {
                    const position = Vec.sub(this.position,
                        Vec.scale(intersection.dir, intersection.pen)
                    );
                    collisions.push({
                        position,
                        normal: intersection.dir,
                        object,
                        distance: Geometry.distanceSquared(this._lastPosition, position)
                    });
                }
            }

            const lineIntersection = hitbox.intersectsLine(this._lastPosition, this.position);
            if (lineIntersection) {
                const position = Vec.add(
                    lineIntersection.point,
                    Vec.scale(lineIntersection.normal, this.hitbox.radius + 0.1)
                );
                collisions.push({
                    position,
                    normal: lineIntersection.normal,
                    object,
                    distance: Geometry.distanceSquared(this._lastPosition, position),
                    isLine: true
                });
            }
        }

        collisions.sort((a, b) => a.distance - b.distance);

        for (const collision of collisions) {
            const { object } = collision;
            if (object.hitbox === undefined) continue;

            const { isObstacle, isPlayer, isTFBuilding } = object;

            if (isObstacle) {
                if (isObstacle && object.definition.isStair) {
                    object.handleStairInteraction(this);
                    continue;
                }

                const height = object.height;

                if (this._height >= height) {
                    this._obstaclesBelow.add(object);
                    continue;
                }
                if (this._obstaclesBelow.has(object)) continue;
            }

            const playerOrTFBuilding = isPlayer || isTFBuilding;

            if (!playerOrTFBuilding && collision.isLine) {
                this.position = collision.position;
            }

            // not quite equivalent to !treatAsRoller
            if (
                this.inAir
                && !this.hasBounced
                && playerOrTFBuilding
            ) {
                if (!areFriendlyPlayers(this.owner, isPlayer ? object : object.owner)) {
                    this._detonate(directPillExplosionId);
                    return;
                }
            }

            if (isObstacle && object.definition.isWindow) {
                object.damage({ amount: Infinity });
                continue;
            }

            if (object.dead) continue;

            if (!playerOrTFBuilding) {
                this.hasBounced = true;
                this.hitbox.resolveCollision(object.hitbox);
                this._reflect(collision.normal);
            }
            break;
        }

        // only decrease projectile height if its not on top of an obstacle that has a height smaller than it
        let height = this._height;
        let sittingOnObstacle = false;
        // find obstacle with highest height
        for (const obstacle of this._obstaclesBelow) {
            if (!obstacle.hitbox.collidesWith(this.hitbox) || obstacle.dead) {
                this._obstaclesBelow.delete(obstacle);
                continue;
            }

            height = Numeric.max(height, obstacle.height);
            if (this._height <= obstacle.height) {
                sittingOnObstacle = true;
            }
        }

        const lastHeight = this._height;
        if (this._height === 0 || sittingOnObstacle) {
            this._height = height;
        } else {
            if (this._height > 0) {
                this._velocityZ -= GameConstants.projectiles.gravity * dt;
            }
            this._height += this._velocityZ * dt;
            this._height = Numeric.clamp(this._height, 0, GameConstants.projectiles.maxHeight);
        }

        const onFloor = this._height <= 0;
        const onWater = onFloor && FloorTypes[this.game.map.terrain.getFloor(this.position, this.layer)].overlay === true;

        const drag = this.definition.physics.drag ?? GameConstants.projectiles.drag;
        // apply more friction based on being on top of something (ground or obstacle) or on water
        let speedDrag: number = drag.air;
        if (onWater) speedDrag = drag.water;
        else if (onFloor || sittingOnObstacle) speedDrag = drag.ground;

        this.inAir = !onFloor && !sittingOnObstacle;
        this._velocity = Vec.scale(this._velocity, 1 / (1 + dt * speedDrag));

        this._lastPosition = Vec.clone(this.position);
        this.position = Vec.add(this.position, Vec.scale(this._velocity, dt));

        this.position.x = Numeric.clamp(this.position.x, 0, this.game.map.width);
        this.position.y = Numeric.clamp(this.position.y, 0, this.game.map.height);

        const lastRotation = this.rotation;
        this.rotation = Angle.normalize(this.rotation + this._angularVelocity * dt);

        this._angularVelocity *= (1 / (1 + dt * 1.2));

        if (
            !Vec.equals(this.position, initialLastPosition)
            || !Numeric.equals(this.rotation, lastRotation)
            || !Numeric.equals(this._height, lastHeight)
        ) {
            this.game.grid.updateObject(this);
            this.setPartialDirty();
        }
    }
}
