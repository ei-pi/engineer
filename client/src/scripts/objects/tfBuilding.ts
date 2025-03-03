import { ObjectCategory, ZIndexes } from "@common/constants";
import { MaterialSounds } from "@common/definitions/obstacles";
import { TFBuildings, TFBuildingType, TFSentryAnimation, tfSentryBulletWrangled, TFSentryConstants, TFSentryState, TFTeleporterConstants, TFTeleporterState, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData, type TFBuildingNetData } from "@common/definitions/tfBuildings";
import { type Hitbox } from "@common/utils/hitbox";
import { getEffectiveZIndex } from "@common/utils/layer";
import { EaseFunctions, Geometry, Numeric, PI } from "@common/utils/math";
import type { Timeout } from "@common/utils/misc";
import { pickRandomInArray, random, randomBoolean, randomFloat, randomPointInsideCircle, randomRotation, randomSign } from "@common/utils/random";
import { teamForIdx, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { Container } from "pixi.js";
import { Game } from "../game";
import { CameraManager } from "../managers/cameraManager";
import { ParticleManager } from "../managers/particleManager";
import { SoundManager, type GameSound } from "../managers/soundManager";
import { HITBOX_COLORS, PIXI_SCALE } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import type { Tween } from "../utils/tween";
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
    [TFBuildingType.Sentry]: {
        state: TFSentryState
        changeTime: number
    }
}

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

        let target: typeof TFTeleporterEntrance | typeof TFTeleporterExit | typeof TFSentry;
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
            this.image.setVisible(false);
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
        for (const ring of this.clientSpecData.rings) {
            ring.destroy();
        }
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
                changeTime: Date.now()
            };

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
                    this.clientSpecData.indicator.rotation = Math.atan2(diff.y, diff.x) - this.container.rotation;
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
                changeTime: Date.now()
            };

            this.container.addChild(
                this.clientSpecData.glow,
                this.clientSpecData.activate,
                ...this.clientSpecData.rings
            );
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

class TFSentry extends TFBuilding<TFBuildingType.Sentry> {
    private readonly _adapter!: TFSentryCommonAdapter;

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
        super.updateFromData(data, isNew);

        if (this.dead) {
            this.image
                .setVisible(true)
                .setFrame(this.withTeamName(`tf_sentry_${this.level}_residue`));
            this.fire
                .setVisible(false);

            this._adapter?.onDeath();
        } else {
            this.image
                .setFrame(this.withTeamName(`tf_sentry_${this.level}_base`));
        }

        if (isNew) {
            switch (this.level) {
                case 0: {
                    // @ts-expect-error init code
                    this._adapter = new TFSentrySingleAdapter(this);
                    break;
                }
                case 1: {
                    // @ts-expect-error init code
                    this._adapter = new TFSentryGatlingAdapter(this);
                    break;
                }
                case 2: {
                    // @ts-expect-error init code
                    this._adapter = new TFSentryRocketAdapter(this);
                    break;
                }
                default: {
                    throw new Error(`No known adapter for TF Sentry level ${this.level}`);
                }
            }

            this._adapter.updateZIndex(this.doOverlay());
            this._adapter.bodyContainer.addChild(this.fire);

            this.clientSpecData = {
                state: data.specificData.state,
                changeTime: Date.now()
            };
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

        if (this.clientSpecData.state !== data.specificData.state) {
            this.clientSpecData.changeTime = Date.now();
        }
        this.clientSpecData.state = data.specificData.state;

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

    constructor(
        readonly owner: TFSentry
    ) {
        this.body = new SuroiSprite(
            withTeamName(`tf_sentry_${this.owner.level}_body`, this.owner.tfTeam)
        ).setZIndex(2);

        this.wranglerShield = new SuroiSprite(
            withTeamName("tf_wrangler_shield", this.owner.tfTeam)
        ).setZIndex(5).setVisible(false);

        this.wranglerLaser = new SuroiSprite(
            withTeamName("tf_wrangler_laser", this.owner.tfTeam)
        ).setAnchor(Vec.create(0, 0.5))
            .setVPos(Vec.scale(this.owner.levelData.laserSpot, PIXI_SCALE))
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
        if (this.owner.clientSpecData.state === TFSentryState.Disabled) {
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
        );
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

    readonly anims: {
        muzzleFlash?: Tween<SuroiSprite>
        muzzleRecoil?: Tween<SuroiSprite>
    } = {};

    constructor(
        owner: TFSentry
    ) {
        super(owner);

        this.owner.image.setPos(-13.98, 0);
        this.body.setPivot(Vec.create(44.61, 0));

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
        this.body.setPivot(Vec.create(44.61, 0));
    }

    protected playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        if (isAlt) {
            console.warn("Alt fire animation dispatched to Single adapter");
        }

        const recoilAmount = 5;
        const sentry = this.owner;
        const duration = (sentry.levelData.fireDelay * (this.owner.specificData.wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1)) / 2;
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

            const initial = sentry.levelData.spawnLocation.x * PIXI_SCALE;
            muzzleFlash.x = initial;
            muzzleFlash.y = (isAlt ? -1 : 1) * sentry.levelData.spawnLocation.y * PIXI_SCALE;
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
                        Vec.rotate(sentry.levelData.spawnLocation, sentry.specificData.angle + sentry.rotation)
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

class TFSentryGatlingAdapter extends TFSentryCommonAdapter {
    barrelLhs: SuroiSprite;
    barrelRhs: SuroiSprite;
    beltLhs: SuroiSprite;
    beltRhs: SuroiSprite;
    muzzleFlashLhs: SuroiSprite;
    muzzleFlashRhs: SuroiSprite;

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
        this.body.setPivot(Vec.create(66.45, 0));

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
        this.body.setPivot(Vec.create(66.45, 0));
    }

    protected playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        const sentry = this.owner;
        const duration = sentry.levelData.fireDelay * (this.owner.specificData.wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1);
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

            const initial = sentry.levelData.spawnLocation.x * PIXI_SCALE;
            muzzleFlash.x = initial;
            muzzleFlash.y = (isAlt ? -1 : 1) * sentry.levelData.spawnLocation.y * PIXI_SCALE;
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
            const spawnLocationLhs = Vec.clone(sentry.levelData.spawnLocation);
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
        this.body.setPivot(Vec.create(55.57, 0));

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
        this.body.setPivot(Vec.create(55.57, 0));
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(-53.74, 4.77);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        const sentry = this.owner;
        const rockets = sentry.levelData.rockets;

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
