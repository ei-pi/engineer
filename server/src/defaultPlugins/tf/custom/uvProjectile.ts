import type { Layer } from "@common/constants";
import type { GunDefinition } from "@common/definitions/items/guns";
import type { ThrowableDefinition } from "@common/definitions/items/throwables";
import type { Hitbox } from "@common/utils/hitbox";
import { Angle, Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../../../game";
import type { GameObject } from "../../../objects/gameObject";
import type { Player } from "../../../objects/player";
import { Projectile, type ProjectileParams } from "../../../objects/projectile";

// base class for uniform-velocity projectiles
export abstract class UniformVelocityProjectile extends Projectile {
    readonly startPosition: Vector;

    readonly owner: Player;
    readonly maxRangeSquared: number;

    protected _collideWithOwner = false;
    protected _spawnTime: number;

    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player,
        definition: ThrowableDefinition,
        itemSrc: GunDefinition,
        speed: number,
        maxRangeSquared: number,
        projectileParamOverrides: Partial<ProjectileParams> = {}
    ) {
        super(
            game,
            {
                position,
                layer,
                definition,
                owner,
                source: item,
                height: 0,
                fuseTime: Infinity,
                tfAttributes: owner.statusFx.asDamageConds(),
                velocity: Vec.fromPolar(
                    owner.rotation + (
                        randomFloat(-1, 1) * Angle.degreesToRadians(
                            (owner.isMoving ? itemSrc.moveSpread : itemSrc.shotSpread) / 2
                        )
                    ),
                    speed
                ),
                ...projectileParamOverrides
            }
        );

        this.owner = owner;
        this.maxRangeSquared = maxRangeSquared;

        this._spawnTime = this.game.now;
        this.startPosition = Vec.clone(position);
    }

    override push(angle: number, speed: number): void {
        // cannot push these sorts of projectiles
    }

    protected abstract getWorkingHitbox(): Hitbox;

    override update(): void {
        // no super.update call; we provide our own physics
        if (this.dead) {
            return;
        }

        const dt = this.game.dt / 1000;
        this.updateHitboxPosition(dt);

        const selfRadius = this.hitbox.radius;
        if (
            Geometry.distanceSquared(this.hitbox.position, this.startPosition) > this.maxRangeSquared

            // out of bounds
            || this._position.x - selfRadius < 0
            || this._position.x + selfRadius > this.game.map.width
            || this._position.y - selfRadius < 0
            || this._position.y + selfRadius > this.game.map.height
        ) {
            this._detonate();
            return;
        }

        this.handleCollisions();

        this.postUpdate();
    }

    protected postUpdate(): void {
        this._collideWithOwner ||= this.game.now - this._spawnTime >= 250;

        if (!this.dead) {
            this.game.grid.updateObject(this);
        }
        this.setPartialDirty();
    }

    protected updateHitboxPosition(dt: number): void {
        this.hitbox.position = Vec.add(this.hitbox.position, Vec.scale(this._velocity, dt));
    }

    protected handleCollisions(): void {
        for (const object of this.game.grid.intersectsHitbox(this.getWorkingHitbox(), this.layer)) {
            if (this.handleCollisionAgainstObject(object)) break;
        }
    }

    /**
     * Return `true` to stop looping
     */
    protected abstract handleCollisionAgainstObject(object: GameObject): boolean;
}
