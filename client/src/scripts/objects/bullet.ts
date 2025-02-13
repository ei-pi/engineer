import { Layer, ObjectCategory, ZIndexes } from "@common/constants";
import { BaseBullet, type BulletOptions } from "@common/utils/baseBullet";
import { RectangleHitbox } from "@common/utils/hitbox";
import { adjacentOrEqualLayer, getEffectiveZIndex, isVisibleFromLayer } from "@common/utils/layer";
import { EaseFunctions, Geometry, Numeric, resolveStairInteraction } from "@common/utils/math";
import { random, randomFloat, randomRotation, randomSign } from "@common/utils/random";
import { TFTeam } from "@common/utils/tfTeam";
import { Vec } from "@common/utils/vector";
import { colord } from "colord";
import { BloomFilter } from "pixi-filters";
import { Color } from "pixi.js";
import { GameConsole } from "../console/gameConsole";
import { Game } from "../game";
import { CameraManager } from "../managers/cameraManager";
import { ParticleManager } from "../managers/particleManager";
import { SoundManager } from "../managers/soundManager";
import { PIXI_SCALE } from "../utils/constants";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import type { Building } from "./building";
import { type Obstacle } from "./obstacle";
import { type Player } from "./player";
import type { TFBuilding } from "./tfBuilding";

const white = 0xFFFFFF;

export class Bullet extends BaseBullet {
    private readonly _image: SuroiSprite;
    readonly maxLength: number;
    readonly tracerLength: number;

    private _trailReachedMaxLength = false;
    private _trailTicks = 0;

    private _lastParticleTrail = Date.now();
    private _playBulletWhiz: boolean;

    constructor(options: BulletOptions) {
        super(options);

        const tracerStats = this.definition.tracer;

        this._image = new SuroiSprite(`${tracerStats?.image ?? "base_trail"}${this.definition.tfTeamSensitive === "static" ? `_${this.tfTeam.imgSuffix}` : ""}`)
            .setRotation(this.rotation - Math.PI / 2)
            .setVPos(toPixiCoords(this.position));

        const {
            length = 1,
            width = 1,
            opacity = 1
        } = tracerStats ?? {};
        const {
            length: lengthMod = 1,
            width: widthMod = 1,
            opacity: opacityMod = 1
        } = options.modifiers?.tracer ?? {};
        this.tracerLength = length * lengthMod;
        this.maxLength = this._image.width * this.tracerLength;
        this._image.scale.y = width * widthMod * (this.thin ? 0.5 : 1);
        this._image.alpha = opacity * opacityMod / (this.reflectionCount + 1);

        if (GameConsole.getBuiltInCVar("cv_cooler_graphics")) {
            this._image.filters = [new BloomFilter({
                strength: 5
            })];
        }

        if (!tracerStats?.particle) this._image.anchor.set(1, 0.5);

        const color = new Color(
            this.definition.tfTeamSensitive === "dynamic"
                ? { h: this.tfTeam.hue, s: 100, l: 50 }
                : tracerStats?.color === -1
                    ? random(0, white)
                    : tracerStats?.color ?? white
        );

        if (Game.mode.bulletTrailAdjust) color.multiply(Game.mode.bulletTrailAdjust);
        if (this.saturate) {
            const hsl = colord(color.toRgbaString()).saturate(50);
            color.value = (hsl.brightness() < 0.6 ? hsl.lighten(0.1) : hsl.darken(0.2)).rgba;
        }

        this._image.tint = color;
        this.setLayer(this.layer);

        // don't play bullet whiz if bullet originated within whiz hitbox
        this._playBulletWhiz = !Game.activePlayer?.bulletWhizHitbox.isPointInside(this.initialPosition);

        CameraManager.addObject(this._image);
    }

    update(delta: number): void {
        const oldLayer = this.layer;
        if (!this.dead) {
            for (const collision of this.updateAndGetCollisions(delta, Game.objects)) {
                const object = collision.object;
                const { isPlayer, isObstacle, isTFBuilding } = object;

                if (isObstacle && object.definition.isStair) {
                    this.setLayer(resolveStairInteraction(
                        object.definition,
                        (object as Obstacle).orientation,
                        object.hitbox as RectangleHitbox,
                        object.layer,
                        this.position
                    ));
                    continue;
                }

                const { point, normal } = collision.intersection;

                if (isPlayer && collision.reflected) {
                    SoundManager.play(
                        `bullet_reflection_${random(1, 5)}`,
                        {
                            position: collision.intersection.point,
                            falloff: 0.2,
                            maxRange: 96,
                            layer: object.layer
                        });
                } else {
                    (object as Obstacle | Building | Player | TFBuilding).hitEffect(point, Math.atan2(normal.y, normal.x));
                }

                this.collidedIDs.add(object.id);

                this.position = point;

                if ((isObstacle || isTFBuilding) && object.definition.noCollisions) continue;

                this.dead = true;
                break;
            }
        }
        if (this._playBulletWhiz) {
            const intersection = Game.activePlayer?.bulletWhizHitbox.intersectsLine(this.initialPosition, this.position);
            if (intersection && Game.layer !== undefined && adjacentOrEqualLayer(this.layer, Game.layer)) {
                SoundManager.play(`bullet_whiz_${random(1, 3)}`, { position: intersection.point });
                this._playBulletWhiz = false;
            }
        }

        if (!this.dead && !this._trailReachedMaxLength) {
            this._trailTicks += delta;
        } else if (this.dead || this.definition.tracer?.particle) {
            this._trailTicks -= delta;
        }

        const traveledDistance = Geometry.distance(this.initialPosition, this.position);

        if (this.definition.tracer?.particle) {
            this._image.scale.set(1 + (traveledDistance / this.maxDistance));
            this._image.alpha = 2 * this.definition.speed * (this.modifiers?.speed ?? 1) * this._trailTicks / this.maxDistance;

            this._trailReachedMaxLength ||= this._image.alpha >= 1;
        } else {
            const length = Numeric.min(
                Numeric.min(
                    this.definition.speed * (this.modifiers?.speed ?? 1) * this._trailTicks,
                    traveledDistance
                ) * PIXI_SCALE,
                this.maxLength
            );
            this._image.width = length;

            this._trailReachedMaxLength ||= length >= this.maxLength;
        }

        this._image.setVPos(toPixiCoords(this.position));

        if (
            (
                this.layer === Layer.Floor1
                && Game.layer === Layer.Ground
            )
            || (
                this.initialLayer === Layer.Basement1
                && this.layer !== this.initialLayer
                && Game.layer === Layer.Ground
            )
        ) {
            let hasMask = false;
            for (const building of Game.objects.getCategory(ObjectCategory.Building)) {
                if (!building.maskHitbox?.isPointInside(this.position)) continue;

                if (building.mask) {
                    hasMask = true;
                    this._image.mask = building.mask;
                    break;
                }
            }
            if (!hasMask) this._image.mask = null;
        }

        if (
            this.definition.trail
            && GameConsole.getBuiltInCVar("cv_cooler_graphics")
            && Date.now() - this._lastParticleTrail >= this.definition.trail.interval
        ) {
            const trail = this.definition.trail;
            ParticleManager.spawnParticles(
                trail.amount ?? 1,
                () => ({
                    frames: trail.frame,
                    speed: Vec.fromPolar(
                        randomRotation(),
                        randomFloat(trail.spreadSpeed.min, trail.spreadSpeed.max)
                    ),
                    position: this.position,
                    lifetime: random(trail.lifetime.min, trail.lifetime.max),
                    zIndex: getEffectiveZIndex(ZIndexes.Bullets - 1, this.layer, Game.layer),
                    scale: randomFloat(trail.scale.min, trail.scale.max),
                    alpha: {
                        start: randomFloat(trail.alpha.min, trail.alpha.max),
                        end: 0
                    },
                    layer: this.layer,
                    tint: trail.tint === -1
                        ? new Color({ h: random(0, 6) * 60, s: 60, l: 70 }).toNumber()
                        : trail.tint
                })
            );

            this._lastParticleTrail = Date.now();
        }

        if (this.definition.followTrail) {
            const {
                offset = Vec.create(0, 0),
                jitter,
                velocity,
                lifetime,
                alpha,
                tint
            } = this.definition.followTrail;

            const spawnPos = jitter
                ? Vec.add(
                    this.position,
                    Vec.fromPolar(this.rotation, randomFloat(0, jitter) * randomSign())
                )
                : Vec.clone(this.position);

            const trajectory = this.rotation - Math.PI / 2;

            const rotatedOffset = Vec.rotate(offset, trajectory);
            const src = Game.objects.get(this.sourceID);

            ParticleManager.spawnParticle(
                {
                    frames: "follow_trail",
                    speed: velocity ? Vec.rotate(velocity, trajectory) : Vec.create(0, 0),
                    lifetime,
                    zIndex: getEffectiveZIndex(ZIndexes.Bullets - 1, this.layer, Game.layer),
                    alpha: {
                        start: alpha.start,
                        end: alpha.end,
                        ease: EaseFunctions[alpha.ease ?? "circIn"]
                    },
                    layer: this.layer,
                    position: Vec.add(
                        spawnPos,
                        rotatedOffset
                    ),
                    scale: 1,
                    tint: typeof tint === "object"
                        ? new Color({ h: (src?.isPlayer ? src.tfTeam : TFTeam.FFA).hue, s: tint.saturation, l: tint.lightness }).toNumber()
                        : tint
                }
            );
        }

        if (this._trailTicks <= 0 && this.dead) {
            this.destroy();
        } else if (this.layer === oldLayer) {
            this.updateVisibility();
        }
    }

    private setLayer(layer: number): void {
        this.layer = layer;
        this.updateVisibility();
        this._image.zIndex = getEffectiveZIndex(this.definition.tracer?.zIndex ?? ZIndexes.Bullets, this.layer, Game.layer);
    }

    private updateVisibility(): void {
        if (!Game.activePlayer) return;

        this._image.visible = isVisibleFromLayer(Game.activePlayer.layer, this);
    }

    destroy(): void {
        this._image.destroy();
        Game.bullets.delete(this);
    }
}
