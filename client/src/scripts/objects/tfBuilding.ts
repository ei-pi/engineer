import { ObjectCategory, ZIndexes } from "@common/constants";
import { MaterialSounds } from "@common/definitions/obstacles";
import { TFBuildings, tfSentryBulletWrangled, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData, type TFBuildingNetData } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFDispenserConstants, TFSentryAnimation, TFSentryConstants, TFSentryState, TFTeleporterConstants, TFTeleporterState } from "@common/definitions/tf/tfConstants";
import { RectangleHitbox, type Hitbox } from "@common/utils/hitbox";
import { getEffectiveZIndex } from "@common/utils/layer";
import { Angle, EaseFunctions, Geometry, Numeric, PI } from "@common/utils/math";
import type { Mutable, Timeout } from "@common/utils/misc";
import { pickRandomInArray, random, randomBoolean, randomFloat, randomPointInsideCircle, randomRotation, randomSign } from "@common/utils/random";
import { teamForIdx, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { Color, Container, Graphics } from "pixi.js";
import { Game } from "../game";
import { CameraManager } from "../managers/cameraManager";
import { ParticleManager, type ParticleOptions } from "../managers/particleManager";
import { SoundManager, type GameSound } from "../managers/soundManager";
import { HITBOX_COLORS, PIXI_SCALE } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import type { Tween } from "../utils/tween";
import { explosion } from "./explosion";
import { GameObject } from "./gameObject";

function withTeamName(name: string, tfTeam: TFTeamObj): string {
    return `${name}_${tfTeam.imgSuffix}`;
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

    deathTime?: number;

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

        let target: typeof TFTeleporterEntrance | typeof TFTeleporterExit | typeof TFSentry | typeof TFDispenser;
        switch (data.definition.idString) {
            case TFBuildingType.TeleEntrance: {
                target = TFTeleporterEntrance;
                break;
            }
            case TFBuildingType.TeleExit: {
                target = TFTeleporterExit;
                break;
            }
            case TFBuildingType.Sentry: {
                target = TFSentry;
                break;
            }
            case TFBuildingType.Dispenser: {
                target = TFDispenser;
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
            this.container.rotation = this.rotation;
            this.fire.rotation = -this.rotation;
            this.layer = full.layer;
            this.tfTeam = teamForIdx(full.tfTeamIdx);

            if (isNew) {
                this.updateZIndex();
            }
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
            this.deathTime = Date.now();
            this.fire.setVisible(false);
            this.updateZIndex();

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
                            duration: 0,
                            intensity: 0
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
        const now = Date.now();
        if (this.dead) {
            const fadeInterp = (now - (this.deathTime ?? Infinity)) / TFConstants.buildingGibFadeTime;
            const startFade = 0.9;
            if (fadeInterp > startFade) {
                this.container.alpha = Numeric.remap(fadeInterp, 0.9, 1, 1, 0);
            } else if (fadeInterp >= 1) {
                this.container.alpha = 1;
                this.container.visible = false;
            }
            return;
        }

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
            : this.definition.zIndex ?? ZIndexes.ObstaclesLayer3;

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
        return withTeamName(name, this.tfTeam);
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
    static readonly tfTeleRingCounts = [3, 4, 5];
    static readonly tfRingAnimTimes = [800, 500, 400];
    static readonly tfComponentAlphas = [0.6, 0.8, 1];
    static readonly tfFlickerChance = [0.04, 0.02, 0.01];
    static readonly tfFlickerIntensity = [0.75, 0.9, 0.95];

    tfTeleRingCount = 4;
    tfRingAnimTime = 500;
    tfComponentAlpha = 0.9;
    tfFlickerChance = 0.03;
    tfFlickerIntensity = 0.9;

    static readonly tfFadeoutAnimTime = 700;
    static readonly tfRingAnimFctrIn = 1 - 1 / TFTeleporterConstants.teleportedAnimTme;
    static readonly tfRingAnimFctrOut = 1 + 1 / TFTeleporterConstants.teleportedAnimTme;

    state = TFTeleporterState.Inactive;
    changeTime = 0;
    glow!: SuroiSprite;
    activate!: SuroiSprite;
    rings!: SuroiSprite[];

    isNew = true; // ! assignment ignored because of prototype manip hack

    protected override onInit(): void {
        this.isNew = true;
    }

    protected _updateRingAndGlow(out: boolean): void {
        const isNew = this.isNew;
        this.isNew = false;

        const isEntrance = this.definition.idString === TFBuildingType.TeleEntrance;
        const { rings, glow, activate } = this;
        const delta = Date.now() - this.changeTime;

        switch (this.state) {
            case TFTeleporterState.Inactive: {
                if (isEntrance) {
                    (this as unknown as TFTeleporterEntrance).indicator.setVisible(false);
                }

                const opacityMul = 1 - Numeric.min(
                    2 * (Date.now() - this.changeTime) / TFTeleporter.tfFadeoutAnimTime,
                    1
                );

                if (opacityMul <= 0 || this.dead) {
                    glow.setVisible(false);
                    activate.setVisible(false);
                    for (const ring of this.rings) {
                        ring.setVisible(false);
                    }
                } else {
                    glow.setAlpha(opacityMul);
                    activate.setAlpha(opacityMul);

                    for (const ring of this.rings) {
                        ring.alpha *= 0.9;
                    }
                }
                break;
            }
            case TFTeleporterState.Active: {
                const opacityMul = Numeric.min(
                    (Date.now() - this.changeTime) / this.tfRingAnimTime,
                    1
                ) * this.tfComponentAlpha;

                glow.setVisible(true)
                    .setAlpha(
                        (Math.random() < this.tfFlickerChance ? this.tfFlickerIntensity : 1)
                        * (1.5 + (opacityMul * this.tfComponentAlpha)) / 2.5
                    );

                if (this.definition.idString === TFBuildingType.TeleEntrance) {
                    (this as unknown as TFTeleporterEntrance)
                        .indicator
                        .setVisible(true)
                        .setAlpha(opacityMul);
                }

                for (let i = 0; i < this.tfTeleRingCount; i++) {
                    const ring = rings[i];

                    const j = i + (Date.now() % this.tfRingAnimTime) / this.tfRingAnimTime;
                    const ratio = j / this.tfTeleRingCount;

                    ring.setScale(out ? 1 + ratio : 2 - ratio)
                        .setAlpha(opacityMul * (out ? (1 - ratio) ** 2 : ratio ** 2))
                        .setVisible(true);
                }
                break;
            }
            case TFTeleporterState.Activating: {
                for (const ring of this.rings) {
                    ring.setVisible(false);
                }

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

                for (let i = 0; i < this.tfTeleRingCount; i++) {
                    const ring = rings[i];
                    const ratio = i / this.tfTeleRingCount;

                    ring.setScale(out ? 1 + ratio : 2 - ratio)
                        .setVisible(true)
                        .setAlpha(alpha);
                }
                break;
            }
            case TFTeleporterState.Teleported: {
                if (isEntrance) {
                    (this as unknown as TFTeleporterEntrance).indicator.setVisible(false);
                }

                if (delta >= TFTeleporterConstants.teleportedAnimTme) {
                    for (const ring of this.rings) {
                        ring.setVisible(false);
                    }
                    break;
                }

                const alpha = 1 - (delta / TFTeleporterConstants.teleportedAnimTme);
                glow.setVisible(true).setAlpha(alpha);

                for (let i = 0; i < this.tfTeleRingCount; i++) {
                    const ring = rings[i];

                    if (isNew) {
                        const ratio = i / this.tfTeleRingCount;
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
                    (this as unknown as TFTeleporterEntrance).indicator.setVisible(false);
                }

                const interp = delta / TFBuildings.fromString(TFBuildingType.TeleEntrance).levels[this.level].rechargeTime;

                for (const ring of this.rings) {
                    ring.setVisible(false);
                }

                const rechargeAnim = 0.6;
                if (interp >= rechargeAnim) {
                    glow.setAlpha(
                        Numeric.remap(interp, rechargeAnim, 1, 0, 1) ** 0.5
                    );
                }

                break;
            }
        }
    }

    override updateFromData(data: TFBuildingNetData<TeleType>, isNew: boolean): void {
        const oldLevel = this.level;
        super.updateFromData(data, isNew);

        if (this.dead) {
            this.image.setFrame(this.withTeamName("tf_tele_residue"));
        }

        const makeRingSprite = (): SuroiSprite => new SuroiSprite(this.withTeamName("tf_tele_ring")).setVisible(false);
        if (isNew) {
            this.glow = new SuroiSprite(this.withTeamName("tf_tele_glow")).setVisible(false);
            this.activate = new SuroiSprite(this.withTeamName("tf_tele_activate")).setAlpha(0);
            this.rings = Array.from({ length: this.tfTeleRingCount }, makeRingSprite);
        }

        if (this.level !== oldLevel || isNew) {
            this.tfTeleRingCount = TFTeleporter.tfTeleRingCounts[this.level];
            this.tfRingAnimTime = TFTeleporter.tfRingAnimTimes[this.level];
            this.tfComponentAlpha = TFTeleporter.tfComponentAlphas[this.level];
            this.tfFlickerChance = TFTeleporter.tfFlickerChance[this.level];
            this.tfFlickerIntensity = TFTeleporter.tfFlickerIntensity[this.level];

            const l = this.rings.length;

            if (l > this.tfTeleRingCount) {
                const diff = l - this.tfTeleRingCount;
                for (const removed of this.rings.splice(-diff, diff)) {
                    removed.destroy();
                }
            } else if (l < this.tfTeleRingCount) {
                const diff = this.tfTeleRingCount - l;
                for (let i = 0; i < diff; ++i) {
                    const spr = makeRingSprite();
                    this.rings.push(spr);
                    this.container.addChild(spr);
                }
            }
        }
    }

    override destroy(): void {
        super.destroy();

        this.glow.destroy();
        this.activate.destroy();
        for (const ring of this.rings) {
            ring.destroy();
        }
    }
}

class TFTeleporterEntrance extends TFTeleporter<TFBuildingType.TeleEntrance> {
    indicator!: SuroiSprite;
    _indicatorUpdateTimeout?: Timeout;

    override updateFromData(data: TFBuildingNetData<TFBuildingType.TeleEntrance>, isNew: boolean): void {
        super.updateFromData(data, isNew);

        if (isNew) {
            this.indicator = new SuroiSprite(this.withTeamName("tf_tele_indicator")).setVisible(false);

            this.container.addChild(
                this.glow,
                this.activate,
                this.indicator,
                ...this.rings
            );
        }

        this._indicatorUpdateTimeout?.kill();

        const otherPos = this.specificData.otherPos;
        const hasOther = otherPos !== undefined;
        if (!this.dead) {
            this.image.setFrame(this.withTeamName(hasOther ? "tf_tele_active" : "tf_tele_inactive"));
        }

        if (hasOther) {
            const updateIndicator = (): void => {
                if (otherPos !== undefined) {
                    const diff = Vec.sub(otherPos, this.position);
                    this.indicator.rotation = Math.atan2(diff.y, diff.x) - this.container.rotation;
                    this._indicatorUpdateTimeout = undefined;
                    return;
                }

                this._indicatorUpdateTimeout = Game.addTimeout(updateIndicator, 0);
            };

            updateIndicator();
        }

        if (this.state !== data.specificData.state) {
            this.changeTime = Date.now();
        }
        this.state = data.specificData.state;
    }

    override update(): void {
        super.update();
        super._updateRingAndGlow(false);
    }

    override destroy(): void {
        super.destroy();

        this.indicator.destroy();
    }
}

const tfTeleBreadSpawnChance = 0.05;
const tfTeleBreadMinSpeed = 20;
const tfTeleBreadMaxSpeed = 30;
const tfTeleBreadMaxRotation = 2;
const tfTeleBreadLifetime = 10e3;
const tfTeleBreadLandTime = 0.07;
const tfTeleBreadFadeStart = 0.95;

class TFTeleporterExit extends TFTeleporter<TFBuildingType.TeleExit> {
    static readonly tfBreadFrames = Array.from(
        { length: 4 },
        (_, i) => `tf_tele_bread_${i}`
    );

    override updateFromData(data: TFBuildingNetData<TFBuildingType.TeleExit>, isNew: boolean): void {
        super.updateFromData(data, isNew);

        if (isNew) {
            this.container.addChild(
                this.glow,
                this.activate,
                ...this.rings
            );
        }

        if (!this.dead) {
            this.image.setFrame(this.withTeamName(this.specificData.hasOther ? "tf_tele_active" : "tf_tele_inactive"));
        }

        if (this.state !== data.specificData.state) {
            this.changeTime = Date.now();

            if (data.specificData.state === TFTeleporterState.Teleported) {
                if (Math.random() < tfTeleBreadSpawnChance) {
                    const trajectory = randomRotation();
                    const initialAng = randomRotation();
                    const speed = randomFloat(tfTeleBreadMinSpeed, tfTeleBreadMaxSpeed);
                    const rotation = randomSign() * randomFloat(0, tfTeleBreadMaxRotation);
                    const scale = randomFloat(1.5, 2);

                    let didAdjust = false;
                    ParticleManager.spawnParticle({
                        frames: TFTeleporterExit.tfBreadFrames,
                        position: this.position,
                        lifetime: tfTeleBreadLifetime,
                        rotation: initialAng,
                        scale,
                        speed: Vec.fromPolar(trajectory, speed),
                        onUpdate(particle, interp) {
                            const options = particle.options as Mutable<ParticleOptions>;
                            if (interp <= tfTeleBreadLandTime) {
                                const movementInterp = Numeric.remap(interp, 0, tfTeleBreadLandTime, 0, 1);
                                options.speed = Vec.fromPolar(trajectory, speed * (1 - movementInterp ** 0.5));
                                particle.rotation = initialAng + rotation * movementInterp ** 0.5;
                                particle.scale = Numeric.lerp(scale, 1, movementInterp ** 0.8);
                            } else if (!didAdjust) {
                                didAdjust = true;
                                options.speed = Vec.create(0, 0);
                                particle.rotation = initialAng + rotation;
                                particle.scale = 1;
                            }

                            if (interp > tfTeleBreadFadeStart) {
                                particle.alpha = Numeric.remap(interp, tfTeleBreadFadeStart, 1, 1, 0) ** 2;
                            }
                        },
                        zIndex: ZIndexes.ObstaclesLayer1
                    });
                }
            }
        }
        this.state = data.specificData.state;
    }

    override update(): void {
        super.update();
        super._updateRingAndGlow(true);
    }
}

class TFSentry extends TFBuilding<TFBuildingType.Sentry> {
    private _adapter!: TFSentryCommonAdapter;

    state = TFSentryState.Idle;
    changeTime = 0;

    protected onInit(): void {
        this.fire
            .setAnchor(Vec.create(0.5, 0.75))
            .setZIndex(10)
            .setVPos(
                Vec.fromPolar(
                    randomFloat(6 / 7, 1) * PI,
                    randomFloat(40, 120)
                )
            );

        this.container.removeChild(this.fire);
        // @ts-expect-error init code
        this.anims = {};
    }

    override updateFromData(data: TFBuildingNetData<TFBuildingType.Sentry>, isNew: boolean): void {
        const oldLevel = this.level;
        super.updateFromData(data, isNew);

        const isMini = data.specificData.isMini;
        this.container.scale = isMini ? 0.75 : 1;

        if (this.dead) {
            this.image
                .setFrame(this.withTeamName(
                    isMini
                        ? "tf_mini_sentry_residue"
                        : `tf_sentry_${this.level}_residue`
                ));

            this._adapter?.onDeath();
        } else {
            this.image
                .setFrame(this.withTeamName(
                    isMini
                        ? "tf_mini_sentry_base"
                        : `tf_sentry_${this.level}_base`
                ));
        }

        if (isNew || this.level !== oldLevel) {
            if (!isNew) {
                this._adapter?.destroy();
            }

            if (isMini) {
                this._adapter = new TFSentryMiniAdapter(this);
            } else {
                switch (this.level) {
                    case 0: {
                        this._adapter = new TFSentrySingleAdapter(this);
                        break;
                    }
                    case 1: {
                        this._adapter = new TFSentryGatlingAdapter(this);
                        break;
                    }
                    case 2: {
                        this._adapter = new TFSentryRocketAdapter(this);
                        break;
                    }
                    default: {
                        throw new Error(`No known adapter for TF Sentry level ${this.level}`);
                    }
                }
            }

            this._adapter.updateZIndex(this.doOverlay());
            this._adapter.bodyContainer.addChild(this.fire);
        }

        const adapter = this._adapter;
        adapter.bodyContainer.rotation = this.specificData.angle + this.container.rotation;
        this.fire.setRotation(-adapter.bodyContainer.rotation);
        this.specificData.wrangled = data.specificData.wrangled;

        adapter.wranglerShield.visible = this.specificData.wrangled;
        adapter.wranglerShield.alpha = 1;
        adapter.wranglerShieldFadeOut?.kill();
        adapter.wranglerShieldFadeOut = undefined;
        adapter.wranglerLaser.visible = this.specificData.wrangled;
        adapter.wranglerSpot.visible = this.specificData.wrangled;
        if (this.specificData.aimPoint) {
            const laserOrigin = Vec.add(this.position, Vec.rotate(this.levelData.laserSpot, this.specificData.angle + this.rotation));
            const aimPoint = this.specificData.aimPoint;

            adapter.wranglerLaser.scale.x = Geometry.distance(
                laserOrigin,
                aimPoint
            ) * PIXI_SCALE / 100;

            adapter.wranglerLaser.rotation = Math.atan2(aimPoint.y - laserOrigin.y, aimPoint.x - laserOrigin.x) - this.specificData.angle - this.rotation;

            adapter.wranglerSpot.setVPos(
                Vec.scale(
                    Vec.rotate(
                        Vec.sub(aimPoint, this.position),
                        -this.specificData.angle - this.rotation
                    ),
                    PIXI_SCALE
                )
            );
        }

        if (this.state !== data.specificData.state) {
            this.changeTime = Date.now();
        }
        this.state = data.specificData.state;

        adapter.update();

        for (const anim of data.specificData.animations ?? []) {
            adapter.playAnimation(anim);
        }
    }

    override updateZIndex(): void {
        const doOverlay = this.doOverlay();
        const zIndex = this.dead
            ? doOverlay
                ? ZIndexes.UnderWaterDeadObstacles
                : ZIndexes.DeadObstacles
            : this.definition.zIndex ?? ZIndexes.ObstaclesLayer1;

        this.container.zIndex = getEffectiveZIndex(zIndex, this.layer, Game.layer);

        this._adapter?.updateZIndex(doOverlay);
    }

    override updateDebugGraphics(): void {
        if (!DEBUG_CLIENT) return;

        super.updateDebugGraphics();

        if (this.dead) return;

        const range = this.specificData.wrangled
            ? tfSentryBulletWrangled.range
            : TFSentryConstants.detectionRadius;

        DebugRenderer.addCircle(range, this.position);

        if (this.specificData.angleTarget !== undefined) {
            DebugRenderer.addLine(
                this.position,
                Vec.add(
                    this.position,
                    Vec.fromPolar(
                        this.specificData.angleTarget + this.rotation,
                        range
                    )
                ),
                0x3333ff
            );
        }

        this._adapter.updateDebugGraphics();
    }

    override destroy(): void {
        super.destroy();

        this._adapter.destroy();
    }
}

abstract class TFSentryCommonAdapter {
    bodyContainer = new Container();
    body: SuroiSprite;
    wranglerShield: SuroiSprite;
    wranglerLaser: SuroiSprite;
    wranglerSpot: SuroiSprite;

    abstract bodyRestPosition: Vector;

    def: TFBuildingLevelData<TFBuildingType.Sentry>;

    constructor(
        readonly owner: TFSentry
    ) {
        this.def = owner.specificData.isMini
            // validated on sentry creation
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            ? owner.definition.mini!
            : owner.levelData;

        this.body = new SuroiSprite(
            withTeamName(`tf_sentry_${this.owner.level}_body`, this.owner.tfTeam)
        ).setZIndex(2);

        this.wranglerShield = new SuroiSprite(
            withTeamName("tf_wrangler_shield", this.owner.tfTeam)
        ).setZIndex(5).setVisible(false);

        this.wranglerLaser = new SuroiSprite(
            withTeamName("tf_wrangler_laser", this.owner.tfTeam)
        ).setAnchor(Vec.create(0, 0.5))
            .setVPos(Vec.scale(this.def.laserSpot, PIXI_SCALE))
            .setZIndex(3)
            .setVisible(false);

        this.wranglerSpot = new SuroiSprite(
            withTeamName("tf_wrangler_spot", this.owner.tfTeam)
        ).setZIndex(3).setVisible(false);

        this.bodyContainer.addChild(this.body, this.wranglerShield, this.wranglerLaser, this.wranglerSpot);
        this.bodyContainer.position.copyFrom(this.owner.container.position);
        CameraManager.addObject(this.bodyContainer);
        if (this.owner.dead) {
            this.bodyContainer.visible = false;
        }
    }

    disabled = false;
    wranglerShieldFadeOut?: Tween<SuroiSprite>;
    update(): void {
        if (this.owner.state === TFSentryState.Disabled) {
            this.disable();

            if (this.owner.specificData.wrangled) {
                this.wranglerShieldFadeOut = Game.addTween({
                    target: this.wranglerShield,
                    to: { alpha: 0 },
                    ease: EaseFunctions.circIn,
                    duration: TFSentryConstants.wranglerDisableTime,
                    onComplete: () => {
                        this.wranglerShieldFadeOut = undefined;
                        this.wranglerShield.alpha = 1;
                        this.wranglerShield.visible = false;
                    }
                });
                this.wranglerLaser.visible = false;
                this.wranglerSpot.visible = false;
            }
        } else if (this.disabled) {
            this.enable();
        }
    }

    disable(): void {
        this.disabled = true;
        this.body.setFrame(
            withTeamName(`tf_sentry_${this.owner.level}_disabled`, this.owner.tfTeam)
        );
    }

    enable(): void {
        this.disabled = false;
        this.body.setFrame(
            withTeamName(`tf_sentry_${this.owner.level}_body`, this.owner.tfTeam)
        ).setPivot(this.bodyRestPosition);
    }

    playAnimation(anim: TFSentryAnimation): void {
        switch (anim) {
            case TFSentryAnimation.Firing:
            case TFSentryAnimation.DryFiring:
            case TFSentryAnimation.FiringAlt:
            case TFSentryAnimation.DryFiringAlt: {
                const isDry = anim === TFSentryAnimation.DryFiring || anim === TFSentryAnimation.DryFiringAlt;
                const isAlt = anim === TFSentryAnimation.FiringAlt || anim === TFSentryAnimation.DryFiringAlt;

                this.playFiringAnimation(isDry, isAlt);
                break;
            }
            case TFSentryAnimation.RocketFire:
            case TFSentryAnimation.DryRocketFire: {
                this.playRocketAnimation(anim === TFSentryAnimation.DryRocketFire);
            }
        }
    }

    protected abstract playFiringAnimation(isDry: boolean, isAlt: boolean): void;
    protected abstract playRocketAnimation(isDry: boolean): void;

    onDeath(): void {
        this.bodyContainer.visible = false;
    }

    updateZIndex(doOverlay: boolean): void {
        this.bodyContainer.zIndex = getEffectiveZIndex(
            doOverlay
                ? ZIndexes.ObstaclesLayer1
                : ZIndexes.ObstaclesLayer3,
            this.owner.layer,
            Game.layer
        );
    }

    abstract updateDebugGraphics(): void;

    destroy(): void {
        this.wranglerShieldFadeOut?.kill();
        this.wranglerShieldFadeOut = undefined;
        this.bodyContainer.destroy();
        this.body.destroy();
        this.wranglerShield.destroy();
        this.wranglerLaser.destroy();
        this.wranglerSpot.destroy();
    }
}

class TFSentrySingleAdapter extends TFSentryCommonAdapter {
    barrel: SuroiSprite;
    muzzleFlash: SuroiSprite;

    override bodyRestPosition = Vec.create(44.61, 0);

    readonly anims: {
        muzzleFlash?: Tween<SuroiSprite>
        muzzleRecoil?: Tween<SuroiSprite>
    } = {};

    constructor(
        owner: TFSentry
    ) {
        super(owner);

        this.owner.image.setPos(-13.98, 0);
        this.body.setPivot(this.bodyRestPosition);

        this.barrel = new SuroiSprite(withTeamName(`tf_sentry_${this.owner.level}_barrel`, this.owner.tfTeam)).setPivot(Vec.create(-78.01, 12.32)).setZIndex(1);
        this.muzzleFlash = new SuroiSprite("tf_sentry_flash_0").setVisible(false).setAnchor(Vec.create(0, 0.5)).setZIndex(3);

        this.bodyContainer.addChild(this.barrel, this.muzzleFlash);
    }

    override disable(): void {
        super.disable();
        this.barrel.setVisible(false);
        this.body.setPivot(Vec.create(39.14, 0));
    }

    override enable(): void {
        super.enable();
        this.barrel.setVisible(true);
    }

    protected playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        if (isAlt) {
            console.warn("Alt fire animation dispatched to Single adapter");
        }

        const recoilAmount = 5;
        const sentry = this.owner;
        const duration = (this.def.fireDelay * (this.owner.specificData.wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1)) / 2;
        const start = Date.now();

        if (isDry) {
            sentry.playSound(
                "gun_click",
                {
                    falloff: 0.9,
                    maxRange: 300
                }
            );
        } else {
            const muzzleFlash = this.muzzleFlash;
            muzzleFlash.setFrame("tf_sentry_flash_0");

            const initial = this.def.spawnLocation.x * PIXI_SCALE;
            muzzleFlash.x = initial;
            muzzleFlash.y = (isAlt ? -1 : 1) * this.def.spawnLocation.y * PIXI_SCALE;
            muzzleFlash.setVisible(true).setAlpha(1);
            muzzleFlash.scale = Vec.create(
                randomFloat(0.75, 1.25),
                randomFloat(0.5, 1.5) * (randomBoolean() ? 1 : -1)
            );

            this.anims.muzzleFlash?.kill();
            this.anims.muzzleFlash = Game.addTween({
                target: muzzleFlash,
                to: { x: initial - recoilAmount, alpha: 0 },
                yoyo: true,
                duration: duration * 2,
                onUpdate: () => {
                    if (Date.now() - start >= duration) {
                        muzzleFlash.setFrame("tf_sentry_flash_1");
                    }
                },
                onComplete: () => {
                    muzzleFlash.setVisible(false);
                    muzzleFlash.x = initial;
                }
            });
        }

        this.anims.muzzleRecoil?.kill();
        const barrel = this.barrel;
        const initial = barrel.x = 0;
        this.anims.muzzleRecoil = Game.addTween({
            target: barrel,
            to: { x: initial - recoilAmount },
            duration,
            yoyo: true,
            onComplete: () => {
                barrel.x = initial;
                this.anims.muzzleRecoil = undefined;
            }
        });
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(-16.07, 1.23);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket animation called on Single adapter");
    }

    override updateDebugGraphics(): void {
        const sentry = this.owner;
        if (sentry.specificData.aimPoint !== undefined) {
            DebugRenderer.addCircle(0.3, sentry.specificData.aimPoint)
                .addLine(
                    Vec.add(
                        sentry.position,
                        Vec.rotate(this.def.spawnLocation, sentry.specificData.angle + sentry.rotation)
                    ),
                    sentry.specificData.aimPoint
                );
        }
    }

    override destroy(): void {
        super.destroy();

        this.barrel.destroy();
        this.muzzleFlash.destroy();

        this.anims.muzzleRecoil?.kill();
        this.anims.muzzleFlash?.kill();
        this.anims.muzzleRecoil = undefined;
        this.anims.muzzleFlash = undefined;
    }
}

class TFSentryMiniAdapter extends TFSentrySingleAdapter {
    alarm: SuroiSprite;
    creationTime = Date.now();

    constructor(
        owner: TFSentry
    ) {
        super(owner);

        this.alarm = new SuroiSprite(withTeamName("tf_mini_sentry_siren", this.owner.tfTeam)).setPos(-68.84, 0).setZIndex(2);
        this.bodyContainer.addChild(this.alarm);

        this.owner.image.setPos(-13.98 * 0.75, 0);
        {
            const { x, y } = this.owner.fire.position;
            this.owner.fire.setPos(0.75 * x, 0.75 * y);
        }

        this.bodyRestPosition = Vec.create(44.61 * 0.75, 0);

        this.body
            .setFrame(withTeamName("tf_mini_sentry_body", this.owner.tfTeam))
            .setPivot(this.bodyRestPosition);

        this.wranglerShield.scale = 0.75;

        this.barrel.setFrame(withTeamName("tf_mini_sentry_barrel", this.owner.tfTeam)).setPivot(Vec.create(-78.01 * 0.75, 12.32 * 0.75));
        this.muzzleFlash.setFrame("tf_sentry_flash_0").setScale(0.75);
    }

    override update(): void {
        super.update();

        this.alarm.setRotation(0.005 * (Date.now() - this.creationTime));
    }

    override disable(): void {
        super.disable();
        this.body
            .setFrame(
                withTeamName("tf_mini_sentry_body_disabled", this.owner.tfTeam)
            )
            .setPivot(Vec.create(31.77, 0));
        this.alarm.visible = false;
    }

    override enable(): void {
        super.enable();
        this.body
            .setFrame(
                withTeamName("tf_mini_sentry_body", this.owner.tfTeam)
            );
        this.alarm.visible = true;
    }

    override destroy(): void {
        super.destroy();

        this.alarm.destroy();
    }
}

class TFSentryGatlingAdapter extends TFSentryCommonAdapter {
    barrelLhs: SuroiSprite;
    barrelRhs: SuroiSprite;
    beltLhs: SuroiSprite;
    beltRhs: SuroiSprite;
    muzzleFlashLhs: SuroiSprite;
    muzzleFlashRhs: SuroiSprite;

    override bodyRestPosition = Vec.create(66.45, 0);

    readonly anims: {
        muzzleFlashLhs?: Tween<SuroiSprite>
        muzzleFlashRhs?: Tween<SuroiSprite>
        cycleLhs?: Timeout
        cycleRhs?: Timeout
    } = {};

    constructor(
        owner: TFSentry
    ) {
        super(owner);

        this.owner.image.setPos(-13.85, 0);
        this.body.setPivot(this.bodyRestPosition);

        const barrel = (sign: 1 | -1): SuroiSprite => {
            return new SuroiSprite(withTeamName("tf_sentry_gatling_0", this.owner.tfTeam)).setPivot(Vec.create(-98.99, sign * 72.76)).setZIndex(1);
        };

        const belt = (sign: 1 | -1): SuroiSprite => {
            return new SuroiSprite(withTeamName("tf_sentry_belt_0", this.owner.tfTeam)).setScale(1, sign).setPivot(Vec.create(5.96, 110.4)).setZIndex(3);
        };

        const flash = (): SuroiSprite => {
            return new SuroiSprite("tf_sentry_flash_0").setVisible(false).setAnchor(Vec.create(0, 0.5)).setZIndex(3);
        };

        this.barrelLhs = barrel(1);
        this.barrelRhs = barrel(-1);
        this.beltLhs = belt(1);
        this.beltRhs = belt(-1);
        this.muzzleFlashLhs = flash();
        this.muzzleFlashRhs = flash();

        this.bodyContainer.addChild(
            this.barrelLhs, this.beltLhs, this.muzzleFlashLhs,
            this.barrelRhs, this.beltRhs, this.muzzleFlashRhs
        );
    }

    override disable(): void {
        super.disable();
        this.barrelLhs.setVisible(false);
        this.barrelRhs.setVisible(false);
        this.beltLhs.setVisible(false);
        this.beltRhs.setVisible(false);
        this.body.setPivot(Vec.create(14.16, 0));
    }

    override enable(): void {
        super.enable();
        this.barrelLhs.setVisible(true);
        this.barrelRhs.setVisible(true);
        this.beltLhs.setVisible(true);
        this.beltRhs.setVisible(true);
    }

    protected playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        const sentry = this.owner;
        const duration = this.def.fireDelay * (this.owner.specificData.wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1);
        const start = Date.now();

        if (isDry) {
            sentry.playSound(
                "gun_click",
                {
                    falloff: 0.9,
                    maxRange: 300
                }
            );
        } else {
            const muzzleFlash = isAlt ? this.muzzleFlashLhs : this.muzzleFlashRhs;
            muzzleFlash.setFrame("tf_sentry_flash_0");

            const initial = this.def.spawnLocation.x * PIXI_SCALE;
            muzzleFlash.x = initial;
            muzzleFlash.y = (isAlt ? -1 : 1) * this.def.spawnLocation.y * PIXI_SCALE;
            muzzleFlash.setVisible(true).setAlpha(1);
            muzzleFlash.scale = Vec.create(
                randomFloat(0.75, 1.25),
                randomFloat(0.5, 1.5) * (randomBoolean() ? 1 : -1)
            );

            (isAlt ? this.anims.muzzleFlashLhs : this.anims.muzzleFlashRhs)?.kill();
            this.anims[isAlt ? "muzzleFlashLhs" : "muzzleFlashRhs"] = Game.addTween({
                target: muzzleFlash,
                to: { alpha: 0 },
                yoyo: true,
                duration: duration * 2,
                onUpdate: () => {
                    if (Date.now() - start >= duration) {
                        muzzleFlash.setFrame("tf_sentry_flash_1");
                    }
                },
                onComplete: () => {
                    muzzleFlash.setVisible(false);
                }
            });
        }

        const barrel = isAlt ? this.barrelLhs : this.barrelRhs;
        const belt = isAlt ? this.beltLhs : this.beltRhs;
        barrel.setFrame(withTeamName("tf_sentry_gatling_0", this.owner.tfTeam));
        belt.setFrame(withTeamName("tf_sentry_belt_0", this.owner.tfTeam));

        (isAlt ? this.anims.cycleLhs : this.anims.cycleRhs)?.kill();
        this.anims[isAlt ? "cycleLhs" : "cycleRhs"] = Game.addTimeout(() => {
            barrel.setFrame(withTeamName("tf_sentry_gatling_1", this.owner.tfTeam));
            belt.setFrame(withTeamName("tf_sentry_belt_1", this.owner.tfTeam));
        }, duration);
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(9.99, -19.8);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket animation called on Gatling adapter");
    }

    override updateDebugGraphics(): void {
        const sentry = this.owner;

        if (sentry.specificData.aimPoint !== undefined) {
            const spawnLocationLhs = Vec.clone(this.def.spawnLocation);
            const spawnLocationRhs: Vector = { x: spawnLocationLhs.x, y: -spawnLocationLhs.y };

            DebugRenderer.addCircle(0.3, sentry.specificData.aimPoint)
                .addLine(
                    Vec.add(
                        sentry.position,
                        Vec.rotate(spawnLocationLhs, sentry.specificData.angle + sentry.rotation)
                    ),
                    sentry.specificData.aimPoint
                )
                .addLine(
                    Vec.add(
                        sentry.position,
                        Vec.rotate(spawnLocationRhs, sentry.specificData.angle + sentry.rotation)
                    ),
                    sentry.specificData.aimPoint
                );
        }
    }

    override destroy(): void {
        super.destroy();

        this.barrelLhs.destroy();
        this.barrelRhs.destroy();
        this.beltLhs.destroy();
        this.beltRhs.destroy();
        this.muzzleFlashLhs.destroy();
        this.muzzleFlashRhs.destroy();

        this.anims.muzzleFlashLhs?.kill();
        this.anims.muzzleFlashRhs?.kill();
        this.anims.muzzleFlashLhs = undefined;
        this.anims.muzzleFlashRhs = undefined;
        this.anims.cycleLhs?.kill();
        this.anims.cycleRhs?.kill();
        this.anims.cycleLhs = undefined;
        this.anims.cycleRhs = undefined;
    }
}

const enum TFSentryRocketLauncherFrames {
    Idle = "tf_sentry_2_rocket_launcher",
    Empty = "tf_sentry_2_rocket_launcher_empty",
    Reload = "tf_sentry_2_rocket_launcher_reload"
}

const reloadFrames = 8;
const pivots: readonly number[] & { readonly length: typeof reloadFrames } = [
    83.2,
    90.5,
    95.2,
    101.13,
    101.13,
    95.2,
    90.5,
    83.2
];

class TFSentryRocketAdapter extends TFSentryGatlingAdapter {
    rocketLauncher: SuroiSprite;
    rocketReloadAnim?: Tween<object>;

    constructor(
        owner: TFSentry
    ) {
        super(owner);

        this.owner.image.setPos(-29.51, 0);
        this.bodyRestPosition = Vec.create(55.57, 0);
        this.body.setPivot(this.bodyRestPosition);

        this.rocketLauncher = new SuroiSprite(
            withTeamName(TFSentryRocketLauncherFrames.Idle, this.owner.tfTeam)
        ).setPivot(Vec.create(73.96, 0)).setZIndex(4);

        this.bodyContainer.addChild(this.rocketLauncher);
    }

    override disable(): void {
        super.disable();
        this.rocketLauncher.setVisible(false);
        this.body.setPivot(Vec.create(-0.03, 0));
    }

    override enable(): void {
        super.enable();
        this.rocketLauncher.setVisible(true);
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(-53.74, 4.77);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        const sentry = this.owner;
        const rockets = this.def.rockets;

        if (rockets === undefined) {
            console.error("Tried to play rocket anim. for sentry without rockets");
            return;
        }

        this.rocketLauncher.setFrame(
            withTeamName(TFSentryRocketLauncherFrames.Empty, sentry.tfTeam)
        ).setPivot(Vec.create(78.35, 0));

        if (!isDry) {
            const doBackblast = (sign: 1 | -1): void => {
                ParticleManager.spawnParticles(
                    5,
                    () => ({
                        frames: "small_gas",
                        lifetime: randomFloat(500, 1000),
                        position: Vec.add(
                            sentry.position,
                            Vec.rotate(
                                Vec.create(-7, sign * rockets.location.y),
                                sentry.specificData.angle + sentry.container.rotation
                            )
                        ),
                        speed: Vec.rotate(
                            Vec.create(-randomFloat(1, 16), randomFloat(-2, 2)),
                            sentry.specificData.angle + sentry.container.rotation
                        ),
                        zIndex: ZIndexes.ObstaclesLayer4,
                        scale: {
                            start: 0.2,
                            end: 0
                        },
                        alpha: {
                            start: 0.3,
                            end: 0
                        },
                        tint: 0x606060
                    })
                );
            };

            doBackblast(1);
            doBackblast(-1);
        }

        const start = Date.now();
        const duration = (rockets?.fireDelay ?? 3e3) * (this.owner.specificData.wrangled ? TFSentryConstants.wranglerRocketFireSpeedMult : 1) * 0.8;
        const refX = this.rocketLauncher.x;
        let frame = -1;

        this.rocketReloadAnim?.kill();
        this.rocketReloadAnim = Game.addTween({
            target: {},
            to: {},
            duration,
            onUpdate: () => {
                const i = (Date.now() - start) / duration;
                const interp = Math.floor(((i - 0.1) / 0.9) * (reloadFrames + 1)) - 1;

                if (i < 0.1) {
                    this.rocketLauncher.x = refX - 20 * (1 - ((i / 0.05) - 1) ** 2);
                    return;
                } else {
                    this.rocketLauncher.x = refX;
                    if (isDry) {
                        this.rocketReloadAnim?.kill();
                        return;
                    }
                }

                if (interp === frame) return;
                frame = interp;

                if (interp === reloadFrames) {
                    this.rocketLauncher.setFrame(
                        withTeamName(TFSentryRocketLauncherFrames.Idle, sentry.tfTeam)
                    );
                    return;
                }

                this.rocketLauncher
                    .setFrame(
                        withTeamName(
                            `${TFSentryRocketLauncherFrames.Reload}_${frame}`,
                            sentry.tfTeam
                        )
                    )
                    .setPivot(Vec.create(pivots[frame], 0));
            },
            onComplete: () => {
                this.rocketReloadAnim = undefined;
                this.rocketLauncher.setFrame(
                    withTeamName(TFSentryRocketLauncherFrames.Idle, sentry.tfTeam)
                ).setPivot(Vec.create(73.96, 0));
            }
        });
    }

    override destroy(): void {
        super.destroy();

        this.rocketLauncher.destroy();
        this.rocketReloadAnim?.kill();
        this.rocketReloadAnim = undefined;
    }
}

const indicatorSegmentCount = 4;
const iscM1 = indicatorSegmentCount - 1;
const segmentWidth = 30;
const beamAnimDuration = 500;

const particleSpawnInterval = 300;
const particleSpawnChance = 0.9;

class TFDispenser extends TFBuilding<TFBuildingType.Dispenser> {
    indicatorSegments!: SuroiSprite[];
    healBeamGraphicsOuter!: Graphics;
    healBeamGraphicsInner!: Graphics;
    targets!: Map<number, [number, number | undefined]>;
    //            ^^^^^^   ^^^^^^  ^^^^^^
    //         object id   started   ended

    lastParticleSpawn!: number;

    protected override onInit(): void {
        this.targets = new Map();

        this.healBeamGraphicsOuter = new Graphics();
        this.healBeamGraphicsOuter.zIndex = -2;
        this.healBeamGraphicsOuter.scale = PIXI_SCALE;

        this.healBeamGraphicsInner = new Graphics();
        this.healBeamGraphicsInner.zIndex = -1;
        this.healBeamGraphicsInner.scale = PIXI_SCALE;

        this.lastParticleSpawn = 0;
    }

    override updateFromData(data: TFBuildingNetData<TFBuildingType.Dispenser>, isNew: boolean): void {
        super.updateFromData(data, isNew);

        if (data.full !== undefined) {
            const orientation = this.rotation;
            // directly set rotation without interp, because the old value is incorrect
            this._rotation = this._oldRotation = Angle.orientationToRotation(orientation);

            // rotate the hitbox if necessary
            if ((orientation & 1) !== 0) {
                const prototype = this.levelData.hitbox;
                const width = prototype.max.x - prototype.min.x;
                const height = prototype.max.y - prototype.min.y;

                this.hitbox = RectangleHitbox.fromRect(height, width, this.position);
            }
            this.container.rotation = this.rotation;
            this.fire.rotation = -this.rotation;
        }

        if (this.dead) {
            this.image
                .setFrame(this.withTeamName(`tf_dispenser_${this.level}_residue`));

            this.fire.visible = false;

            for (const segment of this.indicatorSegments ?? []) {
                segment.visible = false;
            }
        } else {
            this.image
                .setFrame(this.withTeamName(`tf_dispenser_${this.level}`))
                .setPos(-5.9, 0);

            if (isNew) {
                this.indicatorSegments = Array.from(
                    { length: indicatorSegmentCount },
                    (_, i) => {
                        const sprt = new SuroiSprite();

                        sprt.setFrame(this.withTeamName(`tf_dispenser_indicator_${i === 0 || i === iscM1 ? "edge" : "mid"}_0`))
                            .setPos(segmentWidth * (i - iscM1 / 2), -33.08)
                            .setAngle(i === iscM1 ? 180 : 0);

                        return sprt;
                    }
                );

                this.container.addChild(...this.indicatorSegments, this.healBeamGraphicsOuter, this.healBeamGraphicsInner);

                this.healBeamGraphicsOuter.strokeStyle = {
                    width: 15 / PIXI_SCALE,
                    cap: "round",
                    color: new Color({ h: this.tfTeam.hue, s: 100, l: 50, a: 0.2 })
                };

                this.healBeamGraphicsInner.strokeStyle = {
                    width: 3 / PIXI_SCALE,
                    cap: "round",
                    color: new Color({ h: this.tfTeam.hue, s: 80, l: 60, a: 0.5 })
                };
            }

            const indicatorScore = this.specificData.metal * indicatorSegmentCount / TFDispenserConstants.metalMaxCapacity;

            for (let i = 0; i < indicatorSegmentCount; ++i) {
                let light = 0;
                if (indicatorScore > i + 0.5) {
                    light = 2;
                } else if (indicatorScore > i) {
                    light = 1;
                }

                this.indicatorSegments[i].setFrame(
                    this.withTeamName(
                        `tf_dispenser_indicator_${i === 0 || i === iscM1 ? "edge" : "mid"}_${light}`
                    )
                );
            }

            const { ids, additions, removals } = this.specificData;
            const total = additions + removals;

            for (let i = 0; i < additions; ++i) {
                this.targets.set(ids[i], [Date.now(), undefined]);
            }

            for (let i = additions; i < total; ++i) {
                const record = this.targets.get(ids[i]);

                if (record !== undefined) {
                    record[1] = Date.now();
                }
            }
        }
    }

    override update(): void {
        super.update();

        const gpxo = this.healBeamGraphicsOuter;
        const gpxi = this.healBeamGraphicsInner;

        if (this.dead && this.targets.size === 0) {
            gpxo.clear();
            gpxi.clear();
            return;
        }

        const now = Date.now();

        gpxo.clear()
            .beginPath();
        gpxi.clear()
            .beginPath();

        const p0x = 3.5;
        const p0y = 0;

        const p1x = p0x + 5;
        const p1y = p0y;

        const { lerp, max, clamp } = Numeric;
        const { abs, sign } = Math;

        const trailPoints: Vector[] = [];

        if (this.dead) {
            for (const [, times] of this.targets) {
                times[1] ??= now;
            }
        }

        for (const [id, times] of this.targets) {
            const obj = Game.objects.get(id);
            if (!obj?.isPlayer) {
                if (obj !== undefined) {
                    console.warn(`Non-player target found in dispenser target list (${ObjectCategory[obj.type]})`);
                }
                continue;
            }

            const start = times[0];
            let end = times[1];

            // sanity check
            if (Geometry.distanceSquared(obj.position, this.position) > TFDispenserConstants.dispenserRange ** 2) {
                if (times[1] === undefined) {
                    end = times[1] = now;
                }
            }

            const interpS = clamp((now - start) / beamAnimDuration, 0, 1);

            const interpE = end !== undefined ? clamp((now - end) / beamAnimDuration, 0, 1) : 0;
            if (interpE >= 1) {
                this.targets.delete(id);
                continue;
            }

            const absDiff = Vec.rotate(Vec.sub(obj.position, this.position), -this.rotation);
            const p3x = absDiff.x;
            const p3y = absDiff.y;

            const diffX = p3x - p0x;
            const diffY = p3y - p0y;

            const p2x = p0x + (
                diffX > 0
                    ? max(abs(diffX), 5)
                    : abs(diffY) < 4
                        ? 5 - 2.5 * (4 - abs(diffY))
                        : 5
            );
            const p2y = p0y + (
                diffX > 0
                    ? diffY
                    : (
                        abs(diffY) < 4
                            ? -diffX + 2 * (4 - abs(diffY))
                            : Numeric.max(-diffX, abs(diffY))
                    ) * (sign(diffY) || 1)
            );

            // cubic curve
            const getInterps = (
                p0x: number, p0y: number, // start point
                p1x: number, p1y: number, // control point 1
                p2x: number, p2y: number, // control point 2
                p3x: number, p3y: number, // end point
                interp: number            // interp factor
            // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
            ) => {
                // first-order lerps between the 4 points
                const i_01x = lerp(p0x, p1x, interp);
                const i_01y = lerp(p0y, p1y, interp);
                const i_12x = lerp(p1x, p2x, interp);
                const i_12y = lerp(p1y, p2y, interp);
                const i_23x = lerp(p2x, p3x, interp);
                const i_23y = lerp(p2y, p3y, interp);

                // second-order lerp between the 3 first-order lerp points
                const ii_02x = lerp(i_01x, i_12x, interp);
                const ii_02y = lerp(i_01y, i_12y, interp);
                const ii_13x = lerp(i_12x, i_23x, interp);
                const ii_13y = lerp(i_12y, i_23y, interp);

                // third-order lerp between the 2 second-order lerp points
                // this tells us where the curve's "head" is for this interp factor
                const iii_03x = lerp(ii_02x, ii_13x, interp);
                const iii_03y = lerp(ii_02y, ii_13y, interp);

                return {
                    // first-order lerps between the 4 points
                    i_01x, i_01y,
                    i_12x, i_12y,
                    i_23x, i_23y,

                    // second-order lerp between the 3 first-order lerp points
                    ii_02x, ii_02y,
                    ii_13x, ii_13y,

                    // third-order lerp between the 2 second-order lerp points
                    // this tells us where the curve's "head" is for this interp factor
                    iii_03x, iii_03y
                };
            };

            const {
                i_01x: si_s1x, i_01y: si_s1y,
                ii_02x: sii_02x, ii_02y: sii_02y,
                iii_03x: siii_03x, iii_03y: siii_03y
            } = getInterps(
                p0x, p0y,
                p1x, p1y,
                p2x, p2y,
                p3x, p3y,
                interpS
            );

            // the above is for the "head" of the trail, aka the part going towards
            // the player

            // below, we do math to figure out the "tail" of the trail, aka the
            // part originating from the dispenser
            // this is to achieve the effect of the trail "leaving" and "following"
            // the player when they leave the dispenser's range
            // when they're in the dispenser's range, the interp factor is 0, meaning
            // the tail is just at p0

            // notice that the structure is identical to above, except that instead
            // of interpolating from p0 -> p1 -> p2 -> p3, we're interpolating
            // from p0 -> si_01 -> sii_02 -> siii_03
            // to do this, we just have to change the definitions for the ei_* series
            // everything else (eii_* and eiii_) follows

            const {
                i_23x: ei_23x, i_23y: ei_23y,
                ii_13x: eii_13x, ii_13y: eii_13y,
                iii_03x: eiii_03x, iii_03y: eiii_03y
            } = getInterps(
                p0x, p0y,
                si_s1x, si_s1y,
                sii_02x, sii_02y,
                siii_03x, siii_03y,
                interpE
            );

            if (Math.random() <= particleSpawnChance) {
                const { iii_03x: particleX, iii_03y: particleY } = getInterps(
                    p0x, p0y,
                    p1x, p1y,
                    p2x, p2y,
                    p3x, p3y,
                    randomFloat(interpE, interpS)
                );

                trailPoints.push(Vec.rotate(Vec.create(particleX, particleY), this.rotation));
            }

            gpxo.moveTo(eiii_03x, eiii_03y)
                .bezierCurveTo(
                    eii_13x, eii_13y,
                    ei_23x, ei_23y,
                    siii_03x, siii_03y,
                    10
                );
            gpxi.moveTo(eiii_03x, eiii_03y)
                .bezierCurveTo(
                    eii_13x, eii_13y,
                    ei_23x, ei_23y,
                    siii_03x, siii_03y,
                    10
                );
        }

        if (
            trailPoints.length !== 0
            && now - this.lastParticleSpawn >= particleSpawnInterval
        ) {
            this.lastParticleSpawn = now;

            for (const vec of trailPoints) {
                ParticleManager.spawnParticle({
                    frames: "tf_heal_particle",
                    position: randomPointInsideCircle(
                        Vec.add(this.position, vec),
                        2
                    ),
                    tint: new Color({ h: this.tfTeam.hue, s: 90, l: 50 }).toNumber(),
                    lifetime: 600,
                    scale: {
                        start: 1.1,
                        end: 0.9
                    },
                    alpha: {
                        start: 0.9,
                        end: 0
                    },
                    rotation: 0,
                    speed: Vec.create(0, -4),
                    zIndex: ZIndexes.ObstaclesLayer3
                });
            }
        }

        gpxo.stroke();
        gpxi.stroke();
    }

    override updateDebugGraphics(): void {
        if (!DEBUG_CLIENT) return;

        super.updateDebugGraphics();

        DebugRenderer.addCircle(
            TFDispenserConstants.dispenserRange,
            this.position,
            "lime",
            this.specificData.enabled && !this.dead ? 1 : 0.5
        );
    }

    override destroy(): void {
        super.destroy();
        for (const segment of this.indicatorSegments ?? []) {
            segment.destroy();
        }

        this.targets.clear();
        this.healBeamGraphicsOuter.destroy();
        this.healBeamGraphicsInner.destroy();
    }
}
