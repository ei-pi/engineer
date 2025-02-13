import { ObjectCategory, ZIndexes } from "@common/constants";
import { MaterialSounds } from "@common/definitions/obstacles";
import { TFBuildings, TFBuildingType, TFTeleporterConstants, TFTeleporterState, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData, type TFBuildingNetData } from "@common/definitions/tfBuildings";
import { type Hitbox } from "@common/utils/hitbox";
import { getEffectiveZIndex } from "@common/utils/layer";
import { EaseFunctions, Numeric } from "@common/utils/math";
import type { Timeout } from "@common/utils/misc";
import { pickRandomInArray, random, randomBoolean, randomFloat, randomPointInsideCircle, randomRotation, randomSign } from "@common/utils/random";
import { teamForIdx, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { Game } from "../game";
import { ParticleManager } from "../managers/particleManager";
import { SoundManager, type GameSound } from "../managers/soundManager";
import { HITBOX_COLORS } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import { explosion } from "./explosion";
import { GameObject } from "./gameObject";

export interface TFBuildingClData {
    [TFBuildingType.TeleEntrance]: {
        state: TFTeleporterState
        changeTime: number
        glow: SuroiSprite
        activate: SuroiSprite
        indicator: SuroiSprite
        rings: SuroiSprite[]
        _indicatorUpdateTimeout?: Timeout
    }
    [TFBuildingType.TeleExit]: {
        state: TFTeleporterState
        changeTime: number
        glow: SuroiSprite
        activate: SuroiSprite
        rings: SuroiSprite[]
    }
}

export class TFBuilding<Type extends TFBuildingType = TFBuildingType> extends GameObject.derive(ObjectCategory.TFBuilding) {
    readonly image: SuroiSprite;
    readonly damageable = true;
    readonly fire: SuroiSprite;

    hitbox!: Hitbox;
    definition!: TFBuildingDefinitionSpecific<Type>;
    level!: number;
    levelData!: TFBuildingLevelData<Type>;
    health!: number;
    specificData!: TFBuildingDataMap[Type];

    clientSpecData!: TFBuildingClData[Type];

    readonly particleFrames = Array.from(
        { length: 6 },
        (_, i) => `tfbuilding_${i + 1}`
    );

    readonly fireFrames = Array.from(
        { length: 6 },
        (_, i) => `fire_${i + 1}`
    );

    hitSound?: GameSound;
    tfTeam!: TFTeamObj;

    constructor(id: number, data: TFBuildingNetData<Type>) {
        super(id);

        this.image = new SuroiSprite();
        this.fire = new SuroiSprite().setVisible(false).setVPos(randomPointInsideCircle(Vec.create(0, 0), 20));
        this.container.addChild(this.image, this.fire);

        let target: typeof TFTeleporterEntrance | typeof TFTeleporterExit;
        switch (data.definition.idString) {
            case TFBuildingType.TeleEntrance: {
                target = TFTeleporterEntrance;
                break;
            }
            case TFBuildingType.TeleExit: {
                target = TFTeleporterExit;
                break;
            }
        }

        Object.setPrototypeOf(this, target.prototype);

        this.onInit();
        this.updateFromData(data, true);
    }

    /**
     * Because of the hack used in the constructor to set the prototype, the
     * subclasses' constructors are not called, and instance initializers are
     * not called. This method provides a mechanism to fix that issue. By
     * default, it does nothing. Called before `updateFromData`
     */
    protected onInit(): void { /* noop */ }

    override updateFromData(data: TFBuildingNetData<Type>, isNew: boolean): void {
        if (data.full !== undefined) {
            const full = data.full;

            if (isNew) {
                this.definition = data.definition;
                this.levelData = this.definition.levels[data.level];
            }

            this.position = full.position;
            this.container.position.copyFrom(toPixiCoords(this.position));
            this.hitbox = this.levelData.hitbox.transform(full.position);
            this.rotation = full.rotation;
            this.layer = full.layer;
            this.tfTeam = teamForIdx(full.tfTeamIdx);
        }

        if (data.definition !== this.definition) {
            console.warn(`TF Building id ${this.id} received a definition change request (${this.definition.idString} -> ${data.definition.idString})`);
        }

        if (this.level !== data.level) {
            this.level = data.level;
            this.levelData = this.definition.levels[data.level];
            if (this.levelData === undefined) {
                throw new RangeError(`Unknown level ${data.level} for TF building ${this.definition.idString}`);
            }
        }

        if (!this.dead && data.dead) {
            this.dead = true;
            this.image.setVisible(false);
            this.fire.setVisible(false);

            if (!isNew) {
                ParticleManager.spawnParticles(10, () => ({
                    frames: this.particleFrames,
                    position: this.hitbox.randomPoint(),
                    layer: this.layer,
                    zIndex: ZIndexes.ObstaclesLayer1 + 1,
                    lifetime: 1000,
                    rotation: {
                        start: randomRotation(),
                        end: randomRotation()
                    },
                    scale: {
                        start: randomFloat(0.95, 1.15),
                        end: 0,
                        ease: EaseFunctions.quarticIn
                    },
                    alpha: {
                        start: 1,
                        end: 0,
                        ease: EaseFunctions.sexticIn
                    },
                    speed: Vec.fromPolar(randomRotation(), randomFloat(4, 9))
                }));

                explosion(
                    {
                        idString: "_",
                        name: "_",
                        damage: 0,
                        obstacleMultiplier: 0,
                        radius: {
                            min: 8,
                            max: 25
                        },
                        cameraShake: {
                            duration: 100,
                            intensity: 20
                        },
                        animation: {
                            duration: 1000,
                            tint: 0x91140b,
                            scale: 1.5
                        },
                        killfeedFrame: "_",
                        shrapnelCount: 0,
                        ballistics: {
                            damage: 0,
                            obstacleMultiplier: 0,
                            speed: 0,
                            range: 0,
                            rangeVariance: 0,
                            tracer: {
                                opacity: 0,
                                width: 0,
                                length: 0,
                                image: "",
                                particle: false,
                                zIndex: 0
                            },
                            shrapnel: false,
                            allowRangeOverride: false,
                            noCollision: true
                        },
                        sound: "tf_building_destroyed"
                    },
                    this.position,
                    this.layer
                );

                this.update();
            }
        }

        this.health = data.health * this.levelData.maxHealth;

        if (data.health < 0.5 && !this.fire.visible && !this.dead) {
            this.fire.setFrame(this.fireFrames[0]).setVisible(true).setZIndex(10);
            this._nextFireAnimTime = 0;
        }

        this.specificData = data.specificData;
    }

    private _nextFireAnimTime = 0;
    override update(): void {
        if (this.dead) return;

        const now = Date.now();
        if (this.fire.visible && now > this._nextFireAnimTime) {
            this.fire
                .setFrame(pickRandomInArray(this.fireFrames))
                .setAlpha((1 - 2 * (this.health / this.levelData.maxHealth)) ** 0.5 * randomFloat(0.9, 1.1))
                .scale.x = randomSign();

            this._nextFireAnimTime = now + random(45, 55);
        }
    }

    override updateZIndex(): void {
        const zIndex = this.dead
            ? this.doOverlay()
                ? ZIndexes.UnderWaterDeadObstacles
                : ZIndexes.DeadObstacles
            : /* this.definition.zIndex ??  */ZIndexes.ObstaclesLayer1;

        this.container.zIndex = getEffectiveZIndex(zIndex, this.layer, Game.layer);
    }

    override updateInterpolation(): void { /* noop */ }

    override updateDebugGraphics(): void {
        if (!DEBUG_CLIENT) return;

        DebugRenderer.addHitbox(this.hitbox,
            /* definition.noCollisions ||  */this.dead
                ? HITBOX_COLORS.obstacleNoCollision
                : HITBOX_COLORS.obstacle,
            undefined
        );
    }

    protected withTeamName(name: string): string {
        return `${name}_${this.tfTeam.imgSuffix}`;
    }

    hitEffect(position: Vector, angle: number): void {
        this.hitSound?.stop();
        this.hitSound = SoundManager.play(
            `${MaterialSounds.iron.hit}_hit_${randomBoolean() ? "1" : "2"}`,
            {
                position,
                falloff: 0.2,
                maxRange: 96,
                layer: this.layer
            }
        );

        ParticleManager.spawnParticle({
            frames: this.particleFrames,
            position,
            zIndex: Numeric.max((/* this.definition.zIndex */ZIndexes.ObstaclesLayer1) + 1, 4),
            lifetime: 600,
            layer: this.layer,
            scale: { start: 0.9, end: 0.2 },
            alpha: { start: 1, end: 0.65 },
            speed: Vec.fromPolar((angle + randomFloat(-0.3, 0.3)), randomFloat(2.5, 4.5))
        });
    }

    override destroy(): void {
        super.destroy();
        this.image.destroy();
        this.fire.destroy();
    }
}

abstract class TFTeleporter<TeleType extends TFBuildingType.TeleEntrance | TFBuildingType.TeleExit> extends TFBuilding<TeleType> {
    static readonly tfTeleRingCount = 4;
    static readonly tfRingAnimTime = 500;
    static readonly tfFadeoutAnimTime = 700;
    static readonly tfRingAnimFctrIn = 1 - 1 / TFTeleporterConstants.teleportedAnimTme;
    static readonly tfRingAnimFctrOut = 1 + 1 / TFTeleporterConstants.teleportedAnimTme;

    isNew = true; // ! assignment ignored because of prototype manip hack

    protected override onInit(): void {
        const angle = random(0, 3) * Math.PI / 2;
        this.rotation = angle;
        this.image.setRotation(angle);
        this.isNew = true;
    }

    protected _updateRingAndGlow(out: boolean): void {
        const isNew = this.isNew;
        this.isNew = false;

        const isEntrance = this.definition.idString === TFBuildingType.TeleEntrance;
        const clientSpecData = this.clientSpecData;
        const { rings, glow, activate } = clientSpecData;
        const delta = Date.now() - clientSpecData.changeTime;

        switch (clientSpecData.state) {
            case TFTeleporterState.Inactive: {
                if (isEntrance) {
                    (this as unknown as TFTeleporterEntrance).clientSpecData.indicator.setVisible(false);
                }

                const opacityMul = 1 - Numeric.min(
                    2 * (Date.now() - clientSpecData.changeTime) / TFTeleporter.tfFadeoutAnimTime,
                    1
                );

                if (opacityMul <= 0 || this.dead) {
                    glow.setVisible(false);
                    activate.setVisible(false);
                    for (const ring of clientSpecData.rings) {
                        ring.setVisible(false);
                    }
                } else {
                    glow.setAlpha(opacityMul);
                    activate.setAlpha(opacityMul);

                    for (const ring of clientSpecData.rings) {
                        ring.alpha *= 0.9;
                    }
                }
                break;
            }
            case TFTeleporterState.Active: {
                const opacityMul = Numeric.min(
                    (Date.now() - clientSpecData.changeTime) / TFTeleporter.tfRingAnimTime,
                    1
                );

                glow.setVisible(true)
                    .setAlpha(
                        (Math.random() > 0.99 ? 0.9 : 1)
                        * (1.5 + opacityMul) / 2.5
                    );

                if (this.definition.idString === TFBuildingType.TeleEntrance) {
                    (this as unknown as TFBuilding<TFBuildingType.TeleEntrance>)
                        .clientSpecData
                        .indicator
                        .setVisible(true)
                        .setAlpha(opacityMul);
                }

                for (let i = 0; i < TFTeleporter.tfTeleRingCount; i++) {
                    const ring = rings[i];

                    const j = i + (Date.now() % TFTeleporter.tfRingAnimTime) / TFTeleporter.tfRingAnimTime;
                    const ratio = j / TFTeleporter.tfTeleRingCount;

                    ring.setScale(out ? 1 + ratio : 2 - ratio)
                        .setAlpha(opacityMul * (out ? (1 - ratio) ** 2 : ratio ** 2))
                        .setVisible(true);
                }
                break;
            }
            case TFTeleporterState.Activating: {
                activate
                    .setVisible(true)
                    .setAlpha(
                        Numeric.min(
                            2 * delta / TFTeleporterConstants.activationTime,
                            1
                        )
                    );

                glow.setVisible(true)
                    .setAlpha(
                        Numeric.clamp(
                            (2 * delta / TFTeleporterConstants.activationTime - 1),
                            0,
                            1
                        ) ** 0.5
                    );

                break;
            }
            case TFTeleporterState.Teleporting: {
                const interp = delta / TFTeleporterConstants.teleportDelay;
                const wobble = 3;
                const alpha = interp + Math.sin(wobble * Math.PI * interp) / wobble;

                for (let i = 0; i < TFTeleporter.tfTeleRingCount; i++) {
                    const ring = rings[i];
                    const ratio = i / TFTeleporter.tfTeleRingCount;

                    ring.setScale(out ? 1 + ratio : 2 - ratio)
                        .setVisible(true)
                        .setAlpha(alpha);
                }
                break;
            }
            case TFTeleporterState.Teleported: {
                if (isEntrance) {
                    (this as unknown as TFTeleporterEntrance).clientSpecData.indicator.setVisible(false);
                }

                if (delta >= TFTeleporterConstants.teleportedAnimTme) {
                    for (const ring of clientSpecData.rings) {
                        ring.setVisible(false);
                    }
                    break;
                }

                const alpha = 1 - (delta / TFTeleporterConstants.teleportedAnimTme);
                glow.setVisible(true).setAlpha(alpha);

                for (let i = 0; i < TFTeleporter.tfTeleRingCount; i++) {
                    const ring = rings[i];

                    if (isNew) {
                        const ratio = i / TFTeleporter.tfTeleRingCount;
                        ring.setScale(out ? 1 + ratio : 2 - ratio);
                    }

                    ring.scale = Vec.scale(
                        ring.scale,
                        (
                            isEntrance
                                ? TFTeleporter.tfRingAnimFctrIn
                                : TFTeleporter.tfRingAnimFctrOut
                        ) ** (i + 1)
                    );

                    ring.setVisible(true).setAlpha(alpha);
                }

                break;
            }
            case TFTeleporterState.Recharging: {
                if (isEntrance) {
                    (this as unknown as TFTeleporterEntrance).clientSpecData.indicator.setVisible(false);
                }

                const interp = delta / TFBuildings.fromString(TFBuildingType.TeleEntrance).levels[this.level].rechargeTime;

                for (const ring of clientSpecData.rings) {
                    ring.setVisible(false);
                }

                const rechargeAnim = 0.6;
                if (interp >= rechargeAnim) {
                    glow.setAlpha(
                        ((interp - rechargeAnim) / (1 - rechargeAnim)) ** 0.5
                    );
                }

                break;
            }
        }
    }

    override updateFromData(data: TFBuildingNetData<TeleType>, isNew: boolean): void {
        super.updateFromData(data, isNew);

        if (this.dead) {
            this.image.setVisible(true).setFrame(this.withTeamName("tf_tele_residue"));
        }
    }

    override destroy(): void {
        super.destroy();

        this.clientSpecData.glow.destroy();
        this.clientSpecData.activate.destroy();
    }
}

class TFTeleporterEntrance extends TFTeleporter<TFBuildingType.TeleEntrance> {
    override updateFromData(data: TFBuildingNetData<TFBuildingType.TeleEntrance>, isNew: boolean): void {
        super.updateFromData(data, isNew);

        if (isNew) {
            this.clientSpecData = {
                glow: new SuroiSprite(this.withTeamName("tf_tele_glow")).setVisible(false),
                activate: new SuroiSprite(this.withTeamName("tf_tele_activate")).setAlpha(0),
                indicator: new SuroiSprite(this.withTeamName("tf_tele_indicator")).setVisible(false),
                rings: Array.from({ length: TFTeleporter.tfTeleRingCount }, () => new SuroiSprite(this.withTeamName("tf_tele_ring")).setVisible(false)),
                state: data.specificData.state,
                changeTime: -1
            };

            this.clientSpecData.changeTime = Date.now();

            this.container.addChild(
                this.clientSpecData.glow,
                this.clientSpecData.activate,
                this.clientSpecData.indicator,
                ...this.clientSpecData.rings
            );
        }

        this.clientSpecData._indicatorUpdateTimeout?.kill();

        const otherPos = this.specificData.otherPos;
        const hasOther = otherPos !== undefined;
        if (!this.dead) {
            this.image.setFrame(this.withTeamName(hasOther ? "tf_tele_active" : "tf_tele_inactive"));
        }

        if (hasOther) {
            const updateIndicator = (): void => {
                if (otherPos !== undefined) {
                    const diff = Vec.sub(otherPos, this.position);
                    this.clientSpecData.indicator.rotation = Math.atan2(diff.y, diff.x);
                    this.clientSpecData._indicatorUpdateTimeout = undefined;
                    return;
                }

                this.clientSpecData._indicatorUpdateTimeout = Game.addTimeout(updateIndicator, 0);
            };

            updateIndicator();
        }

        if (this.clientSpecData.state !== data.specificData.state) {
            this.clientSpecData.changeTime = Date.now();
        }
        this.clientSpecData.state = data.specificData.state;
    }

    override update(): void {
        super.update();
        super._updateRingAndGlow(false);
    }

    override destroy(): void {
        super.destroy();

        this.clientSpecData.indicator.destroy();
    }
}

class TFTeleporterExit extends TFTeleporter<TFBuildingType.TeleExit> {
    override updateFromData(data: TFBuildingNetData<TFBuildingType.TeleExit>, isNew: boolean): void {
        super.updateFromData(data, isNew);

        if (isNew) {
            this.clientSpecData = {
                glow: new SuroiSprite(this.withTeamName("tf_tele_glow")).setVisible(false),
                activate: new SuroiSprite(this.withTeamName("tf_tele_activate")).setAlpha(0),
                rings: Array.from({ length: TFTeleporter.tfTeleRingCount }, () => new SuroiSprite(this.withTeamName("tf_tele_ring")).setVisible(false)),
                state: data.specificData.state,
                changeTime: -1
            };

            this.container.addChild(
                this.clientSpecData.glow,
                this.clientSpecData.activate,
                ...this.clientSpecData.rings
            );

            this.clientSpecData.changeTime = Date.now();
        }

        if (!this.dead) {
            this.image.setFrame(this.withTeamName(this.specificData.hasOther ? "tf_tele_active" : "tf_tele_inactive"));
        }

        if (this.clientSpecData.state !== data.specificData.state) {
            this.clientSpecData.changeTime = Date.now();
        }
        this.clientSpecData.state = data.specificData.state;
    }

    override update(): void {
        super.update();
        super._updateRingAndGlow(true);
    }
}
