import type { Layer } from "@common/constants";
import { GameConstants, ObjectCategory } from "@common/constants";
import { Explosions, type ExplosionDefinition } from "@common/definitions/explosions";
import { PerkIds } from "@common/definitions/items/perks";
import { StatusFXIds, type TFDamageConds } from "@common/definitions/statusFX";
import { CircleHitbox } from "@common/utils/hitbox";
import { Angle, Geometry } from "@common/utils/math";
import { removeFrom } from "@common/utils/misc";
import type { ReifiableDef } from "@common/utils/objectDefinitions";
import { randomRotation } from "@common/utils/random";
import { areFriendlyPlayers, areFriendlyTeams, TFTeam, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../game";
import type { GunItem } from "../inventory/gunItem";
import type { MeleeItem } from "../inventory/meleeItem";
import type { ThrowableItem } from "../inventory/throwableItem";
import { Decal } from "./decal";
import type { GameObject } from "./gameObject";
import type { TFBuilding } from "./tfBuilding";
import type { Mutable } from "@common/utils/misc";
import type { TFDotRecord } from "./player";

export class Explosion {
    readonly definition: ExplosionDefinition;

    readonly weapon?: GunItem | MeleeItem | ThrowableItem | TFBuilding;
    readonly damageMod: number;
    readonly objectsToIgnore: Set<GameObject>;
    readonly tfAttributes?: TFDamageConds;
    readonly tfTeam?: TFTeamObj;

    constructor(
        readonly game: Game,
        definition: ReifiableDef<ExplosionDefinition>,
        readonly position: Vector,
        readonly source: GameObject,
        readonly layer: Layer,
        { weapon, damageMod, objectsToIgnore, tfTeam, tfAttributes }: {
            weapon?: GunItem | MeleeItem | ThrowableItem | TFBuilding
            damageMod?: number
            objectsToIgnore?: Set<GameObject>
            tfTeam?: TFTeamObj
            tfAttributes?: TFDamageConds
        }
    ) {
        this.definition = Explosions.reify(definition);

        this.weapon = weapon;
        this.damageMod = damageMod ?? 1;
        this.objectsToIgnore = objectsToIgnore ?? new Set<GameObject>();
        this.tfTeam = tfTeam;
        this.tfAttributes = tfAttributes;
    }

    explode(): void {
        const definition = this.definition;

        if (this.game.pluginManager.emit("explosion_will_occur", this) !== undefined) {
            removeFrom(this.game.explosions, this);
            return;
        }

        // List of all near objects
        const objects = this.game.grid.intersectsHitbox(new CircleHitbox(definition.radius.max * 2, this.position), this.layer);
        const damagedObjects = new Set<number>();

        const step = Math.acos(1 - ((GameConstants.explosionRayDistance / definition.radius.max) ** 2) / 2);

        for (let angle = -Math.PI; angle < Math.PI; angle += step) {
            // All objects that collided with this line
            const lineCollisions: Array<{
                readonly object: GameObject
                readonly pos: Vector
                readonly squareDistance: number
            }> = [];

            const lineEnd = Vec.add(this.position, Vec.fromPolar(angle, definition.radius.max));

            for (const object of objects) {
                if (
                    object.dead
                    || !object.hitbox
                    || ![
                        ObjectCategory.TFBuilding,
                        ObjectCategory.Building,
                        ObjectCategory.Obstacle,
                        ObjectCategory.Player,
                        ObjectCategory.Loot,
                        ObjectCategory.Projectile
                    ].some(type => object.type === type)
                ) continue;

                // check if the object hitbox collides with a line from the explosion center to the explosion max distance
                const intersection = object.hitbox.intersectsLine(this.position, lineEnd);
                if (intersection) {
                    lineCollisions.push({
                        pos: intersection.point,
                        object,
                        squareDistance: Geometry.distanceSquared(this.position, intersection.point)
                    });
                }
            }

            // sort by closest to the explosion center to prevent damaging objects through walls
            lineCollisions.sort((a, b) => a.squareDistance - b.squareDistance);

            const { min, max } = definition.radius;
            for (const collision of lineCollisions) {
                const object = collision.object;
                const { isPlayer, isObstacle, isBuilding, isLoot, isProjectile, isTFBuilding } = object;

                if (!damagedObjects.has(object.id)) {
                    damagedObjects.add(object.id);
                    const dist = Math.sqrt(collision.squareDistance);

                    if (isPlayer || isObstacle || isTFBuilding || isBuilding) {
                        object.damage({
                            amount: this.damageMod * definition.damage
                                * (isObstacle ? definition.obstacleMultiplier : 1)
                                * (isTFBuilding ? definition.tfBuildingMultiplier ?? 1 : 1)
                                * (isPlayer ? object.mapPerkOrDefault(PerkIds.LowProfile, ({ explosionMod }) => explosionMod, 1) : 1)
                                * ((dist > min) ? (max - dist) / (max - min) : 1),

                            source: this.source,
                            tfAttributes: this.tfAttributes,
                            weaponUsed: this
                        });

                        if (
                            isPlayer
                            && (
                                !(
                                    this.source.isPlayer
                                        ? areFriendlyPlayers(this.source, object)
                                        : areFriendlyTeams(this.tfTeam ?? TFTeam.FFA, object.tfTeam)
                                )
                                || this.source === object
                            )
                        ) {
                            const bleedDuration = definition.tfInflictBleed;
                            if (bleedDuration !== undefined) {
                                const record = object.tfBleedSources.get(this);
                                if (record === undefined) {
                                    object.statusFx.addItem(StatusFXIds.TFBleeding);
                                    object.tfBleedSources.set(this, { start: this.game.now, duration: bleedDuration, lastUpdate: 0 });
                                } else {
                                    (record as Mutable<TFDotRecord>).start = this.game.now;
                                }
                            }

                            const afterburnDuration = definition.tfInflictAfterburn;
                            if (afterburnDuration !== undefined) {
                                object.statusFx.addItem(StatusFXIds.TFOnFire);
                                object.tfAfterburn = {
                                    source: this,
                                    start: this.game.now,
                                    duration: afterburnDuration,
                                    lastUpdate: 0
                                };
                            }
                        }

                        // Destroy pallets
                        if (object.isObstacle && object.definition.pallet) {
                            object.dead = true;
                            object.setDirty();
                        }
                    }

                    if (isLoot || isProjectile) {
                        if (isProjectile) object.damage({ amount: definition.damage });

                        const multiplier = isProjectile ? 0.002 : 0.01;
                        object.push(
                            Angle.betweenPoints(object.position, this.position),
                            (max - dist) * multiplier
                        );
                    }
                }

                if (
                    (isObstacle || isBuilding || isTFBuilding)
                    && (!object.definition.noCollisions && !this.objectsToIgnore.has(object))
                ) {
                    /*
                        an Obstacle with collisions will "eat" an explosion, protecting
                        the objects further from the explosion than itself ("behind" it;
                        this is what the break statement achieves); however, this is not
                        the case for stairs. stairs have collisions, but do not protect
                        those within them. and so for stairs, the show must go on
                    */
                    break;
                }
            }
        }

        for (let i = 0, count = definition.shrapnelCount; i < count; i++) {
            this.game.addBullet(
                this,
                this.source,
                {
                    position: this.position,
                    rotation: randomRotation(),
                    tfTeam: this.source.isPlayer ? this.source.tfTeam : TFTeam.FFA,
                    tfAttributes: this.tfAttributes,
                    layer: this.layer
                }
            );
        }

        this.game.pluginManager.emit("explosion_did_occur", this);

        if (!definition.decal) return;

        const decal = new Decal(
            this.game,
            definition.decal,
            this.position,
            randomRotation(),
            this.layer
        );
        this.game.grid.addObject(decal);

        if (definition.decalFadeTime === undefined) return;

        this.game.addTimeout(() => this.game.grid.removeObject(decal), definition.decalFadeTime);
    }
}
