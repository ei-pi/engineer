import { Layers, ObjectCategory, PlayerActions, ZIndexes } from "@common/constants";
import { MaterialSounds } from "@common/definitions/obstacles";
import { TFBuildings, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData, type TFBuildingNetData } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFDispenserConstants, TFSentryConstants, TFSentryState, TFTeleporterConstants, TFTeleporterState } from "@common/definitions/tf/tfConstants";
import { tfSentryBulletWrangled } from "@common/definitions/tf/tfEntities";
import { traceLine } from "@common/utils/gameHelpers";
import { CircleHitbox, GroupHitbox, HitboxType, PolygonHitbox, RectangleHitbox, type GroupHitboxChildren, type Hitbox } from "@common/utils/hitbox";
import { Angle, EaseFunctions, Geometry, Numeric, PI, π } from "@common/utils/math";
import type { Mutable, Timeout } from "@common/utils/misc";
import { DefinitionType } from "@common/utils/objectDefinitions";
import { pickRandomInArray, random, randomBoolean, randomFloat, randomPointInsideCircle, randomRotation, randomSign } from "@common/utils/random";
import { teamForIdx, TFTeam, withTeamName, type TFTeamObj } from "@common/utils/tfTeam";
import { tfBlockBullets } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import { OutlineFilter } from "pixi-filters";
import { Color, Graphics, GraphicsPath, type Filter } from "pixi.js";
import { GameConsole } from "../console/gameConsole";
import { Game } from "../game";
import { ParticleManager, type ParticleOptions } from "../managers/particleManager";
import { SoundManager, type GameSound } from "../managers/soundManager";
import { TFBuildingHUDManager } from "../managers/tf/tfBuildingHudManager";
import { TFPdaHUD } from "../managers/tf/tfPdaHudManager";
import { HITBOX_COLORS, PIXI_SCALE } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import type { Tween } from "../utils/tween";
import { explosion } from "./explosion";
import { BaseGameObject } from "./gameObject";
import type { Player } from "./player";
import type { TFBuildingAnimator } from "./tf/tfAnimator";
import { TFDispenserConstructor, TFDispenserUpgrader_01, TFDispenserUpgrader_12 } from "./tf/tfDispenserUpgrader";
import { TFSentryGatlingAdapter, TFSentryMiniAdapter, TFSentryRocketAdapter, TFSentrySingleAdapter, type TFSentryCommonAdapter } from "./tf/tfSentryAdapters";
import { TFSentryConstructor, TFSentryGatlingToRocketAdapter, TFSentrySingleToGatlingAdapter, TFSentryUpgradeAnimator } from "./tf/tfSentryAnimators";
import { TFTeleporterConstructor } from "./tf/tfTeleporterAnimator";

export type TFBuildingForType<Type extends TFBuildingType> = {
    [TFBuildingType.TeleEntrance]: TFTeleporterEntrance
    [TFBuildingType.TeleExit]: TFTeleporterExit
    [TFBuildingType.Sentry]: TFSentry
    [TFBuildingType.Dispenser]: TFDispenser
}[Type];

export class TFBuilding<Type extends TFBuildingType = TFBuildingType> extends BaseGameObject.derive(ObjectCategory.TFBuilding) {
    readonly image: SuroiSprite;
    readonly damageable = true;
    readonly fire: SuroiSprite;

    declare hitbox: Hitbox;
    definition!: TFBuildingDefinitionSpecific<Type>;
    level!: number;
    levelData!: TFBuildingLevelData<Type>;
    health!: number;
    specificData!: TFBuildingDataMap[Type];

    // from last update, used to resolve race conditions when doing wrench hit logic
    lastLevel!: number;
    lastHealth!: number;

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

    upgradeStart?: number;
    get upgrading(): boolean { return this.upgradeStart !== undefined; }
    get constructing(): boolean { return this.upgrading && this.level === 0; }

    upgradeTarget?: number;
    get redeploying(): boolean { return this.upgradeTarget !== undefined; }

    lastUpgradeUpdate?: [time: number, progress: number, length: number];

    ownerId = -2;
    get ownedByActivePlayer(): boolean { return this.ownerId === Game.activePlayerID; }

    teamId = -1;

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

    canInteract(player: Player): boolean {
        return !this.upgrading
            && !this.dead
            && !this.constructing
            && !player.downed
            && !player.dead
            && !player.tfPdaActive
            && !player.tfEurekaEffectTeleporting
            && !player.tfChargingShot
            && player.tfHauling === undefined
            && player.action.type === PlayerActions.None
            && this.ownerId === player.id;
    }

    override updateFromData(data: TFBuildingNetData<Type>, isNew: boolean): void {
        if (data.full !== undefined) {
            const full = data.full;

            if (isNew) {
                this.definition = data.definition;
                this.levelData = this.definition.levels[data.upgradeTarget ?? data.level];
            }

            this.ownerId = full.ownerId;
            this.teamId = full.teamId;

            this.position = full.position;
            this.container.position.copyFrom(toPixiCoords(this.position));
            this.hitbox = this.levelData.hitbox.transform(full.position);
            this.rotation = full.rotation;
            this.container.rotation = this.rotation;
            this.fire.rotation = -this.rotation;
            this.layer = full.layer;
            this.tfTeam = teamForIdx(full.tfTeamIdx);

            if (isNew) {
                if (Game.activePlayerID === -1 || Game.teamID === -1) {
                    // happens when this building is created on the same tick as the active player
                    // in such a scenario, the active player isn't registered on the client yet;
                    // thus the outline check fails

                    Game.addTimeout(() => { this.updateOutlineEffect(); });
                } else {
                    this.updateOutlineEffect();
                }
            }
        }

        this.upgradeTarget = data.upgradeTarget;

        if (data.definition !== this.definition) {
            console.warn(`TF Building id ${this.id} received a definition change request (${this.definition.idString} -> ${data.definition.idString})`);
        }

        const upgradeAnimProgress = data.upgradeAnimProgress;
        const upgrading = upgradeAnimProgress !== undefined;
        const constructing = upgrading && data.level === 0;

        if (upgrading) {
            const length = constructing ? this.definition.constructionTime : TFConstants.upgradeAnimTime;

            this.upgradeStart = Date.now() - upgradeAnimProgress * length;
            this.lastUpgradeUpdate = [Date.now(), upgradeAnimProgress, length];
        } else {
            this.upgradeStart = undefined;
            this.lastUpgradeUpdate = undefined;
        }

        this.lastLevel = this.level;
        if (this.level !== data.level) {
            this.level = data.level;
            this.levelData = this.definition.levels[data.level];

            if (this.levelData === undefined) {
                throw new RangeError(`Unknown level ${data.level} for TF building ${this.definition.idString}`);
            }
        }

        if (this.ownedByActivePlayer) {
            Game.activePlayerBuildings[this.definition.idString] = !data.dead;
            TFPdaHUD.updateIcons();
        }

        if (!this.dead && data.dead) {
            this.dead = true;
            this.deathTime = Date.now();
            this.container.filters = [];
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
                        defType: DefinitionType.Explosion,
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

        this.container.zIndex = this.dead
            ? ZIndexes.DeadObstacles
            : this.definition.zIndex ?? ZIndexes.ObstaclesLayer1;
        this.updateLayer();

        const health = data.health;
        const oldHealth = this.health;
        this.lastHealth = oldHealth;
        this.health = health * this.levelData.maxHealth;

        if (
            health < 0.5
            && !this.fire.visible
            && !this.dead
            && !(this.upgrading && this.level === 0) // initial construction
        ) {
            this.fire.setFrame(this.fireFrames[0]).setVisible(true).setZIndex(10);
            this._nextFireAnimTime = 0;
        }

        if (this.health > oldHealth && !this.upgrading) {
            ParticleManager.spawnParticle({
                frames: ["tf_heal_particle"],
                lifetime: random(2e3, 3e3),
                position: this.hitbox.randomPoint(),
                speed: Vec.create(0, -4),
                zIndex: ZIndexes.ObstaclesLayer5,
                layer: this.layer,
                rotation: 0,
                tint: new Color({ h: this.tfTeam.hue, s: 100, l: 50 }).toNumber(),
                scale: {
                    start: 1.5,
                    end: 1.2
                },
                alpha: {
                    start: 0.8,
                    end: 0.5
                }
            });
        }

        this.specificData = data.specificData;
    }

    updateOutlineEffect(): void {
        if (
            Game.teamMode
                ? Game.teamID === this.teamId
                : this.ownedByActivePlayer
        ) {
            this.container.filters = new OutlineFilter({
                color: new Color({ h: this.tfTeam.hue, s: 100, l: 50 }),
                alpha: this.ownedByActivePlayer ? 1 : 0.5
            });
        }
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

    override updateInterpolation(): void { /* noop */ }

    override updateDebugGraphics(): void {
        if (!DEBUG_CLIENT || !GameConsole.getBuiltInCVar("db_show_hitboxes_tf_buildings")) return;

        DebugRenderer.addHitbox(this.hitbox,
            this.definition.noCollisions || this.dead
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
            zIndex: Numeric.max((this.definition.zIndex ?? ZIndexes.ObstaclesLayer1) + 1, 4),
            lifetime: 600,
            layer: this.layer,
            scale: { start: 0.9, end: 0.2 },
            alpha: { start: 1, end: 0.65 },
            speed: Vec.fromPolar((angle + randomFloat(-0.3, 0.3)), randomFloat(2.5, 4.5))
        });
    }

    protected hitDidWork(player: Player): boolean {
        return (
            this.constructing // construction boosting
            || (
                !this.constructing
                && !this.redeploying // can't do anything while redeploying
                && !this.upgrading
                && (
                    player.tfHasMetal
                    && this.level < this.definition.levels.length - 1
                )
            )
            || ( // healing
                player.tfHasMetal
                && this.lastHealth < this.levelData.maxHealth
            )
        );
    }

    doWrenchHitEffect(position: Vector, angle: number, player: Player): void {
        this.hitSound?.stop();

        this.hitSound = SoundManager.play(
            this.hitDidWork(player) ? `tf_wrench_hit_${randomBoolean() ? "1" : "2"}` : "tf_wrench_dink",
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
            zIndex: Numeric.max((this.definition.zIndex ?? ZIndexes.ObstaclesLayer1) + 1, 4),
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

export abstract class TFTeleporter<TeleType extends TFBuildingType.TeleEntrance | TFBuildingType.TeleExit> extends TFBuilding<TeleType> {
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

    animator?: TFTeleporterConstructor<TeleType>;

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
                    .setVisible(!this.constructing)
                    .setAlpha(
                        Numeric.min(
                            2 * delta / TFTeleporterConstants.activationTime,
                            1
                        )
                    );

                glow.setVisible(!this.constructing)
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
        const oldUpgradeStatus = this.upgrading;
        super.updateFromData(data, isNew);

        if (this.dead) {
            this.image
                .setVisible(true)
                .setFrame(this.withTeamName("tf_tele_residue"));
        }

        const makeRingSprite = (): SuroiSprite => new SuroiSprite(this.withTeamName("tf_tele_ring")).setVisible(false);
        if (isNew) {
            this.glow = new SuroiSprite(this.withTeamName("tf_tele_glow")).setVisible(false);
            this.activate = new SuroiSprite(this.withTeamName("tf_tele_activate")).setAlpha(0);
            this.rings = Array.from({ length: this.tfTeleRingCount }, makeRingSprite);
        }

        if (
            isNew
            || this.level !== oldLevel
        ) {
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

        if (this.upgrading !== oldUpgradeStatus || this.level !== oldLevel) {
            const oldAnimator = this.animator;
            this.animator = this.constructing
                ? new TFTeleporterConstructor(this, oldAnimator, true)
                : undefined;

            if (this.upgrading) {
                this.glow.visible = false;
            }

            oldAnimator?.destroy();
        }

        if (this.lastUpgradeUpdate !== undefined && this.animator instanceof TFTeleporterConstructor) {
            this.animator.lastUpgradeUpdate = this.lastUpgradeUpdate;
        }
    }

    override destroy(): void {
        super.destroy();

        this.animator?.destroy();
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
        if (!this.constructing) {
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
        }

        if (this.ownedByActivePlayer) {
            TFBuildingHUDManager.teleEntranceHud.teleports.displayValue(data.specificData.teleportCount);
            TFBuildingHUDManager.teleEntranceHud.setRechargeState(this.state === TFTeleporterState.Recharging);
        }

        this.state = data.specificData.state;
    }

    override update(): void {
        super.update();
        super._updateRingAndGlow(false);

        if (this.ownedByActivePlayer) {
            const recharging = this.state === TFTeleporterState.Recharging && Game.activePlayer?.tfHauling !== this.definition;

            TFBuildingHUDManager.teleEntranceHud.setRechargeState(recharging);
            if (recharging) {
                // the reason this is done client-side is because the server doesn't really
                // keep track of recharge status as a numerical value; it just says "in x seconds, go to the 'active' state",
                // it doesn't say "ok i'm at 60% recharge state rn"
                // so it'd be a lot of mildly pointless work to get the server to send a decimal amount when we can just calculate that

                TFBuildingHUDManager.teleEntranceHud.recharge.displayValue((Date.now() - this.changeTime) / this.levelData.rechargeTime);
            }
        }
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

        if (!this.constructing) {
            if (!this.dead) {
                this.image.setFrame(this.withTeamName(this.specificData.hasOther ? "tf_tele_active" : "tf_tele_inactive"));
            }

            if (this.state !== data.specificData.state) {
                this.changeTime = Date.now();

                if (data.specificData.state === TFTeleporterState.Teleported) {
                    if (Math.random() < tfTeleBreadSpawnChance) {
                        this.spawnTeleporterBread();
                    }

                    this.spawnExitParticles();
                }
            }
        }
        this.state = data.specificData.state;
    }

    spawnExitParticles(): void {
        const origin = this.position;
        ParticleManager.spawnParticles(
            20,
            () => {
                const angle = randomRotation();
                const distFactor = Math.random();
                const distStart = Numeric.lerp(3.5, 6.5, distFactor);
                const deviation = randomFloat(2, 4) * π;

                return {
                    frames: "follow_trail",
                    position: Vec.add(origin, Vec.fromPolar(angle, distStart)),
                    zIndex: ZIndexes.Players + 1,
                    lifetime: 3e3,
                    tint: new Color({ h: this.tfTeam.hue + random(0, 20), s: random(70, 90), l: random(50, 80) }).toNumber(),
                    layer: this.layer,
                    onUpdate: (part, interp) => {
                        part.position = Vec.add(
                            origin,
                            Vec.fromPolar(
                                angle + deviation * (interp ** 0.5),
                                Numeric.lerp(1, 1.5, interp) * distStart
                            )
                        );
                    },
                    speed: Vec.create(0, 0),
                    alpha: {
                        start: 1,
                        end: 0,
                        ease: EaseFunctions.circOut
                    },
                    scale: {
                        start: Numeric.lerp(0.9, 0.4, distFactor),
                        end: Numeric.lerp(0.5, 0.2, distFactor)
                    }
                };
            }
        );
    }

    spawnTeleporterBread(): void {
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

    override update(): void {
        super.update();
        super._updateRingAndGlow(true);
    }
}

export class TFSentry extends TFBuilding<TFBuildingType.Sentry> {
    _adapter!: TFSentryCommonAdapter;

    state = TFSentryState.Idle;
    changeTime = 0;

    wranglerShield!: SuroiSprite;
    wranglerLaser!: SuroiSprite;
    wranglerSpot!: SuroiSprite;

    delayedWranglerLaser = false;
    wranglerShieldFadeOut?: Tween<SuroiSprite>;

    lastAmmo = 0;
    lastRocket: number | undefined = 0;

    rescueRangerBolts: Array<
        readonly [
            angle: number,
            tilt: number,
            distance: number,
            SuroiSprite
        ]
    > = [];

    // only cache/use hitboxes for every hundredth of a radian, which is 0.57°
    private static readonly rrHitboxCache: Record<"mini" | 0 | 1 | 2, Record<number, Hitbox | undefined>> = {
        mini: {},
        0: {},
        1: {},
        2: {}
    };

    private static getRRHitbox(level: keyof typeof TFSentry["rrHitboxCache"], rotation: number): Hitbox {
        const index = Math.round(rotation * 100);
        const collection = TFSentry.rrHitboxCache[level];

        if (collection[index] === undefined) {
            const sentryDef = TFBuildings.fromString(TFBuildingType.Sentry);
            const levelData = level === "mini"
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                ? sentryDef.mini!
                : sentryDef.levels[level];

            collection[index] = this.rotateHitbox(levelData.rrHitbox, index / 100);
        }

        return collection[index];
    }

    private static rotateHitbox(hitbox: Hitbox, rotation: number): Hitbox {
        switch (hitbox.type) {
            case HitboxType.Circle: {
                return new CircleHitbox(hitbox.radius, Vec.rotate(hitbox.position, rotation));
            }
            case HitboxType.Rect: {
                const points = [
                    Vec.create(hitbox.min.x, hitbox.min.y),
                    Vec.create(hitbox.max.x, hitbox.min.y),
                    Vec.create(hitbox.max.x, hitbox.max.y),
                    Vec.create(hitbox.min.x, hitbox.max.y)
                ];

                for (const pt of points) {
                    const n = Vec.rotate(pt, rotation);
                    pt.x = n.x;
                    pt.y = n.y;
                }

                return new PolygonHitbox(points);
            }
            case HitboxType.Group: {
                return new GroupHitbox(
                    ...hitbox.hitboxes.map(h => this.rotateHitbox(h, rotation) as GroupHitboxChildren)
                );
            }
            case HitboxType.Polygon: {
                const points = hitbox.points.map(Vec.clone);

                for (const pt of points) {
                    const n = Vec.rotate(pt, rotation);
                    pt.x = n.x;
                    pt.y = n.y;
                }

                return new PolygonHitbox(points);
            }
        }
    }

    transformRRHitbox(rotation: number): Hitbox {
        const selfPos = this.position;
        const hitbox = TFSentry.getRRHitbox(
            this.specificData.isMini ? "mini" : this.level as 0 | 1 | 2,
            rotation
        );

        return hitbox.transform(selfPos);
    }

    determineClosestPointOnRRHitbox(position: Vector, direction: Vector): Vector {
        const rrHitbox = this.transformRRHitbox(this.rotation + this.specificData.angle);

        // backtrack, because rr hitboxes sometimes overflow the 'real' hitboxes,
        // meaning that by the time we hit the real hitbox, we're already inside an rr hitbox,
        // meaning the line intersection won't work correctly
        const start = Vec.add(position, Vec.scale(direction, -10));
        const end = Vec.add(position, Vec.scale(direction, 10));

        return rrHitbox.intersectsLine(start, end)?.point ?? position;
    }

    addRescueRangerBolt(position: Vector, sprite: SuroiSprite): void {
        const diffY = position.y - this.position.y;
        const diffX = position.x - this.position.x;
        sprite.scale = 1;
        sprite.zIndex = ZIndexes.Players + 0.1;

        this.rescueRangerBolts.push([
            Math.atan2(diffY, diffX) - this.specificData.angle,
            sprite.rotation - this.specificData.angle,
            Math.sqrt(diffY ** 2 + diffX ** 2),
            sprite
        ]);
    }

    protected updateRescueRangerBolts(): void {
        const rescueRangerBolts = this.rescueRangerBolts;
        const boltCount = rescueRangerBolts.length;
        for (let i = 0; i < boltCount; ++i) {
            const [angle, tilt, distance, bolt] = rescueRangerBolts[i];

            bolt.position = toPixiCoords(Vec.add(this.position, Vec.fromPolar(angle + this.specificData.angle, distance)));
            bolt.rotation = this.specificData.angle + tilt;
        }
    }

    destroyRescueRangerBolts(): void {
        for (const [, , , bolt] of this.rescueRangerBolts) {
            bolt.destroy();
        }
        this.rescueRangerBolts.length = 0;
    }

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

        this.wranglerShield = new SuroiSprite();
        this.wranglerLaser = new SuroiSprite();
        this.wranglerSpot = new SuroiSprite();

        this.wranglerShield
            .setScale(3)
            .setVisible(false);

        this.wranglerLaser
            .setAnchor(Vec.create(0, 0.5))
            .setVisible(false);

        this.wranglerSpot
            .setVisible(false);

        this.containers.push(this.wranglerShield, this.wranglerLaser, this.wranglerSpot);

        this.rescueRangerBolts = [];
    }

    override updateFromData(data: TFBuildingNetData<TFBuildingType.Sentry>, isNew: boolean): void {
        const oldLevel = this.level;
        const oldUpgradeStatus = this.upgrading;
        const oldState = this.specificData?.state;
        const wasWrangled = this.specificData?.isWrangled ?? false;

        if (this.specificData !== undefined) {
            this.lastAmmo = this.specificData.ammo;
            this.lastRocket = this.specificData.rockets;
        }

        super.updateFromData(data, isNew);

        const isMini = data.specificData.isMini;
        this.container.scale = isMini ? 0.75 : 1;

        if (isMini) {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            this.levelData = this.definition.mini!;
            this.hitbox = this.levelData.hitbox.transform(this.position);
        }

        if (this.dead) {
            this.image
                .setFrame(this.withTeamName(
                    isMini
                        ? "tf_mini_sentry_residue"
                        : `tf_sentry_${data.upgradeTarget ?? this.level}_residue`
                ));

            this._adapter?.onDeath();
            this.destroyRescueRangerBolts();
            this.killWranglerFX();
        } else if (!this.upgrading) {
            this.image
                .setFrame(
                    isMini
                        ? "tf_mini_sentry_base"
                        : `tf_sentry_${this.level}_base`
                );
        }

        if (isNew) {
            this.wranglerShield
                .setFrame(this.withTeamName("tf_wrangler_shield"))
                .position = Vec.scale(this.position, PIXI_SCALE);

            this.wranglerLaser
                .setFrame(this.withTeamName("tf_wrangler_laser"))
                .setVPos(Vec.scale(Vec.add(this.position, this.levelData.laserSpot), PIXI_SCALE));

            this.wranglerSpot
                .setFrame(this.withTeamName("tf_wrangler_spot"));
        }

        if (
            isNew
            || this.level !== oldLevel
            || this.upgrading !== oldUpgradeStatus
        ) {
            const oldAdapter: TFSentryCommonAdapter | undefined = this._adapter;

            if (isMini) {
                if (this.upgrading) {
                    this._adapter = new TFSentryConstructor(this, oldAdapter, true, true);
                } else {
                    this._adapter = new TFSentryMiniAdapter(this, oldAdapter, true);
                }
            } else {
                switch (this.level) {
                    case 0: {
                        if (this.upgrading) {
                            this._adapter = new TFSentryConstructor(this, oldAdapter, true);
                        } else {
                            this._adapter = new TFSentrySingleAdapter(this, oldAdapter, true);
                        }
                        break;
                    }
                    case 1: {
                        if (this.upgrading) {
                            this._adapter = new TFSentrySingleToGatlingAdapter(this, oldAdapter, true);
                        } else {
                            this._adapter = new TFSentryGatlingAdapter(this, oldAdapter, true);
                        }
                        break;
                    }
                    case 2: {
                        if (this.upgrading) {
                            this._adapter = new TFSentryGatlingToRocketAdapter(this, oldAdapter, true);
                        } else {
                            this._adapter = new TFSentryRocketAdapter(this, oldAdapter, true);
                        }
                        break;
                    }
                    default: {
                        throw new Error(`No known adapter for TF Sentry level ${this.level}`);
                    }
                }
            }

            if (this.delayedWranglerLaser) {
                this.delayedWranglerLaser = false;
                this.wranglerLaser.visible = true;
                this.wranglerSpot.visible = true;
            }

            if (oldAdapter === undefined) {
                this.updateOutlineEffect();
            } else {
                oldAdapter.destroy();
            }
            const bodyContainer = this._adapter.bodyContainer;
            bodyContainer.addChild(this.fire);
            bodyContainer.zIndex = ZIndexes.ObstaclesLayer3;
            this.updateLayer(true);

            this.wranglerShield.zIndex = bodyContainer.zIndex + 1;
            this.wranglerLaser.zIndex = bodyContainer.zIndex + 1;
            this.wranglerSpot.zIndex = bodyContainer.zIndex + 1;

            bodyContainer.filters = this.container.filters as Filter[];
        }

        if (this.lastUpgradeUpdate !== undefined && this._adapter instanceof TFSentryUpgradeAnimator) {
            this._adapter.lastUpgradeUpdate = this.lastUpgradeUpdate;
        }

        const adapter = this._adapter;
        const noMovementSmoothing = !GameConsole.getBuiltInCVar("cv_movement_smoothing");

        adapter.rotation = this.specificData.angle + this.container.rotation;
        if (noMovementSmoothing || isNew) adapter.bodyContainer.rotation = adapter.rotation;

        const isWrangled = this.specificData.isWrangled;
        if (
            this.specificData.state === TFSentryState.Targeting
            && (oldState === TFSentryState.Idle || isNew)
            && !isWrangled
        ) {
            this.playSound(
                this.specificData.targetId === Game.activePlayerID ? "sentry_detection_client" : "sentry_detection",
                {
                    falloff: 0.2,
                    maxRange: 300
                }
            );
        } else if (this.specificData.doBeep) {
            this.playSound(
                `sentry_beep_${this.specificData.isMini ? "mini" : this.level}`,
                {
                    falloff: 0.4,
                    maxRange: Numeric.remap(this.level, 0, 2, 200, 300)
                }
            );
        }

        this.fire.setRotation(-adapter.bodyContainer.rotation);

        if (!this.specificData.activeWranglerShield) {
            this.killWranglerFX();
        }

        if (isWrangled !== wasWrangled) {
            if (isWrangled) {
                this.startWrangle();
            } else {
                this.endWrangle();
            }
        }

        if (this.state !== data.specificData.state) {
            this.changeTime = Date.now();
        }
        this.state = data.specificData.state;

        adapter.update();
        this._aimLaser();

        for (const anim of data.specificData.animations ?? []) {
            adapter.playAnimation(anim);
        }
    }

    override update(): void {
        super.update();
        this.updateRescueRangerBolts();
    }

    override updateOutlineEffect(): void {
        super.updateOutlineEffect();

        if (this._adapter !== undefined) {
            this._adapter.bodyContainer.filters = this.container.filters as Filter[];
        }
    }

    protected hitDidWork(player: Player): boolean {
        return (
            this.constructing // construction boosting
            || (
                !this.constructing
                && !this.redeploying // can't do anything while redeploying
                && (
                    !this.specificData.isMini
                    && player.tfHasMetal
                    && (
                        this.upgrading // upgrading
                            ? this.lastLevel < this.definition.levels.length - 1
                            : this.level < this.definition.levels.length - 1
                    )
                )
            )
            || (
                player.tfHasMetal
                && (
                    ( // healing
                        this.lastHealth < this.levelData.maxHealth
                    )
                    || ( // sentry ammo
                        this.lastAmmo < 1
                    )
                    || ( // sentry rockets
                        this.levelData.rockets !== undefined
                        && (this.lastRocket ?? Infinity) < 1
                    )
                )
            )
        );
    }

    protected _aimLaser(): void {
        if (this.specificData.aimPoint === undefined) return;

        const laserOrigin = Vec.add(
            this.position,
            Vec.rotate(this.levelData.laserSpot, this.specificData.angle + this.rotation)
        );
        const aimPoint = this.specificData.aimPoint;

        const laserPoint = traceLine(
            Game.grid,
            laserOrigin,
            aimPoint,
            tfBlockBullets(this, false, true),
            this.layer,
            Layers.Adjacent
        )?.position ?? aimPoint;

        Vec.scaleInPlace(laserOrigin, PIXI_SCALE);
        Vec.scaleInPlace(laserPoint, PIXI_SCALE);

        this.wranglerLaser.position = laserOrigin;

        this.wranglerLaser.scale.x = Geometry.distance(
            laserOrigin,
            laserPoint
        ) / 100;

        this.wranglerLaser.rotation = Math.atan2(
            laserPoint.y - laserOrigin.y,
            laserPoint.x - laserOrigin.x
        );

        this.wranglerSpot.position = laserPoint;
    }

    startWrangle(): void {
        this.wranglerShield.visible = true;
        this.wranglerShield.alpha = 1;
        this.wranglerShieldFadeOut?.kill();
        this.wranglerShieldFadeOut = undefined;
        this.delayedWranglerLaser = this.upgrading;
        this.wranglerLaser.visible = !this.delayedWranglerLaser;
        this.wranglerSpot.visible = !this.delayedWranglerLaser;
    }

    endWrangle(): void {
        this.wranglerShieldFadeOut = Game.addTween({
            target: this.wranglerShield,
            to: { alpha: 0 },
            ease: EaseFunctions.circIn,
            duration: TFSentryConstants.wranglerDisableTime,
            onComplete: () => {
                this.killWranglerFX();
            }
        });
        this.delayedWranglerLaser = false;
        this.wranglerLaser.visible = false;
        this.wranglerSpot.visible = false;
    }

    killWranglerFX(): void {
        this.wranglerShieldFadeOut?.kill();
        this.wranglerShieldFadeOut = undefined;
        this.wranglerShield.alpha = 1;
        this.wranglerShield.visible = false;
        this.wranglerLaser.visible = false;
        this.wranglerSpot.visible = false;
    }

    override updateInterpolation(): void {
        this.updateContainerRotation();
    }

    override updateContainerRotation(): void {
        this._adapter.updateContainerRotation();
        this.updateRescueRangerBolts();
    }

    override updateDebugGraphics(): void {
        if (!DEBUG_CLIENT || !GameConsole.getBuiltInCVar("db_show_hitboxes_tf_buildings")) return;

        super.updateDebugGraphics();

        if (this.dead) return;

        const range = this.specificData.activeWranglerShield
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

        DebugRenderer.addHitbox(this.transformRRHitbox(this.rotation + this.specificData.angle), 0x33ffff);

        this._adapter.updateDebugGraphics();
    }

    override destroy(): void {
        super.destroy();

        this._adapter.destroy();

        this.wranglerShieldFadeOut?.kill();
        this.wranglerShieldFadeOut = undefined;

        this.wranglerShield.destroy();
        this.wranglerLaser.destroy();
        this.wranglerSpot.destroy();

        this.destroyRescueRangerBolts();
    }
}

const indicatorSegmentCount = 4;
const iscM1 = indicatorSegmentCount - 1;
const segmentWidth = 30;
const beamAnimDuration = 500;

const particleSpawnInterval = 300;
const particleSpawnChance = 0.8;

export class TFDispenser extends TFBuilding<TFBuildingType.Dispenser> {
    indicatorSegments!: SuroiSprite[];
    healBeamGraphicsOuter!: Graphics;
    healBeamGraphicsInner!: Graphics;
    targets!: Map<number, [number, number | undefined]>;
    //            ^^^^^^   ^^^^^^  ^^^^^^
    //         object id   started   ended

    lastParticleSpawn!: number;

    upgrader?: TFBuildingAnimator<TFBuildingType.Dispenser>;

    protected override onInit(): void {
        this.targets = new Map();

        this.healBeamGraphicsOuter = new Graphics();
        this.healBeamGraphicsOuter.zIndex = ZIndexes.Players - 2;
        this.healBeamGraphicsOuter.scale = PIXI_SCALE;

        this.healBeamGraphicsInner = new Graphics();
        this.healBeamGraphicsInner.zIndex = ZIndexes.Players - 1;
        this.healBeamGraphicsInner.scale = PIXI_SCALE;

        this.lastParticleSpawn = 0;
    }

    override updateFromData(data: TFBuildingNetData<TFBuildingType.Dispenser>, isNew: boolean): void {
        const oldLevel = this.level;
        const oldUpgradeStatus = this.upgrading;
        super.updateFromData(data, isNew);

        if (data.full !== undefined) {
            const orientation = this.rotation;
            // directly set rotation without interp, because the old value is incorrect
            this._rotation = this._oldRotation = -Angle.orientationToRotation(orientation);

            // rotate the hitbox if necessary
            if ((orientation & 1) !== 0) {
                const prototype = this.levelData.hitbox;
                const width = prototype.max.x - prototype.min.x;
                const height = prototype.max.y - prototype.min.y;

                this.hitbox = RectangleHitbox.fromRect(height, width, this.position);
            }

            this.healBeamGraphicsOuter.rotation = this.rotation;
            this.healBeamGraphicsInner.rotation = this.rotation;
            this.container.rotation = this.rotation;
            this.fire.rotation = -this.rotation;
        }

        if (this.dead) {
            this.image
                .setVisible(true)
                .setFrame(this.withTeamName(`tf_dispenser_${data.upgradeTarget ?? this.level}_residue`));

            this.fire.visible = false;

            for (const segment of this.indicatorSegments ?? []) {
                segment.visible = false;
            }

            this.upgrader?.destroy();
        } else {
            if (
                isNew
                || this.level !== oldLevel
                || this.upgrading !== oldUpgradeStatus
            ) {
                this.upgrader?.destroy();

                if (this.upgrading) {
                    switch (this.level) {
                        case 0: {
                            this.upgrader = new TFDispenserConstructor(this);
                            break;
                        }
                        case 1: {
                            this.upgrader = new TFDispenserUpgrader_01(this);
                            break;
                        }
                        case 2: {
                            this.upgrader = new TFDispenserUpgrader_12(this);
                            break;
                        }
                        default: {
                            throw new Error(`No upgrader to Dispenser level ${this.level} exists`);
                        }
                    }
                }
            }

            if (this.lastUpgradeUpdate !== undefined && this.upgrader !== undefined) {
                this.upgrader.lastUpgradeUpdate = this.lastUpgradeUpdate;
            }

            if (isNew) {
                this.indicatorSegments = Array.from(
                    { length: indicatorSegmentCount },
                    (_, i) => {
                        const sprt = new SuroiSprite();

                        sprt.setFrame(this.withTeamName(`tf_dispenser_indicator_${i === 0 || i === iscM1 ? "edge" : "mid"}_0`))
                            .setPos(33.08, segmentWidth * (i - iscM1 / 2))
                            .setVisible(!this.upgrading || this.level > 0)
                            .setAngle(i === iscM1 ? 180 : 0);

                        return sprt;
                    }
                );

                this.container.addChild(...this.indicatorSegments);
                this.containers.push(this.healBeamGraphicsOuter, this.healBeamGraphicsInner);
                this.updateLayer(true);

                this.healBeamGraphicsOuter.position.copyFrom(this.container.position);
                this.healBeamGraphicsInner.position.copyFrom(this.container.position);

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

            const complete = !this.upgrading;
            if (complete || this.level > 0) {
                if (complete) {
                    this.image
                        .setFrame(this.withTeamName(`tf_dispenser_${this.level}`));

                    for (const segment of this.indicatorSegments) {
                        segment.visible = true;
                    }
                }

                const alignX = {
                    [TFTeam.RED.imgSuffix]: -2.41,
                    [TFTeam.BLU.imgSuffix]: -0.73,
                    [TFTeam.FFA.imgSuffix]: 1.32
                };

                this.image
                    .setPos(alignX[this.tfTeam.imgSuffix], -5.9);
            }

            const metalRatio = this.specificData.metal / TFDispenserConstants.metalMaxCapacity;
            const indicatorScore = metalRatio * indicatorSegmentCount;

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

        const p0x = 0;
        const p0y = 3.5;

        const p1x = p0x;
        const p1y = p0y + 5;

        const { lerp, max, clamp } = Numeric;
        const { abs, sign } = Math;

        const trailPoints: Vector[] = [];

        if (this.dead) {
            for (const [, times] of this.targets) {
                times[1] ??= now;
            }
        }

        const doParticleSpawn = now - this.lastParticleSpawn >= particleSpawnInterval;
        for (const [id, times] of this.targets) {
            const obj = Game.grid.pool.get(id);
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
                diffY > 0
                    ? diffX
                    : (
                        abs(diffX) < 4
                            ? -diffY + 2 * (4 - abs(diffX))
                            : Numeric.max(-diffY, abs(diffX))
                    ) * (sign(diffX) || 1)
            );
            const p2y = p0y + (
                diffY > 0
                    ? max(abs(diffY), 5)
                    : abs(diffX) < 4
                        ? 5 - 2.5 * (4 - abs(diffX))
                        : 5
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

            if (
                doParticleSpawn
                && Math.random() <= particleSpawnChance
            ) {
                const { iii_03x: particleX, iii_03y: particleY } = getInterps(
                    p0x, p0y,
                    p1x, p1y,
                    p2x, p2y,
                    p3x, p3y,
                    randomFloat(interpE, interpS)
                );

                trailPoints.push(Vec.rotate(Vec.create(particleX, particleY), this.rotation));
            }

            const beam = new GraphicsPath()
                .moveTo(eiii_03x, eiii_03y)
                .bezierCurveTo(
                    eii_13x, eii_13y,
                    ei_23x, ei_23y,
                    siii_03x, siii_03y,
                    10
                );

            gpxo.path(beam);
            gpxi.path(beam);
        }

        if (
            trailPoints.length !== 0
            && doParticleSpawn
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
        if (!DEBUG_CLIENT || !GameConsole.getBuiltInCVar("db_show_hitboxes_tf_buildings")) return;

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

        this.upgrader?.destroy();
        this.targets.clear();
        this.healBeamGraphicsOuter.destroy();
        this.healBeamGraphicsInner.destroy();
    }
}
