import { type Layer } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { Throwables } from "@common/definitions/items/throwables";
import { CircleHitbox } from "@common/utils/hitbox";
import { Angle, Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { areFriendlyPlayers, areFriendlyTeams } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../../game";
import type { GameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import { Projectile, type ProjectileParams } from "../../objects/projectile";
import { shortCircuitId, shortCircuitProjectile } from "./tfUtils";

const scItem = Guns.fromString(shortCircuitId);
const scNrgBall = Throwables.fromString(shortCircuitProjectile);

const damageHitboxBase = new CircleHitbox(9.18);

const scDamageTick = 500; // ms
const maxRangeSquared = 150 ** 2;

const scBallVelocity = 100;

export class TFScNrgBall extends Projectile {
    readonly damageHitbox = damageHitboxBase.clone();

    readonly damageMap = new Map<GameObject, number>();
    //                                       ^^^^^^
    //                                      timestamp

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
                definition: scNrgBall,
                owner,
                source: item,
                height: 0,
                fuseTime: Infinity,
                tfAttributes: { ...owner.statusFx.asDamageConds(), tfCrit: false },
                velocity: Vec.fromPolar(
                    owner.rotation + (
                        randomFloat(-1, 1) * Angle.degreesToRadians(
                            (owner.isMoving ? scItem.moveSpread : scItem.shotSpread) / 2
                        )
                    ),
                    scBallVelocity
                )
            }
        );

        this._spawnTime = this.game.now;
        this.startPosition = Vec.clone(position);
    }

    override push(angle: number, speed: number): void {
        // cannot push energy balls
    }

    override update(): void {
        if (this.dead) {
            this.damageMap.clear();
            return;
        }

        const dt = this.game.dt / 1000;
        this.damageHitbox.position = this.hitbox.position = Vec.add(this.hitbox.position, Vec.scale(this._velocity, dt));
        this.rotation = Angle.normalize(this.rotation + this._angularVelocity * this.game.dt);

        const selfRadius = this.hitbox.radius;
        if (
            Geometry.distanceSquared(this.hitbox.position, this.startPosition) > maxRangeSquared

            // out of bounds
            || this._position.x - selfRadius < 0
            || this._position.x + selfRadius > this.game.map.width
            || this._position.y - selfRadius < 0
            || this._position.x + selfRadius > this.game.map.height
        ) {
            this._detonate();
            return;
        }

        const impactDamage = this.definition.impactDamage;
        const shouldDealImpactDamage = impactDamage !== undefined;

        const damageTargets = new Set<GameObject>();

        for (const object of this.game.grid.intersectsHitbox(this.damageHitbox, this.layer)) {
            const { isObstacle, isPlayer, isBuilding, isProjectile, isTFBuilding } = object;

            // ignore this object if…
            if (
                object === this // …it's us
                || object.dead // …it's dead (duh)
                || (
                    isProjectile && (
                        "tfTeam" in object.owner
                            ? areFriendlyPlayers(this.owner, object.owner)
                            : areFriendlyTeams(this.tfTeam, object.tfTeam)
                    )
                ) // …it's a friendly building/projectile
                || (isTFBuilding && areFriendlyPlayers(this.owner, object.owner))
                || ( // or…
                    (
                        !(isObstacle || isBuilding || isTFBuilding || isProjectile) // if it's not an obstacle nor a building nor a throwable
                        || (!isProjectile && !object.collidable) // or if it's not collidable
                        || !object.hitbox // or if it doesn't have a hitbox
                    )
                    && (
                        !isPlayer // and it's not a player
                        || !shouldDealImpactDamage // or impact damage isn't active
                        || (!this._collideWithOwner && object === this.owner) // or collisions with owner are off
                    )
                )
            ) continue;

            // do a little cfa above to see why the conditional does filter out null-ish hitboxes (left as an exercise to the reader)
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            const hitbox = object.hitbox!;
            const collidingWithInnerHitbox = hitbox.collidesWith(this.hitbox);
            const collidingWithOuterHitbox = hitbox.collidesWith(this.damageHitbox);

            if (isObstacle || isBuilding || isTFBuilding) {
                if (collidingWithInnerHitbox) {
                    if (object.isObstacle && object.definition.isStair) {
                        object.handleStairInteraction(this);
                        continue;
                    }

                    this._detonate();
                }
            }

            if (!collidingWithOuterHitbox) continue;

            if (isProjectile) {
                const destroy = (target: Projectile): void => {
                    this.game.removeProjectile(target);
                };

                if (object instanceof TFScNrgBall) {
                    this._detonate();
                    object._detonate();
                } else {
                    destroy(object);
                }
            }

            if (shouldDealImpactDamage) {
                damageTargets.add(object);
            }
        }

        // holy damn this is slow, does anyone have a better idea?
        for (const bullet of this.game.bullets) {
            if (                            // don't delete…
                areFriendlyTeams(this.tfTeam, bullet.tfTeam) // …friendly projectiles
                || this.owner === bullet.shooter             // …our own (this check is for FFA)
                || bullet.definition.noDeviate               // …projectiles set as 'noDeviate' (e.g. pomson)
                || Geometry.distanceSquared(                 // …stuff that doesn't actually intersect us
                    bullet.position, this.damageHitbox.position
                ) > this.damageHitbox.radius ** 2
            ) continue;

            this.game.removeBullet(bullet);
        }

        this._collideWithOwner ||= this.game.now - this._spawnTime >= 250;

        if (shouldDealImpactDamage) {
            for (const object of damageTargets) {
                const lastDamageTime = this.damageMap.get(object);

                if (lastDamageTime === undefined || this.game.now - lastDamageTime >= scDamageTick) {
                    object.damage({
                        amount: impactDamage * ((object.isObstacle ? this.definition.obstacleMultiplier : undefined) ?? 1),
                        source: this.owner,
                        weaponUsed: this.source,
                        tfAttributes: {
                            ...this.owner.statusFx.asDamageConds(),
                            tfCrit: false // the short-circuit cannot crit
                        }
                    });

                    this.damageMap.set(object, this.game.now);
                }
            }

            for (const [obj] of this.damageMap) {
                if (obj.dead) {
                    this.damageMap.delete(obj);
                }
            }
        }

        if (!this.dead) {
            this.game.grid.updateObject(this);
        }
        this.setPartialDirty();
    }
}
