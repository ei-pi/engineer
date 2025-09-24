import { Layer, ZIndexes } from "@common/constants";
import { BaseBullet, type BulletOptions } from "@common/utils/baseBullet";
import { resolveStairInteraction } from "@common/utils/gameHelpers";
import type { RectangleHitbox } from "@common/utils/hitbox";
import { adjacentOrEqualLayer, isVisibleFromLayer } from "@common/utils/layer";
import { EaseFunctions, Geometry, Numeric } from "@common/utils/math";
import { isArray, type Timeout } from "@common/utils/misc";
import { pickRandomInArray, random, randomFloat, randomPointInsideCircle, randomRotation, randomSign } from "@common/utils/random";
import { areFriendlyTeams } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { colord } from "colord";
import { BloomFilter } from "pixi-filters";
import { Color, FillGradient, Graphics, GraphicsPath, type Container } from "pixi.js";
import { GameConsole } from "../console/gameConsole";
import { Game } from "../game";
import { CameraManager } from "../managers/cameraManager";
import { ParticleManager, type ParticleEmitter } from "../managers/particleManager";
import { SoundManager } from "../managers/soundManager";
import { PIXI_SCALE } from "../utils/constants";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import type { Building } from "./building";
import type { GameObject } from "./gameObject";
import type { Obstacle } from "./obstacle";
import type { Player } from "./player";
import { TFSentry, type TFBuilding } from "./tfBuilding";

export class Bullet extends BaseBullet {
    private readonly _image: SuroiSprite;
    private _ownsImage = true;

    private _trailGphx?: Graphics;
    private get trailGphx(): Graphics {
        if (this._trailGphx === undefined) {
            this._trailGphx = new Graphics({ scale: PIXI_SCALE });
            this._trailGphx.zIndex = this._image.zIndex - 1;
            this._trailGphx.alpha = this._image.alpha;
            this.layerContainer?.addChild(this._trailGphx);
        }

        return this._trailGphx;
    }

    private static readonly trailGradientPool = {
        _freeList: Array.from({ length: 10 }, () => new FillGradient({})),
        _takenList: [] as FillGradient[],
        take(): FillGradient {
            let fgrd = this._freeList.pop();
            if (fgrd === undefined) {
                fgrd = new FillGradient({});
            } else {
                fgrd.colorStops.length = 0;
                fgrd.start.x = 0;
                fgrd.start.y = 0;
                fgrd.end.x = 0;
                fgrd.end.y = 1;
                fgrd.scale = 1;
                fgrd.rotation = 0;
                fgrd.transform?.identity();
            }

            return fgrd;
        },
        return(obj: FillGradient) {
            this._freeList.push(obj);
            obj.texture.destroy(false);
            // @ts-expect-error forcefully erase the texture so that the gradient regenerates it
            obj.texture = undefined;
        }
    };

    readonly maxLength: number;
    readonly tracerLength: number;

    private _trailReachedMaxLength = false;
    private _trailTicks = 0;

    private _lastParticleTrail = Date.now();
    private _playBulletWhiz: boolean;

    private _tfCritEmitter?: ParticleEmitter;
    private get tfCritEmitter(): ParticleEmitter {
        const width = this.definition.tracer?.width ?? 0.5;
        const customImage = this.definition.tracer?.image !== undefined;

        const [scaleStartMin, scaleStartMax] = customImage ? [1.4, 1.9] : [0.7, 1.3];
        const [scaleEndMin, scaleEndMax] = customImage ? [1.1, 1.6] : [0.5, 1.1];
        const [spawnMin, spawnMax] = customImage ? [15, 70] : [20, 100];

        return this._tfCritEmitter ??= ParticleManager.addEmitter({
            delay: {
                min: spawnMin,
                max: spawnMax
            },
            active: false,
            spawnOptions: () => {
                const rotation = randomRotation();

                return {
                    frames: `crit_${random(0, 1)}`,
                    position: Vec.add(
                        this.position,
                        Vec.rotate(
                            Vec.create(
                                randomFloat(-width, width),
                                randomFloat(0, this.tracerLength)
                            ),
                            this.rotation - Math.PI / 2
                        )
                    ),
                    lifetime: random(100, 500),
                    zIndex: ZIndexes.Bullets,
                    layer: this.layer,
                    tint: new Color({ h: this.tfTeam.hue, s: 100, l: random(40, 60) }).toNumber(),
                    rotation: {
                        start: rotation,
                        end: rotation + randomFloat(-0.3, 0.3)
                    },
                    alpha: {
                        start: randomFloat(0.5, 1),
                        end: randomFloat(0, 0.5)
                    },
                    scale: {
                        start: randomFloat(scaleStartMin, scaleStartMax),
                        end: randomFloat(scaleEndMin, scaleEndMax)
                    },
                    speed: randomPointInsideCircle(Vec.create(0, 0), 0.5)
                };
            }
        });
    }

    private _frameAnim?: Timeout;

    private readonly _trailPoints: Vector[] = [];

    constructor(options: BulletOptions & { readonly id: number }) {
        super(options);

        this._id = options.id;

        const tracerStats = this.definition.tracer;

        let name: string;

        const suffix = this.definition.tfTeamSensitive === "static" ? `_${this.tfTeam.imgSuffix}` : "";

        if (tracerStats?.image === undefined) {
            name = "base_trail";
        } else if (typeof tracerStats.image === "string") {
            name = tracerStats.image;
        } else if (isArray(tracerStats.image)) {
            name = pickRandomInArray(tracerStats.image);
        } else {
            const frames = tracerStats.image.frames;
            const length = frames.length;
            const interval = tracerStats.image.animTime / length;

            let idx = 0;
            name = frames[idx];

            const This = this;
            This._frameAnim = Game.addTimeout(function cb(): void {
                idx = (idx + 1) % length;
                This._image.setFrame(frames[idx] + suffix);

                This._frameAnim = Game.addTimeout(cb, interval);
            }, interval);
        }

        this._image = new SuroiSprite(name + suffix)
            .setRotation(this.rotation - Math.PI / 2)
            .setZIndex(this.definition.tracer?.zIndex ?? ZIndexes.Bullets)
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

        const tfTeamSensitive = this.definition.tfTeamSensitive;
        const color = new Color(
            typeof tfTeamSensitive === "object"
                ? {
                    h: this.tfTeam.hue,
                    s: tfTeamSensitive?.color?.saturation ?? 100,
                    l: tfTeamSensitive?.color?.lightness ?? 50
                }
                : this.definition.tracer?.color === -1
                    ? random(0, 16777215)
                    : this.definition.tracer?.color ?? 16777215
        );

        if (Game.mode.bulletTrailAdjust !== undefined) color.multiply(Game.mode.bulletTrailAdjust);
        if (this.saturate) {
            const hsl = colord(color.toRgbaString()).saturate(50);
            color.value = (hsl.brightness() < 0.6 ? hsl.lighten(0.1) : hsl.darken(0.2)).rgba;
        }

        this._image.tint = color;

        if (this.tfAttributes?.tfCrit) {
            this.tfCritEmitter.active = true;
        }

        // don't play bullet whiz if bullet originated within whiz hitbox
        this._playBulletWhiz = !Game.activePlayer?.bulletWhizHitbox.isPointInside(this.initialPosition);

        this.updateLayer();
    }

    update(delta: number): void {
        let objects: GameObject[] | undefined;

        if (!this.dead) {
            for (
                const collision of
                this.updateAndGetCollisions(
                    delta,
                    objects ??= Game.grid.intersectsLine(this._oldPosition, this.position)
                )
            ) {
                const object = collision.object;
                const { isPlayer, isObstacle, isTFBuilding } = object;

                if (isObstacle && object.definition.isStair) {
                    const newLayer = resolveStairInteraction(
                        object.definition,
                        (object as Obstacle).orientation,
                        object.hitbox as RectangleHitbox,
                        object.layer,
                        this.position
                    );
                    this.layer = newLayer;
                    this.updateLayer();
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
                    (object as Obstacle | Building | Player | TFBuilding).hitEffect(
                        point,
                        Math.atan2(normal.y, normal.x),
                        undefined,
                        this.tfAttributes?.tfCrit ? "crit" : this.tfAttributes?.tfMiniCrit ? "mini" : undefined
                    );
                }

                this.collidedIDs.add(object.id);

                this.position = point;

                if ((isObstacle || isTFBuilding) && object.definition.noCollisions) continue;

                if (isTFBuilding && object instanceof TFSentry) {
                    let possibleOwner: GameObject | undefined;

                    if (
                        this.definition.idString === "rescue_ranger_bullet"
                        && (
                            areFriendlyTeams(object.tfTeam, this.tfTeam)
                            || (
                                (possibleOwner = Game.grid.pool.get(object.ownerId)),
                                possibleOwner?.isPlayer && possibleOwner.id === this.sourceID
                            )
                        )
                    ) {
                        this._ownsImage = false;
                        this.destroyRRTrail();
                        object.addRescueRangerBolt(
                            object.determineClosestPointOnRRHitbox(point, this.direction),
                            this._image
                        );
                        Game.bullets.delete(this);
                        this.dead = true;
                        return;
                    }
                }

                this.dead = true;
                break;
            }
        }

        this.updateRRTrail();

        if (this._playBulletWhiz) {
            const intersection = Game.activePlayer?.bulletWhizHitbox.intersectsLine(this.initialPosition, this.position);
            if (intersection && adjacentOrEqualLayer(this.layer, Game.layer)) {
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
                this.layer === Layer.Upstairs
                && Game.layer === Layer.Ground
            )
            || (
                this.initialLayer === Layer.Basement
                && this.layer !== this.initialLayer
                && Game.layer === Layer.Ground
            )
        ) {
            let noMask = true;
            for (
                const building of (
                    objects ??= Game.grid.intersectsLine(this._oldPosition, this.position)
                )
            ) {
                if (
                    !building.isBuilding
                    || !building.maskHitbox?.isPointInside(this.position)
                ) continue;

                if (building.mask) {
                    noMask = false;
                    this._image.mask = building.mask;
                    break;
                }
            }

            if (noMask) this._image.mask = null;
        }

        if (
            this.definition.cgTrail !== undefined
            && GameConsole.getBuiltInCVar("cv_cooler_graphics")
            && Date.now() - this._lastParticleTrail >= this.definition.cgTrail.interval
        ) {
            const trail = this.definition.cgTrail;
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
                    zIndex: ZIndexes.Bullets - 1,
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

        const followTrail = this.definition.followTrail;
        if (
            followTrail !== undefined
            && !this.dead
            && isVisibleFromLayer(Game.layer ?? Layer.Ground, this)
            && Math.random() < (followTrail.chance ?? 1)
        ) {
            const {
                frame = "follow_trail",
                offset = Vec.create(0, 0),
                jitter,
                velocity,
                lifetime,
                count = 1,
                alpha,
                scale,
                angle,
                tint
            } = followTrail;

            const trajectory = this.rotation - Math.PI / 2;

            const rotatedOffset = Vec.rotate(offset, trajectory);
            const frames = isArray(frame) ? frame : [frame];

            for (let i = 0; i < count; ++i) {
                const spawnPos = jitter
                    ? Vec.add(
                        this.position,
                        Vec.fromPolar(this.rotation, randomFloat(0, jitter) * randomSign())
                    )
                    : Vec.clone(this.position);

                ParticleManager.spawnParticle({
                    frames: pickRandomInArray(frames),
                    speed: velocity ? Vec.rotate(velocity, trajectory) : Vec.create(0, 0),
                    lifetime,
                    zIndex: ZIndexes.Bullets - 1,
                    alpha: {
                        start: alpha.start,
                        end: alpha.end,
                        ease: EaseFunctions[alpha.easing ?? "circIn"]
                    },
                    layer: this.layer,
                    position: Vec.add(
                        spawnPos,
                        rotatedOffset
                    ),
                    rotation: {
                        start: trajectory + (angle?.start ?? 0),
                        end: trajectory + (angle?.end ?? 0),
                        ease: EaseFunctions[angle?.easing ?? "cubicInOut"]
                    },
                    scale: scale === undefined
                        ? 1
                        : {
                            start: scale.start,
                            end: scale.end,
                            ease: EaseFunctions[scale.easing ?? "circIn"]
                        },
                    tint: typeof tint === "object"
                        ? new Color({ h: this.tfTeam.hue, s: tint.saturation, l: tint.lightness }).toNumber()
                        : tint
                });
            };
        }

        if (this._trailTicks <= 0 && this.dead) {
            this.destroy();
        }
    }

    layerContainer?: Container;

    private updateRRTrail(): void {
        const data = this.definition.rescueRangerTrail;

        if (data === undefined) return;

        const len = this._trailPoints.length;
        if (len > 0) {
            const last = this._trailPoints[len - 1];
            const deviation = Vec.fromPolar(
                this.rotation,
                randomFloat(
                    data.pathJitter?.min ?? 0.1,
                    data.pathJitter?.min ?? 0.3
                ) * randomSign()
            );

            last.x += deviation.x;
            last.y += deviation.y;
        }
        this._trailPoints.push(this.position);

        const gphx = this.trailGphx;

        gphx.clear()
            .beginPath();

        const path = new GraphicsPath();

        const fst = this._trailPoints[0];
        path.moveTo(fst.x, fst.y);
        for (let i = 1; i < len; ++i) {
            const pt = this._trailPoints[i];
            path.lineTo(pt.x, pt.y);
        }

        const { primary, secondary } = data;

        const inner = this.makeLinearRRGradient({
            h: primary.hue ?? this.tfTeam.hue,
            s: primary.saturation ?? 100,
            l: primary.lightness ?? 50,
            a: primary.alpha ?? 1
        });
        const outer = this.makeLinearRRGradient({
            h: secondary.hue ?? this.tfTeam.secondaryHue,
            s: secondary.saturation ?? 100,
            l: secondary.lightness ?? 50,
            a: secondary.alpha ?? 1
        });

        gphx.path(path)
            .stroke({ fill: inner, width: primary.width })
            .beginPath()
            .path(path)
            .stroke({ fill: outer, width: secondary.width });

        Bullet.trailGradientPool.return(inner);
        Bullet.trailGradientPool.return(outer);
    }

    private makeLinearRRGradient(color: {
        readonly h: number
        readonly s: number
        readonly l: number
        readonly a?: number
    }): FillGradient {
        // i think i might be bad at the video game or smth because this
        // gradient api is being very annoying and this feels hacky

        // orient the gradient in the direction of greatest variation
        // mostly to deal with shooting in the 4 cardinal directions
        // (aka a gradient in y looks sketchy if you shoot horizontally)

        const start = { x: 0, y: 0 };
        const end = { x: 0, y: 1 };
        const useX = Math.abs(this.direction.x) > Math.abs(this.direction.y);
        if (useX) {
            end.x = 1;
            end.y = 0;
        }

        const gradient = Bullet.trailGradientPool.take();
        gradient.start.x = start.x;
        gradient.start.y = start.y;
        gradient.end.x = end.x;
        gradient.end.y = end.y;
        gradient.addColorStop(0, { ...color, a: 0.5 * (color.a ?? 1) });
        gradient.addColorStop(1, { ...color, a: 0 });

        const fst = this._trailPoints[0];
        // gradients re-orient themselves to always be facing "up"/"right"
        // …why? anyways, combat this by flipping the stops
        if (
            useX
                ? this.position.x > fst.x
                : this.position.y > fst.y
        ) {
            for (const s of gradient.colorStops) {
                s.offset = 1 - s.offset;
            }
        }

        gradient.buildLinearGradient();
        return gradient;
    }

    private destroyRRTrail(): void {
        this._trailPoints.length = 0;

        const trailGphx = this._trailGphx;
        if (trailGphx === undefined) return;
        Game.addTween({
            target: trailGphx,
            duration: 500,
            to: { alpha: 0 },
            onComplete: () => {
                trailGphx.destroy();
            }
        });
    }

    updateLayer(): void {
        const old = this.layerContainer;
        old?.removeChild(this._image);

        this.layerContainer = CameraManager.getContainer(this.layer);
        this.layerContainer.addChild(this._image);

        if (this._trailGphx !== undefined) {
            old?.removeChild(this._trailGphx);
            this.layerContainer.addChild(this._trailGphx);
        }
    }

    destroy(): void {
        if (this._ownsImage) {
            this._image.destroy();
        }

        this._tfCritEmitter?.destroy();
        this._tfCritEmitter = undefined;
        this._frameAnim?.kill();
        this._frameAnim = undefined;
        this.destroyRRTrail();
        Game.bullets.delete(this);
    }
}
