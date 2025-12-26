import { GameConstants, ObjectCategory, ZIndexes } from "@common/constants";
import type { ThrowableDefinition } from "@common/definitions/items/throwables";
import { CircleHitbox } from "@common/utils/hitbox";
import { Numeric } from "@common/utils/math";
import type { ObjectsNetData } from "@common/utils/objectsSerializations";
import { random, randomBoolean, randomFloat, randomPointInsideCircle, randomRotation } from "@common/utils/random";
import { FloorTypes } from "@common/utils/terrain";
import { teamForIdx, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { Color } from "pixi.js";
import { GameConsole } from "../console/gameConsole";
import { Game } from "../game";
import { MapManager } from "../managers/mapManager";
import { ParticleManager, type ParticleEmitter } from "../managers/particleManager";
import { SoundManager, type GameSound } from "../managers/soundManager";
import { DIFF_LAYER_HITBOX_OPACITY, HITBOX_COLORS, TEAMMATE_COLORS } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import { BaseGameObject } from "./gameObject";
import type { Timeout } from "@common/utils/misc";
import { updateFollowTrail } from "../utils/misc";

export class Projectile extends BaseGameObject.derive(ObjectCategory.Projectile) {
    definition!: ThrowableDefinition;

    declare hitbox: CircleHitbox;

    readonly image = new SuroiSprite();
    hitSound?: GameSound;

    height!: number;
    halloweenSkin!: boolean;

    activated!: boolean;
    throwerTeamID?: number;
    tintIndex?: number;

    onFloor?: boolean;
    onWater = false;

    tfTeam!: TFTeamObj;

    initialPosition!: Vector;

    tfCritBoosted = false;
    private _tfCritParticlesEmitter?: ParticleEmitter | undefined;
    get tfCritParticlesEmitter(): ParticleEmitter {
        return this._tfCritParticlesEmitter ??= ParticleManager.addEmitter({
            delay: {
                min: 200,
                max: 400
            },
            active: false,
            spawnOptions: () => {
                const rotation = randomRotation();

                return {
                    frames: `crit_${random(0, 1)}`,
                    position: Vec.add(
                        this.position,
                        randomPointInsideCircle(Vec.create(0, 0), this.definition.hitboxRadius)
                    ),
                    lifetime: random(800, 1200),
                    zIndex: ZIndexes.Players,
                    layer: this.layer,
                    tint: new Color({ h: this.tfTeam.hue, s: 100, l: random(40, 60) }).toNumber(),
                    rotation: {
                        start: rotation,
                        end: rotation + randomFloat(-0.3, 0.3)
                    },
                    alpha: {
                        start: randomFloat(0.7, 1),
                        end: randomFloat(0, 0.3)
                    },
                    scale: {
                        start: randomFloat(1.05, 1.95),
                        end: randomFloat(0.75, 2.25)
                    },
                    speed: randomPointInsideCircle(Vec.create(0, 0), 0.3)
                };
            }
        });
    }

    private _frameAnim?: Timeout;

    constructor(id: number, data: ObjectsNetData[ObjectCategory.Projectile]) {
        super(id);

        this.hitbox = new CircleHitbox(0);
        this.container.addChild(this.image);

        this.updateFromData(data, true);
    }

    override updateFromData(data: ObjectsNetData[ObjectCategory.Projectile], isNew = false): void {
        if (data.full) {
            const full = data.full;

            const def = this.definition = full.definition;

            this.damageable = def.c4 ?? false;

            this.halloweenSkin = full.halloweenSkin;
            this.tfTeam = teamForIdx(data.full.tfTeamIdx);
            if (this.activated !== full.activated && this.definition.c4) {
                this.playSound("c4_beep");
            }
            this.activated = full.activated;

            this.throwerTeamID = full.c4?.throwerTeamID;
            this.tintIndex = full.c4?.tintIndex;

            this.hitbox.radius = def.hitboxRadius;

            if (this.tfCritBoosted = full.tfCritBoosted) {
                this.tfCritParticlesEmitter.active = true;
            } else if (this._tfCritParticlesEmitter !== undefined) {
                this._tfCritParticlesEmitter.active = false;
            }

            if (
                Game.teamMode
                && this.throwerTeamID !== undefined
                && this.tintIndex !== undefined
                && Game.teamID === this.throwerTeamID
            ) {
                this.image.setTint(TEAMMATE_COLORS[this.tintIndex]);
            }

            const halloween = this.halloweenSkin && !def.noSkin ? "_halloween" : "";
            const tfTeamSensitive = def.tfTeamSensitive;
            const tfTeam = tfTeamSensitive === "static" ? `_${this.tfTeam.imgSuffix}` : "";

            const suffix = halloween + tfTeam;

            let sprite: string;

            if (typeof def.animation.liveImage === "string") {
                sprite = def.animation.liveImage;
            } else {
                const frames = def.animation.liveImage.frames;
                const length = frames.length;
                const interval = def.animation.liveImage.animTime / length;

                let idx = 0;
                sprite = frames[idx];

                const This = this;
                This._frameAnim = Game.addTimeout(function cb(): void {
                    idx = (idx + 1) % length;
                    This.image.setFrame(frames[idx] + suffix);

                    This._frameAnim = Game.addTimeout(cb, interval);
                }, interval);
            }

            if (this.activated && def.animation.activatedImage) {
                sprite = def.animation.activatedImage;
            }

            sprite += suffix;

            this.image
                .setAnchor(this.definition.image.anchor ?? Vec.create(0.5, 0.5))
                .setFrame(sprite)
                .setScale(def.image.scale ?? 1);

            if (typeof tfTeamSensitive === "object") {
                const tint = new Color({ h: this.tfTeam.hue, s: tfTeamSensitive.saturation ?? 100, l: tfTeamSensitive.lightness ?? 100 });
                this.image.tint = tint;
            }
        }

        this.position = data.position;

        if (isNew) {
            this.initialPosition = Vec.clone(this.position);
        }
        this.rotation = data.rotation;
        this.height = data.height;

        this.hitbox.position = this.position;

        this.container.scale = Numeric.remap(this.height, 0, GameConstants.projectiles.maxHeight, 1, 5);

        if (!GameConsole.getBuiltInCVar("cv_movement_smoothing") || isNew) {
            this.container.position = toPixiCoords(data.position);
            this.container.rotation = this.rotation;
        }

        if (this.layer !== data.layer) {
            this.layer = data.layer;
            this.updateLayer();
        }

        const onFloorOld = this.onFloor;
        const onWaterOld = this.onWater;
        this.onFloor = this.height <= 0;
        this.onWater = this.onFloor && !!FloorTypes[MapManager.terrain.getFloor(this.position, this.layer)].overlay;

        const notFloating = !this.definition.physics.floating;
        this.container.alpha = this.onWater && notFloating ? 0.5 : 1;

        if (this.onWater && this.onWater !== onWaterOld && notFloating) {
            ParticleManager.spawnParticles(2, () => ({
                frames: "ripple_particle",
                zIndex: ZIndexes.Ground,
                position: randomPointInsideCircle(this.position, 1),
                lifetime: 1000,
                speed: Vec.create(0, 0),
                scale: {
                    start: randomFloat(0.45, 0.55),
                    end: randomFloat(2.95, 3.05)
                },
                alpha: {
                    start: randomFloat(0.55, 0.65),
                    end: 0
                }
            }));
        }

        if (this.onFloor !== onFloorOld) {
            this.container.zIndex = this.onFloor && notFloating ? ZIndexes.GroundedThrowables : ZIndexes.AirborneThrowables;
        }
    }

    override update(): void {
        const followTrail = this.definition.followTrail;
        if (followTrail !== undefined) {
            updateFollowTrail(
                followTrail,
                this,
                this.rotation,
                this.initialPosition,
                this.container.zIndex - 1
            );
        }
    }

    updateInterpolation(): void {
        this.updateContainerPosition();
        this.updateContainerRotation();
    }

    updateDebugGraphics(): void {
        if (!DEBUG_CLIENT) return;

        DebugRenderer.addCircle(
            this.definition.hitboxRadius,
            this.position,
            HITBOX_COLORS.projectiles,
            this.layer === Game.layer ? 1 : DIFF_LAYER_HITBOX_OPACITY
        );
    }

    hitEffect(position: Vector, angle: number): void {
        if (!this.definition.c4) return;

        this.hitSound?.stop();
        this.hitSound = SoundManager.play(
            `stone_hit_${randomBoolean() ? "1" : "2"}`,
            {
                position,
                falloff: 0.2,
                maxRange: 96
            }
        );

        ParticleManager.spawnParticles(4, () => {
            return {
                frames: this.halloweenSkin ? "plumpkin_particle" : "metal_particle",
                position,
                layer: this.layer,
                zIndex: Numeric.max(ZIndexes.Players + 1, 4),
                lifetime: 600,
                scale: { start: 0.9, end: 0.2 },
                alpha: { start: 1, end: 0.65 },
                speed: Vec.fromPolar((angle + randomFloat(0, 2 * Math.PI)), randomFloat(2.5, 4.5))
            };
        });
    }

    override destroy(): void {
        super.destroy();
        this._tfCritParticlesEmitter?.destroy();
        this._tfCritParticlesEmitter = undefined;
        this._frameAnim?.kill();
        this._frameAnim = undefined;
        this.image.destroy();
    }
}
