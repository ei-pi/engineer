import type { Layer } from "@common/constants";
import { AnimationType, GameConstants, InputActions, ObjectCategory, PlayerActions, SpectateActions, ZIndexes } from "@common/constants";
import type { EmoteDefinition } from "@common/definitions/emotes";
import { Ammos } from "@common/definitions/items/ammos";
import type { ArmorDefinition } from "@common/definitions/items/armors";
import type { BackpackDefinition } from "@common/definitions/items/backpacks";
import type { GunDefinition, SingleGunNarrowing } from "@common/definitions/items/guns";
import { HealType, type HealingItemDefinition } from "@common/definitions/items/healingItems";
import { DEFAULT_HAND_RIGGING, type MeleeDefinition } from "@common/definitions/items/melees";
import { PerkData, PerkIds } from "@common/definitions/items/perks";
import { Skins, type SkinDefinition } from "@common/definitions/items/skins";
import { Loots, type WeaponDefinition } from "@common/definitions/loots";
import { MaterialSounds, type ObstacleDefinition } from "@common/definitions/obstacles";
import { StatusFXIds } from "@common/definitions/statusFX";
import type { TFBuildingDefinition } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFDispenserConstants, TFSentryConstants } from "@common/definitions/tf/tfConstants";
import { SpectatePacket } from "@common/packets/spectatePacket";
import type { Orientation } from "@common/typings";
import { CircleHitbox } from "@common/utils/hitbox";
import { adjacentOrEquivLayer } from "@common/utils/layer";
import { Angle, EaseFunctions, Geometry, HALF_PI, Numeric, π } from "@common/utils/math";
import { removeFrom, type Timeout } from "@common/utils/misc";
import { DefinitionType, type ReferenceTo } from "@common/utils/objectDefinitions";
import type { ObjectsNetData } from "@common/utils/objectsSerializations";
import { random, randomBoolean, randomFloat, randomPointInsideCircle, randomRotation, randomSign, randomVector } from "@common/utils/random";
import { FloorNames, FloorTypes } from "@common/utils/terrain";
import { areFriendlyTeams, teamForIdx, TFTeam, withTeamName, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import $ from "jquery";
import { AdvancedBloomFilter, BloomFilter } from "pixi-filters";
import type { ObservablePoint } from "pixi.js";
import { Color, Container, Graphics, Text, type ColorSource, type Filter } from "pixi.js";
import { GameConsole } from "../console/gameConsole";
import { Game } from "../game";
import { CameraManager } from "../managers/cameraManager";
import { InputManager } from "../managers/inputManager";
import { MapManager } from "../managers/mapManager";
import type { Particle, ParticleEmitter, ParticleOptions } from "../managers/particleManager";
import { ParticleManager } from "../managers/particleManager";
import { ClientPerkManager, ClientStatusFxManager } from "../managers/schemaManagers";
import { SoundManager, type GameSound } from "../managers/soundManager";
import { TFBuildingHUDManager } from "../managers/tf/tfBuildingHudManager";
import { TFPdaHUD } from "../managers/tf/tfPdaHudManager";
import { UIManager } from "../managers/uiManager";
import { BULLET_WHIZ_SCALE, DIFF_LAYER_HITBOX_OPACITY, HITBOX_COLORS, PIXI_SCALE, TEAMMATE_COLORS, UI_DEBUG_MODE } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite, toPixiCoords } from "../utils/pixi";
import { getTranslatedString } from "../utils/translations/translations";
import type { TranslationKeys } from "../utils/translations/typings";
import type { Tween } from "../utils/tween";
import type { Building } from "./building";
import { BaseGameObject } from "./gameObject";
import { Loot } from "./loot";
import type { Obstacle } from "./obstacle";
import type { Projectile } from "./projectile";
import { type TFBuilding } from "./tfBuilding";

const tfCritEffectColors: Record<string, ColorSource> = {};
const tfMiniCritEffectColors: Record<string, ColorSource> = {};

export class Player extends BaseGameObject.derive(ObjectCategory.Player) {
    teamID!: number;

    activeItem: WeaponDefinition = Loots.fromString("fists");

    // for common code
    get activeItemDefinition(): WeaponDefinition {
        return this.activeItem;
    }

    private _meleeSoundTimeoutID?: number;

    meleeStopSound?: GameSound;
    meleeAttackCounter = 0;

    bushID?: number;

    backEquippedMelee?: MeleeDefinition;

    private activeDisguise?: ObstacleDefinition;
    halloweenThrowableSkin = false;

    infected = false;

    private _oldItem = this.activeItem;

    equipment: {
        helmet?: ArmorDefinition
        vest?: ArmorDefinition
        backpack: BackpackDefinition
    } = {
        backpack: Loots.fromString("bag")
    };

    distTraveled = 0;

    get isActivePlayer(): boolean {
        return this.id === Game.activePlayerID;
    }

    footstepSound?: GameSound;
    actionSound?: GameSound;

    action = {
        type: PlayerActions.None,
        item: undefined as undefined | HealingItemDefinition
    };

    animation = AnimationType.None;
    animationChangeTime = 0;

    damageable = true;

    hideEquipment = false;

    downed = false;
    beingRevived = false;
    bleedEffectInterval?: number;

    private _skin: ReferenceTo<SkinDefinition> = "";

    readonly images: {
        aimTrail?: Graphics
        readonly vest: SuroiSprite
        readonly body: SuroiSprite
        readonly leftFist: SuroiSprite
        readonly rightFist: SuroiSprite
        leftLeg?: SuroiSprite
        rightLeg?: SuroiSprite
        tfBlueprint?: SuroiSprite
        tfPlacementHelper?: SuroiSprite
        tfWireframe?: SuroiSprite
        tfYoinkTracer?: SuroiSprite
        tfBuildingClearance?: Graphics
        readonly backpack: SuroiSprite
        readonly helmet: SuroiSprite
        readonly weapon: SuroiSprite
        readonly altWeapon: SuroiSprite
        readonly muzzleFlash: SuroiSprite
        readonly waterOverlay: SuroiSprite
        readonly blood: Container
        readonly backMeleeSprite: SuroiSprite
        disguiseSprite?: SuroiSprite
    };

    readonly emote: {
        image: SuroiSprite
        background: SuroiSprite
        container: Container
    };

    teammateName?: {
        text: Text
        badge?: SuroiSprite
        container: Container
    };

    readonly tfMarkedForDeathEffect: {
        readonly container: Container
        readonly image: SuroiSprite
    };

    healingParticlesEmitter: ParticleEmitter;

    tfMiniCritBoosted = false;
    tfMarkedForDeath = false;

    tfYoinkVanishTimer?: Tween<SuroiSprite>;

    tfHasMetal = false;

    tfOnFire = false;
    protected _tfFireParticlesEmitter?: ParticleEmitter;
    get tfFireParticlesEmitter(): ParticleEmitter {
        return this._tfFireParticlesEmitter ??= ParticleManager.addEmitter({
            delay: {
                min: 100,
                max: 400
            },
            active: false,
            spawnOptions: () => ({
                frames: `fire_${random(1, 6)}`,
                position: randomPointInsideCircle(this.position, 2.25),
                lifetime: random(800, 2000),
                zIndex: ZIndexes.Players,
                layer: this.layer,
                rotation: 0,
                alpha: {
                    start: 1,
                    end: 0
                },
                scale: 0.5,
                speed: this._oldPosition === undefined
                    ? Vec.create(0, 0)
                    : Vec.scale(
                        Vec.sub(this.position, this._oldPosition),
                        (1e3 / Game.serverDt) / 10
                    )
            })
        });
    }

    tfCritBoosted = false;
    protected _tfCritParticlesEmitter?: ParticleEmitter;
    get tfCritParticlesEmitter(): ParticleEmitter {
        return this._tfCritParticlesEmitter ??= ParticleManager.addEmitter({
            delay: {
                min: 200,
                max: 400
            },
            active: false,
            spawnOptions: () => {
                const rotation = randomRotation();

                const isGun = this.activeItemDefinition.defType === DefinitionType.Gun;
                return {
                    frames: `crit_${random(0, 1)}`,
                    position: Vec.add(
                        this.position,
                        Vec.rotate(
                            Vec.create(
                                randomFloat(
                                    0,
                                    isGun
                                        ? this.activeItemDefinition.length
                                        : 3
                                ),
                                randomFloat(-1.5, 1.5) + (isGun ? this.activeItemDefinition.bulletOffset ?? 0 : 0)
                            ),
                            this.rotation
                        )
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
                        start: randomFloat(0.5, 1),
                        end: randomFloat(0, 0.5)
                    },
                    scale: {
                        start: randomFloat(1.05, 1.95),
                        end: randomFloat(0.75, 2.25)
                    },
                    speed: randomPointInsideCircle(Vec.create(0, 0), 0.5)
                };
            }
        });
    }

    protected _tfChargeShotEffect?: ParticleEmitter;
    get tfChargeShotEffect(): ParticleEmitter {
        if (this._tfChargeShotEffect === undefined) {
            const emitter = ParticleManager.addEmitter({
                active: false,
                delay: 250,
                spawnOptions: () => {
                    const rotation = randomRotation();
                    const isGun = this.activeItemDefinition.defType === DefinitionType.Gun;

                    return {
                        frames: ["crit_0", "crit_1"],
                        lifetime: 1e3,
                        speed: randomPointInsideCircle(Vec.create(0, 0), 0.5),
                        position: Vec.add(
                            this.position,
                            Vec.rotate(
                                Vec.create(
                                    isGun
                                        ? this.activeItemDefinition.length
                                        : 0,
                                    randomFloat(-1.5, 1.5) + (isGun ? this.activeItemDefinition.bulletOffset ?? 0 : 0)
                                ),
                                this.rotation
                            )
                        ),
                        zIndex: ZIndexes.Players + 1,
                        tint: new Color({ h: this.tfTeam.hue, s: 50, l: random(50, 70) }).toNumber(),
                        rotation: {
                            start: rotation,
                            end: rotation + randomSign() * randomFloat(0.4, 1)
                        },
                        scale: {
                            start: 2.5,
                            end: 0.5
                        },
                        layer: this.layer
                    };
                }
            });

            this._tfChargeShotEffect = emitter;
        }

        return this._tfChargeShotEffect;
    }

    tfChargingShot = false;

    tfSpeedBoosted = false;

    protected _tfSbTrailPoints: Vector[] = [];
    protected _tfSbLastTrailHead = Vec.create(0, 0);
    protected _tfSbTrailOffsets: Vector[] = [];
    protected _tfSbTrailLength = 15;

    protected _tfSbTrailTick = 0;
    protected _tfSpeedBoostEffect?: Graphics;
    get tfSpeedBoostEffect(): Graphics {
        if (this._tfSpeedBoostEffect === undefined) {
            const gphx = new Graphics();
            gphx.scale = PIXI_SCALE;
            gphx.moveTo(this.position.x, this.position.y);
            gphx.strokeStyle = { color: 0xCCCCCC, alpha: 0.3, width: 2 / PIXI_SCALE };
            gphx.zIndex = ZIndexes.Players - 1;
            CameraManager.addObject(gphx);

            this._tfSpeedBoostEffect = gphx;
        }

        return this._tfSpeedBoostEffect;
    }

    protected _tfTeleFxManager = (() => {
        const This = this;
        let trail: ParticleEmitter | undefined;
        let shimmer: ParticleEmitter | undefined;
        let active = false;

        let stopTimeout: Timeout | undefined;

        return {
            get _trail(): ParticleEmitter | undefined { return trail; },
            get trail(): ParticleEmitter {
                return trail ??= ParticleManager.addEmitter({
                    active: false,
                    delay: 100,
                    spawnOptions: () => ({
                        frames: "ripple_particle",
                        position: This.position,
                        zIndex: This.container.zIndex - 1,
                        lifetime: 1000,
                        tint: new Color({ h: This.tfTeam.hue + random(0, 10), s: 80, l: 70 }).toNumber(),
                        layer: This.layer,
                        speed: Vec.create(0, 0),
                        alpha: {
                            start: 0.6,
                            end: 0
                        },
                        scale: {
                            start: randomFloat(1.05, 1.15),
                            end: randomFloat(2.15, 2.25)
                        }
                    })
                });
            },
            get _shimmer(): ParticleEmitter | undefined { return shimmer; },
            get shimmer(): ParticleEmitter {
                return shimmer ??= ParticleManager.addEmitter({
                    active: false,
                    delay: 50,
                    spawnOptions: () => ({
                        frames: "follow_trail",
                        position: randomPointInsideCircle(This.position, 3),
                        zIndex: This.container.zIndex + 1,
                        lifetime: 1000,
                        tint: new Color({ h: This.tfTeam.hue + random(0, 30), s: random(60, 90), l: random(50, 90) }).toNumber(),
                        layer: This.layer,
                        speed: Vec.create(0, 0),
                        alpha: {
                            start: 0.8,
                            end: 0
                        },
                        scale: {
                            start: randomFloat(0.9, 0.95),
                            end: randomFloat(0.5, 0.55)
                        }
                    })
                });
            },
            get active(): boolean { return active; },
            set active(b: boolean) {
                if (active === b) return;
                active = b;

                stopTimeout?.kill();
                if (active) {
                    this.trail.active = true;
                    this.shimmer.active = true;
                } else {
                    stopTimeout = Game.addTimeout(() => this.stop(), 7e3);
                }
            },
            stop(): void {
                stopTimeout?.kill();
                stopTimeout = undefined;
                if (trail !== undefined) {
                    trail.active = false;
                }
                if (shimmer !== undefined) {
                    shimmer.active = false;
                }
            },
            destroy(): void {
                stopTimeout?.kill();
                stopTimeout = undefined;
                trail?.destroy();
                trail = undefined;
                shimmer?.destroy();
                shimmer = undefined;
            }
        };
    })();

    tfEurekaEffectTeleporting = false;

    protected _tfEurekaEffectAnimManager = (() => {
        const This = this;
        let active = false;
        let bloomFilter: AdvancedBloomFilter | undefined;

        let stopTimeout: Timeout | undefined;

        let weaponImage: SuroiSprite | undefined;
        let savedFilters: Filter[] | undefined;

        let startTime: number | undefined;

        return {
            get _bloomFilter() { return bloomFilter; },
            get bloomFilter() {
                return bloomFilter ??= new AdvancedBloomFilter({ brightness: 1 });
            },

            get active(): boolean { return active; },
            set active(b: boolean) {
                if (active === b) return;
                active = b;

                stopTimeout?.kill();
                if (active) {
                    weaponImage ??= This.images.weapon;
                    const current = weaponImage.filters;

                    // yes, despite what the typings say, this can be either null or undefined
                    if (current) {
                        savedFilters = [current].flat();
                    }

                    weaponImage.filters = this.bloomFilter;
                    startTime = Date.now();
                    stopTimeout = Game.addTimeout(() => this.stop(), TFConstants.eurekaEffectTeleportAnimTime);

                    const origin = Vec.clone(This.position);
                    ParticleManager.spawnParticles(
                        20,
                        () => {
                            const angle = randomRotation();
                            const distFactor = Math.random();
                            const distStart = Numeric.lerp(0.1, 2, distFactor);
                            const distDeviation = randomFloat(2, 6);
                            const deviation = randomFloat(1, 5) * π;

                            const traveledDist = distStart * distDeviation * deviation;

                            const end = Vec.add(
                                origin,
                                Vec.fromPolar(
                                    angle + deviation,
                                    distDeviation * distStart
                                )
                            );

                            return {
                                frames: "follow_trail",
                                position: Vec.add(origin, Vec.fromPolar(angle, distStart)),
                                zIndex: ZIndexes.ObstaclesLayer4,
                                lifetime: TFConstants.eurekaEffectTeleportAnimTime * 2,
                                tint: new Color({ h: This.tfTeam.hue, s: random(80, 100), l: random(50, 70) }).toNumber(),
                                layer: This.layer,
                                onUpdate: (part, interp) => {
                                    if (interp < 0.5) {
                                        // circular motion (orbit around player)
                                        interp *= 2;

                                        part.position = Vec.add(
                                            origin,
                                            Vec.fromPolar(
                                                angle + deviation * (interp ** 2),
                                                Numeric.lerp(1, distDeviation, interp ** 2) * distStart
                                            )
                                        );

                                        part.alpha = interp * 0.8;
                                    } else {
                                        // linear motion (follow tangent path)
                                        interp = 2 * (interp - 0.5);
                                        part.alpha = 0.8 * (1 - interp);

                                        part.position = Vec.add(
                                            end,
                                            Vec.fromPolar(
                                                angle + deviation + HALF_PI,
                                                traveledDist * interp
                                            )
                                        );
                                    }
                                },
                                speed: Vec.create(0, 0),
                                alpha: 0,
                                scale: {
                                    start: Numeric.lerp(0.9, 0.4, distFactor),
                                    end: Numeric.lerp(0.5, 0.2, distFactor)
                                }
                            };
                        }
                    );

                    for (let i = 0; i < 5; ++i) {
                        ParticleManager.spawnParticle({
                            frames: withTeamName("tf_tele_ring", This.tfTeam),
                            position: origin,
                            zIndex: ZIndexes.ObstaclesLayer2,
                            lifetime: TFConstants.eurekaEffectTeleportAnimTime,
                            layer: This.layer,
                            speed: Vec.create(0, 0),
                            alpha: {
                                start: 0,
                                end: 1
                            },
                            scale: {
                                start: 1 + 0.5 * i,
                                end: 0.5 + 0.05 * i
                            }
                        });
                    }
                } else {
                    this.stop();
                }
            },
            update(): void {
                if (!active || startTime === undefined || bloomFilter === undefined || weaponImage === undefined) return;

                const interp = (Date.now() - startTime) / TFConstants.eurekaEffectTeleportAnimTime;

                if (interp < 0.5) {
                    bloomFilter.brightness = Numeric.lerp(1, 3, interp * 2);
                } else if (interp < 0.9) {
                    bloomFilter.brightness = 3;
                } else {
                    bloomFilter.brightness = Numeric.remap(interp, 0.9, 1, 3, 6);
                }
            },
            stop(): void {
                stopTimeout?.kill();
                stopTimeout = undefined;
                active = false;

                if (weaponImage !== undefined) {
                    weaponImage.filters = savedFilters;

                    if (savedFilters !== undefined) {
                        savedFilters.length = 0;
                        savedFilters = undefined;
                    }
                }
            },
            destroy(): void {
                stopTimeout?.kill();
                stopTimeout = undefined;
                bloomFilter?.destroy();
                bloomFilter = undefined;
                weaponImage = undefined;

                if (savedFilters !== undefined) {
                    savedFilters.length = 0;
                    savedFilters = undefined;
                }
            }
        };
    })();

    readonly anims: {
        emote?: Tween<ObservablePoint>
        emoteHide?: Tween<ObservablePoint>

        leftFist?: Tween<SuroiSprite>
        rightFist?: Tween<SuroiSprite>
        leftLeg?: Tween<SuroiSprite>
        rightLeg?: Tween<SuroiSprite>
        weapon?: Tween<SuroiSprite>
        pin?: Tween<SuroiSprite>
        muzzleFlashFade?: Tween<SuroiSprite>
        muzzleFlashRecoil?: Tween<SuroiSprite>
        waterOverlay?: Tween<SuroiSprite>
    } = {};

    private _emoteHideTimeout?: Timeout;

    distSinceLastFootstep = 0;

    helmetLevel = NaN;
    vestLevel = NaN;
    backpackLevel = NaN;

    declare hitbox: CircleHitbox;

    private readonly _bulletWhizHitbox = new CircleHitbox(GameConstants.player.radius * BULLET_WHIZ_SCALE);
    get bulletWhizHitbox(): CircleHitbox { return this._bulletWhizHitbox; }

    floorType: FloorNames = FloorNames.Grass;

    sizeMod = 1;

    tfTeam: TFTeamObj = TFTeam.FFA;

    tfIsHauling = false;
    tfMovingBuilding?: number;
    tfHauling?: TFBuildingDefinition;
    tfHaulingMini?: boolean;
    tfPlacementOrientation: Orientation = 0;
    tfPlacementValid?: boolean;

    tfBuildPdaActive = false;
    tfDestroyPdaActive = false;

    get tfPdaActive(): boolean { return this.tfBuildPdaActive || this.tfDestroyPdaActive; }

    constructor(id: number, data: ObjectsNetData[ObjectCategory.Player]) {
        super(id);

        this.hitbox = new CircleHitbox(GameConstants.player.radius);

        this.images = {
            vest: new SuroiSprite().setVisible(false),
            body: new SuroiSprite(),
            leftFist: new SuroiSprite(),
            rightFist: new SuroiSprite(),
            backpack: new SuroiSprite().setVisible(false).setPos(-35, 0).setZIndex(-1),
            helmet: new SuroiSprite().setVisible(false).setPos(-8, 0).setZIndex(6),
            weapon: new SuroiSprite().setZIndex(3),
            altWeapon: new SuroiSprite().setZIndex(3),
            muzzleFlash: new SuroiSprite("muzzle_flash").setVisible(false).setZIndex(7).setAnchor(Vec.create(0, 0.5)),
            waterOverlay: new SuroiSprite("water_overlay").setVisible(false).setTint(Game.colors.water),
            blood: new Container(),
            backMeleeSprite: new SuroiSprite()
        };

        if (Game.teamMode) {
            const createLegImage = (): SuroiSprite => new SuroiSprite().setPos(-35, 26).setZIndex(-1).setScale(1.5, 0.8);
            this.images.leftLeg = createLegImage();
            this.images.rightLeg = createLegImage();
        }

        if (InputManager.isMobile && this.isActivePlayer) {
            const aimTrail = this.images.aimTrail = new Graphics();
            for (let i = 0; i < 100; i++) {
                aimTrail.circle((i * 50) + 20, 0, 8).fill({ color: 0xffffff, alpha: 0.35 });
            }
            aimTrail.alpha = 0;
            this.container.addChild(aimTrail);
        }

        this.container.addChild(
            this.images.vest,
            this.images.body,
            this.images.leftFist,
            this.images.rightFist,
            ...(Game.teamMode ? [this.images.leftLeg, this.images.rightLeg] as readonly SuroiSprite[] : []),
            this.images.backpack,
            this.images.helmet,
            this.images.weapon,
            this.images.altWeapon,
            this.images.muzzleFlash,
            this.images.waterOverlay,
            this.images.blood,
            this.images.backMeleeSprite
        );

        this.container.zIndex = ZIndexes.Players;

        let tfMarkedForDeathEffect: this["tfMarkedForDeathEffect"];
        this.tfMarkedForDeathEffect = tfMarkedForDeathEffect = {
            image: new SuroiSprite("tf_marked_for_death").setPos(0, 0),
            container: new Container()
        };
        tfMarkedForDeathEffect.container.addChild(this.tfMarkedForDeathEffect.image);
        tfMarkedForDeathEffect.container.zIndex = ZIndexes.Emotes;
        tfMarkedForDeathEffect.container.visible = false;

        const emote = this.emote = {
            background: new SuroiSprite("emote_background").setPos(0, 0),
            image: new SuroiSprite().setPos(0, 0),
            container: new Container()
        };

        emote.container.addChild(emote.background, emote.image);
        emote.container.zIndex = ZIndexes.Emotes;
        emote.container.visible = false;
        this.containers.push(emote.container, this.tfMarkedForDeathEffect.container);

        this.updateFistsPosition(false);
        this.updateWeapon();

        this.healingParticlesEmitter = ParticleManager.addEmitter({
            delay: 350,
            active: false,
            spawnOptions: () => {
                let frame = "";
                if (this.action.item?.defType === DefinitionType.HealingItem) {
                    if (this.action.item.healType === HealType.Special) {
                        frame = this.action.item.idString.toLowerCase();
                    } else { frame = HealType[this.action.item.healType].toLowerCase(); }
                }

                return {
                    frames: `${frame}_particle`,
                    position: this.hitbox.randomPoint(),
                    lifetime: 1000,
                    zIndex: ZIndexes.Players,
                    layer: this.layer,
                    rotation: 0,
                    alpha: {
                        start: 1,
                        end: 0
                    },
                    scale: {
                        start: 1,
                        end: 1.5
                    },
                    speed: Vec.create(randomFloat(-1, 1), -3)
                };
            }
        });

        this.images.body.eventMode = "static";
        this.images.body.on("pointerdown", (): void => {
            if (!Game.spectating || Game.activePlayerID === this.id) return;
            Game.sendPacket(
                SpectatePacket.create({
                    spectateAction: SpectateActions.SpectateSpecific,
                    playerID: this.id
                })
            );
        });

        this.updateFromData(data, true);
    }

    override updateContainerPosition(): void {
        super.updateContainerPosition();

        if (this.destroyed) return;

        this.emote.container.position = Vec.addComponent(this.container.position, 0, -175);
        this.tfMarkedForDeathEffect.container.position = Vec.addComponent(this.container.position, 0, -80);
        this.images.tfPlacementHelper?.setVPos(
            Vec.scale(
                Vec.add(
                    Vec.scale(this.container.position, 1 / PIXI_SCALE),
                    Vec.fromPolar(this.container.rotation, TFConstants.placementOffset)
                ),
                PIXI_SCALE
            )
        );

        if (this.teammateName) {
            this.teammateName.container.position = Vec.addComponent(this.container.position, 0, 95);
        }
    }

    override updateContainerRotation(): void {
        super.updateContainerRotation();

        if (this.destroyed) return;

        this.images.tfPlacementHelper
            ?.setVPos(
                Vec.scale(
                    Vec.add(
                        Vec.scale(this.container.position, 1 / PIXI_SCALE),
                        Vec.fromPolar(this.container.rotation, TFConstants.placementOffset)
                    ),
                    PIXI_SCALE
                )
            );
    }

    _lastUpdate = Date.now();
    override update(): void {
        const now = Date.now();

        if (this.tfSpeedBoosted && !this.dead) {
            const gphx = this.tfSpeedBoostEffect;

            gphx.clear();

            this._tfSbTrailTick += now - this._lastUpdate;
            const updateTrailLength = this._tfSbTrailTick >= 40;
            if (updateTrailLength) {
                this._tfSbTrailTick -= 40;

                if (Vec.equals(this._tfSbLastTrailHead, this.position)) {
                    this._tfSbTrailLength = Numeric.max(0, this._tfSbTrailLength - 1);
                } else {
                    this._tfSbTrailLength = Numeric.min(15, this._tfSbTrailLength + 1);
                    this._tfSbLastTrailHead = this.position;
                }
            }

            const trailPts = this._tfSbTrailPoints;
            // prevent identical copies of the same point from needlessly taking up space
            if (!Vec.equals(trailPts[0], this.position)) {
                trailPts.unshift(this.position);
            }

            const pointCount = trailPts.length;
            const maxTrailLength = this._tfSbTrailLength;
            const trailCount = this._tfSbTrailOffsets.length;

            if (maxTrailLength > 0 && trailCount > 0) {
                let length = 0;
                let last = trailPts[0];

                for (let i = 1; i < pointCount; ++i) {
                    const point = trailPts[i];
                    length += Geometry.distance(last, point);
                    if (length > maxTrailLength) {
                        trailPts.splice(i + 1, Infinity);
                        break;
                    }

                    last = point;
                }

                const splicedLength = trailPts.length;
                for (
                    const trail of this._tfSbTrailOffsets.map(
                        offset => trailPts.map(pt => Vec.add(pt, offset))
                    )
                ) {
                    gphx.moveTo(trail[0].x, trail[0].y);
                    for (let i = 1; i < splicedLength; ++i) {
                        const point = trail[i];
                        gphx.lineTo(point.x, point.y);
                    }
                }

                gphx.stroke();
            }
            gphx.visible = true;
        } else if (this._tfSpeedBoostEffect !== undefined) {
            this._tfSpeedBoostEffect.visible = false;
            this._tfSbTrailTick = 0;
            this._tfSbTrailPoints.length = 0;
            this._tfSbTrailOffsets.length = 0;
        }

        this._tfEurekaEffectAnimManager.update();

        this._lastUpdate = now;
    }

    override updateInterpolation(): void {
        this.updateContainerPosition();
        if (!this.isActivePlayer || !GameConsole.getBuiltInCVar("cv_responsive_rotation") || Game.spectating) {
            this.updateContainerRotation();
        }
    }

    spawnCasingParticles(filterBy: "fire" | "reload", altFire = false): void {
        const weaponDef = this.activeItem as GunDefinition;
        const reference = this._getItemReference() as SingleGunNarrowing;
        const initialRotation = this.rotation + Math.PI / 2;
        const casings = (reference.casingParticles?.filter(c => (c.on ?? "fire") === filterBy) ?? []) as NonNullable<SingleGunNarrowing["casingParticles"]>;

        if (casings?.length === 0 || reference.casingParticles === undefined) return;

        for (const casingSpec of casings) {
            const position = Vec.scale(casingSpec.position, this.sizeMod);
            if (weaponDef.isDual) {
                position.y = (altFire ? -1 : 1) * (position.y + weaponDef.leftRightOffset);
            }

            const spawnCasings = (): void => {
                const casingVelX = casingSpec.velocity?.x;
                const casingVelY = casingSpec.velocity?.y;

                ParticleManager.spawnParticles(
                    casingSpec.count ?? 1,
                    () => {
                        const spinAmount = randomFloat(Math.PI / 2, Math.PI);
                        const displacement = Vec.scale(
                            randomVector(
                                casingVelX?.min ?? 2,
                                casingVelX?.max ?? -5,
                                casingVelY?.min ?? 10,
                                casingVelY?.max ?? 15
                            ), this.sizeMod
                        );

                        if (casingVelX?.randomSign) {
                            displacement.x *= randomSign();
                        }

                        if (casingVelY?.randomSign) {
                            displacement.y *= randomSign();
                        }

                        return {
                            frames: casingSpec.frame ?? Ammos.fromString(weaponDef.ammoType).defaultCasingFrame ?? "",
                            zIndex: ZIndexes.Players,
                            position: Vec.add(this.position, Vec.rotate(position, this.rotation)),
                            lifetime: 400,
                            layer: this.layer,
                            scale: {
                                start: 0.8 * this.sizeMod,
                                end: 0.4 * this.sizeMod
                            },
                            alpha: {
                                start: 1,
                                end: 0,
                                ease: EaseFunctions.sexticIn
                            },
                            rotation: {
                                start: initialRotation,
                                end: initialRotation + (
                                    Math.sign(displacement.y) || (randomSign() * randomFloat(0, 0.3))
                                //  ^^^^^^^^^ make casings spin clockwise or counterclockwise
                                //            depending on which way they're flying
                                ) * spinAmount
                            },
                            speed: Vec.rotate(
                                Vec.addComponent(
                                    displacement,
                                    -(spinAmount / 4),
                                    0
                                ),
                                this.rotation
                            )
                        } satisfies ParticleOptions;
                    }
                );
            };

            if (!casingSpec.ejectionDelay) {
                spawnCasings();
            } else {
                const reference = weaponDef.idString;
                this.addTimeout(
                    () => {
                        if (reference !== this.activeItem.idString) return;

                        spawnCasings();
                    },
                    casingSpec.ejectionDelay
                );
            }
        }
    }

    override updateFromData(data: ObjectsNetData[ObjectCategory.Player], isNew = false): void {
        // Position and rotation
        const oldPosition = Vec.clone(this.position);
        this.position = data.position;
        this.hitbox.position = this.position;
        this._bulletWhizHitbox.position = this.position;

        if (data.statusFx !== undefined) {
            ClientStatusFxManager.overwrite(data.statusFx);

            this.tfMiniCritBoosted = ClientStatusFxManager.hasItem(StatusFXIds.TFMiniCritBoosted);
            this.tfCritBoosted = ClientStatusFxManager.hasItem(StatusFXIds.TFCritBoosted) || ClientStatusFxManager.hasItem(StatusFXIds.TFRevengeCrits);
            const wasSb = this.tfSpeedBoosted;
            this.tfSpeedBoosted = ClientStatusFxManager.hasItem(StatusFXIds.TFSpeedBoost);

            if (!wasSb && this.tfSpeedBoosted) {
                this._tfSbTrailLength = 15;
                this._tfSbTrailPoints.length = 0;
                this._tfSbTrailPoints[0] = this.position;
                this._tfSbTrailOffsets = Array.from({ length: 5 }, () => randomPointInsideCircle(Vec.create(0, 0), GameConstants.player.radius));
                this._tfSbLastTrailHead = this.position;
            }

            if (this.tfCritBoosted && !this.dead) {
                this.tfCritParticlesEmitter.active = !this.tfPdaActive && this.tfHauling === undefined;
            } else if (this._tfCritParticlesEmitter !== undefined) {
                this._tfCritParticlesEmitter.active = false;
            }

            this.tfMarkedForDeath = ClientStatusFxManager.hasItem(StatusFXIds.TFMarkedForDeath);
            this.tfOnFire = ClientStatusFxManager.hasItem(StatusFXIds.TFOnFire);
        }

        if (data.tfDoBleedTick) {
            this.hitEffect(randomPointInsideCircle(this.position, 1), randomRotation(), "bleed");
        }

        if (data.doHitEffect !== undefined) {
            this.hitEffect(
                randomPointInsideCircle(this.position, 1),
                randomRotation(),
                data.doHitEffect === 0 ? "bleed" : undefined,
                ({ 0: undefined, 1: "mini" as const, 2: "crit" as const })[data.doHitEffect]
            );
        }

        if (this.tfOnFire && !this.dead) {
            this.tfFireParticlesEmitter.active = true;
        } else if (this._tfFireParticlesEmitter !== undefined) {
            this._tfFireParticlesEmitter.active = false;
        }

        this.tfMarkedForDeathEffect.container.visible = this.tfMarkedForDeath;

        this.rotation = data.rotation;

        const noMovementSmoothing = !GameConsole.getBuiltInCVar("cv_movement_smoothing");

        if (
            isNew
            || data.forceRotation
            || (
                noMovementSmoothing
                && !(this.isActivePlayer && GameConsole.getBuiltInCVar("cv_responsive_rotation"))
            )
        ) {
            this.container.rotation = this.rotation;
        }

        if (this.isActivePlayer) {
            SoundManager.position = this.position;
            MapManager.setPosition(this.position);

            if (noMovementSmoothing) CameraManager.position = toPixiCoords(this.position);

            if (GameConsole.getBuiltInCVar("pf_show_pos")) {
                UIManager.ui.debugPos.text(
                    `X: ${this.position.x.toFixed(2)} Y: ${this.position.y.toFixed(2)} Z: ${this.layer}`
                );
            }
        }

        const floorType = MapManager.terrain.getFloor(this.position, this.layer);
        if (floorType !== this.floorType) {
            const doOverlay = FloorTypes[floorType].overlay;
            if (doOverlay) {
                this.images.waterOverlay.setVisible(true);
            }

            this.anims.waterOverlay?.kill();
            this.anims.waterOverlay = Game.addTween({
                target: this.images.waterOverlay,
                to: { alpha: doOverlay ? 1 : 0 },
                duration: 200,
                onComplete: () => {
                    this.anims.waterOverlay = undefined;
                    if (!doOverlay) {
                        this.images.waterOverlay.setVisible(false);
                    }
                }
            });
        }
        this.floorType = floorType;

        if (!isNew) {
            const dist = Geometry.distance(oldPosition, this.position);
            this.distSinceLastFootstep += dist;
            this.distTraveled += dist;

            if (this.distTraveled > 8 && this.downed) {
                this.playAnimation(AnimationType.Downed);

                this.distTraveled = 0;
            }

            if (this.distSinceLastFootstep > 10) {
                this.footstepSound = this.playSound(
                    `${this.floorType}_step_${random(1, 2)}`,
                    {
                        falloff: 0.6,
                        maxRange: 48
                    }
                );

                this.distSinceLastFootstep = 0;

                if (FloorTypes[floorType].particles) {
                    const options = {
                        frames: "ripple_particle",
                        zIndex: ZIndexes.BuildingsFloor + 0.9,
                        position: this.hitbox.randomPoint(),
                        lifetime: 1000,
                        layer: this.layer,
                        speed: Vec.create(0, 0)
                    };

                    // outer
                    ParticleManager.spawnParticle({
                        ...options,
                        scale: {
                            start: randomFloat(0.45, 0.55),
                            end: randomFloat(2.95, 3.05)
                        },
                        alpha: {
                            start: randomFloat(0.55, 0.65),
                            end: 0
                        }
                    });

                    // inner
                    ParticleManager.spawnParticle({
                        ...options,
                        scale: {
                            start: randomFloat(0.15, 0.35),
                            end: randomFloat(1.45, 1.55)
                        },
                        alpha: {
                            start: randomFloat(0.25, 0.35),
                            end: 0
                        }
                    });
                }
            }
        }

        if (isNew || !GameConsole.getBuiltInCVar("cv_movement_smoothing")) {
            this.container.position.copyFrom(toPixiCoords(this.position));
            this.emote.container.position.copyFrom(Vec.add(toPixiCoords(this.position), Vec.create(0, -175)));
            this.teammateName?.container.position.copyFrom(Vec.add(toPixiCoords(this.position), Vec.create(0, 95)));

            this.images.tfPlacementHelper?.setVPos(
                Vec.scale(
                    Vec.add(
                        this.position,
                        Vec.fromPolar(this.rotation, TFConstants.placementOffset)
                    ),
                    PIXI_SCALE
                )
            );
        }

        if (data.animation !== undefined) {
            this.animation = data.animation;
            this.animationChangeTime = Date.now();
            this.playAnimation(data.animation);
        }

        if (data.full) {
            const {
                full: {
                    layer,
                    dead,
                    downed,
                    beingRevived,
                    teamID,
                    invulnerable,
                    activeItem,
                    sizeMod,
                    skin,
                    helmet,
                    vest,
                    backpack,
                    halloweenThrowableSkin,
                    activeDisguise,
                    infected,
                    backEquippedMelee,
                    tfTeamIdx,
                    tfIsHauling,
                    tfMovingBuildingLevel: tfMovingBuilding,
                    tfChargingShot,
                    tfBuildPdaActive,
                    tfDestroyPdaActive
                }
            } = data;

            const layerChanged = layer !== this.layer;
            let oldLayer: Layer | undefined;
            if (layerChanged) {
                oldLayer = this.layer;
                this.layer = layer;
                if (!this.isActivePlayer || isNew) this.updateLayer();
            }

            if (this.isActivePlayer && (layerChanged || isNew)) {
                Game.updateLayer(layer, isNew, oldLayer);
            }

            const wasActive = this._tfChargeShotEffect?.active ?? false;
            this.tfChargingShot = tfChargingShot;
            this.tfChargeShotEffect.active = tfChargingShot;
            if (wasActive && !tfChargingShot) {
                ParticleManager.spawnParticles(10, () => {
                    const rotation = randomRotation();
                    const isGun = this.activeItemDefinition.defType === DefinitionType.Gun;

                    return {
                        frames: ["crit_0", "crit_1"],
                        lifetime: 1.5e3,
                        speed: randomPointInsideCircle(Vec.create(0, 0), 16),
                        position: randomPointInsideCircle(
                            Vec.add(
                                this.position,
                                Vec.rotate(
                                    isGun
                                        ? Vec.create(
                                            this.activeItemDefinition.length,
                                            this.activeItemDefinition.bulletOffset ?? 0
                                        )
                                        : Vec.create(0, 0),
                                    this.rotation
                                )
                            ),
                            2
                        ),
                        zIndex: ZIndexes.Players + 1,
                        tint: new Color({ h: this.tfTeam.hue, s: 50, l: random(50, 70) }).toNumber(),
                        rotation: {
                            start: rotation,
                            end: rotation + randomSign() * randomFloat(1.5, 3.4)
                        },
                        scale: {
                            start: 2.5,
                            end: 0.5
                        },
                        layer: this.layer
                    };
                });
            }

            this.backEquippedMelee = backEquippedMelee;
            this.tfTeam = teamForIdx(tfTeamIdx);

            this.container.visible = !dead;

            const hadSkin = this.halloweenThrowableSkin;
            if (
                hadSkin !== (this.halloweenThrowableSkin = halloweenThrowableSkin)
                && this.activeItem.defType === DefinitionType.Throwable
                && !this.activeItem.noSkin
            ) {
                this.images.weapon.setFrame(`${this.activeItem.idString}${this.halloweenThrowableSkin ? "_halloween" : ""}`);
            }

            // Blood particles on death (cooler graphics only)
            if (
                GameConsole.getBuiltInCVar("cv_cooler_graphics")
                && !isNew
                && !this.dead
                && dead
            ) {
                ParticleManager.spawnParticles(random(15, 30), () => ({
                    frames: "blood_particle",
                    lifetime: random(1000, 3000),
                    position: this.position,
                    layer: this.layer,
                    alpha: {
                        start: 1,
                        end: 0
                    },
                    scale: {
                        start: randomFloat(0.8, 1.6),
                        end: 0
                    },
                    speed: randomPointInsideCircle(Vec.create(0, 0), 4),
                    zIndex: ZIndexes.Players + 1
                }));
            }

            this.dead = dead;

            this.teamID = teamID;

            void Game.fontObserver.then(() => this.updateTeammateName());

            this.container.alpha = invulnerable ? 0.5 : 1;

            if (this.downed !== downed) {
                this.downed = downed;
                this.container.zIndex = this.downed ? ZIndexes.DownedPlayers : ZIndexes.Players;
                this.updateFistsPosition(false);
                this.updateWeapon(isNew);
                this.updateEquipment();
            }

            if (this.tfIsHauling !== tfIsHauling || this.tfMovingBuilding !== tfMovingBuilding) {
                this.tfIsHauling = tfIsHauling;
                if (!tfIsHauling) {
                    this.tfHauling = undefined;
                    this.tfHaulingMini = false;
                    this.tfPlacementOrientation = 0;
                }
                this.tfMovingBuilding = tfMovingBuilding;

                this.updateFistsPosition(!isNew);
                this.updateWeapon(isNew);
                this.updateTFBlueprint();
            }

            if (this.tfBuildPdaActive !== tfBuildPdaActive || this.tfDestroyPdaActive !== tfDestroyPdaActive) {
                this.tfBuildPdaActive = tfBuildPdaActive;
                this.tfDestroyPdaActive = tfDestroyPdaActive;

                this.updateFistsPosition(!isNew);
                this.updateWeapon(isNew);
            }

            if (this.isActivePlayer) {
                InputManager.tfBuildPdaActive = tfBuildPdaActive;
                InputManager.tfDestroyPdaActive = tfDestroyPdaActive;

                TFPdaHUD.refresh();
            }

            if (this.beingRevived !== beingRevived) {
                this.beingRevived = beingRevived;

                if (this.isActivePlayer) {
                    // somewhat an abuse of that system, but dedicating an
                    // entire "action" to this would be wasteful
                    if (this.beingRevived) {
                        UIManager.animateAction(getTranslatedString("action_being_revived"), GameConstants.player.reviveTime, true);
                    } else {
                        UIManager.cancelAction();
                    }
                }
            }

            if (this.downed && !this.beingRevived && this.bleedEffectInterval !== undefined) {
                const bleed = (): void => this.hitEffect(this.position, randomRotation(), "bleed");
                bleed();
                this.bleedEffectInterval = window.setInterval(bleed, 1000);
            }

            if (this.dead || this.beingRevived) {
                clearInterval(this.bleedEffectInterval);
                this.bleedEffectInterval = undefined;
            }

            if (this.dead) {
                if (this.teammateName !== undefined) this.teammateName.container.visible = false;

                this._tfCritParticlesEmitter?.destroy();
                this._tfCritParticlesEmitter = undefined;
                this._tfSpeedBoostEffect?.destroy();
                this._tfSpeedBoostEffect = undefined;
                this._tfSbTrailPoints.length = 0;
                this._tfSbTrailOffsets.length = 0;
                this._tfFireParticlesEmitter?.destroy();
                this._tfFireParticlesEmitter = undefined;
                this._tfTeleFxManager.destroy();
            }

            this._oldItem = this.activeItem;
            const itemDirty = this.activeItem !== activeItem;
            this.activeItem = activeItem;

            const skinID = skin.idString;
            if (this.isActivePlayer && UIManager.skinID !== skinID) {
                UIManager.skinID = skinID;
                UIManager.weaponCache[2] = undefined; // invalidate melee cache so fists in inventory update
                UIManager.updateSlot(2);
            }
            this._skin = skinID;
            const skinDef = Loots.fromString<SkinDefinition>(skinID);

            let baseTint: ColorSource;
            let fistTint: ColorSource;
            if (skinDef.grassTint) {
                baseTint = fistTint = Game.colors.ghillie;
            } else {
                baseTint = skinDef.baseTint ?? 0xffffff;
                fistTint = skinDef.fistTint ?? 0xffffff;
            }

            const { body, leftFist, rightFist, leftLeg, rightLeg } = this.images;
            const baseFrame = skinDef.baseImage ?? `${skinID}_base`;
            const fistFrame = skinDef.fistImage ?? `${skinID}_fist`;

            body
                .setFrame(baseFrame)
                .setTint(baseTint);
            leftFist
                .setFrame(fistFrame)
                .setTint(fistTint);
            rightFist
                .setFrame(fistFrame)
                .setTint(fistTint);
            leftLeg
                ?.setFrame(fistFrame)
                .setTint(fistTint);
            rightLeg
                ?.setFrame(fistFrame)
                .setTint(fistTint);

            if (sizeMod !== undefined) {
                this.sizeMod = this.container.scale = sizeMod;
                this.hitbox = new CircleHitbox(GameConstants.player.radius * sizeMod, this.hitbox.position);
            }

            const { hideEquipment, helmetLevel, vestLevel, backpackLevel } = this;

            this.hideEquipment = skinDef.hideEquipment ?? false;

            this.helmetLevel = (this.equipment.helmet = helmet)?.level ?? 0;
            this.vestLevel = (this.equipment.vest = vest)?.level ?? 0;
            this.backpackLevel = (this.equipment.backpack = backpack).level;

            const backpackTint = skinDef.backpackTint
                ?? this.equipment.backpack?.defaultTint
                ?? 0xffffff;

            this.images.backpack.setTint(backpackTint);

            if (
                hideEquipment !== this.hideEquipment
                || helmetLevel !== this.helmetLevel
                || vestLevel !== this.vestLevel
                || backpackLevel !== this.backpackLevel
            ) {
                this.updateEquipment();
            }

            if (itemDirty) {
                this.updateFistsPosition(true);
                this.updateWeapon(isNew);
            }

            if (this.activeDisguise !== activeDisguise) {
                const def = this.activeDisguise = activeDisguise;
                let disguiseSprite = this.images.disguiseSprite;
                if (def !== undefined) {
                    if (!disguiseSprite) {
                        disguiseSprite = this.images.disguiseSprite = new SuroiSprite();
                        disguiseSprite.zIndex = 999; // this only applies within the player container, not globally
                        this.container.addChild(disguiseSprite);
                    }
                    disguiseSprite.setFrame(`${def.frames?.base ?? def.idString}${def.variations !== undefined ? `_${random(1, def.variations)}` : ""}`);
                    disguiseSprite.setVisible(true);
                } else {
                    disguiseSprite?.setVisible(false);
                }
            }

            if (infected !== this.infected) {
                this.infected = infected;
                this.container.tint = infected ? 0x8a4c70 : 0xffffff;
                if (!isNew) {
                    if (infected) this.playSound("infected");
                    else this.playSound("cured");
                }
            }

            // Pan Image Display
            const backMeleeSprite = this.images.backMeleeSprite;
            const backMelee = this.backEquippedMelee;
            backMeleeSprite.setVisible(!!backMelee?.onBack);

            if (backMelee?.onBack) {
                const frame = `${backMelee.idString}${backMelee.image?.separateWorldImage ? "_world" : ""}`;
                backMeleeSprite.setFrame(frame);
                const { onBack } = backMelee;
                backMeleeSprite.setPos(onBack.position.x, onBack.position.y);
                backMeleeSprite.setAngle(onBack.angle);
            }
        }

        this.updateWeaponTint();

        this._tfTeleFxManager.active = data.tfDoTeleportFx;

        this._tfEurekaEffectAnimManager.active = data.tfDoEurekaAnim;
        this.tfEurekaEffectTeleporting = data.tfDoEurekaAnim;

        if (this.isActivePlayer) {
            InputManager.tfEurekaEffectAnim = this.tfEurekaEffectTeleporting;
        }

        const tfRescueRangerYoinkTarget = data.tfRescueRangerYoinkTarget;
        if (tfRescueRangerYoinkTarget !== undefined) {
            if (this.images.tfYoinkTracer === undefined) {
                this.images.tfYoinkTracer = new SuroiSprite();
                this.images.tfYoinkTracer
                    .setAnchor(Vec.create(0, 0.5))
                    .setZIndex(ZIndexes.ObstaclesLayer4)
                    .setFrame(withTeamName("tf_rescue_ranger_yoink_tracer", this.tfTeam));

                CameraManager.addObject(this.images.tfYoinkTracer);
            }

            const yoink = this.images.tfYoinkTracer;

            yoink.setVPos(Vec.scale(this.position, PIXI_SCALE))
                .setRotation(this.rotation)
                .setAlpha(1);

            this.tfYoinkVanishTimer?.kill();
            this.tfYoinkVanishTimer = Game.addTween<SuroiSprite>({
                target: yoink,
                to: { alpha: 0 },
                duration: 1e3
            });

            const distance = Geometry.distance(this.position, tfRescueRangerYoinkTarget);
            yoink.scale.x = distance / 10;
            ParticleManager.spawnParticles(
                20,
                () => {
                    const angle = randomRotation();
                    const distFactor = Math.random();
                    const distStart = Numeric.lerp(0.5, 3.5, distFactor);
                    const deviation = randomFloat(1, 4) * π;

                    return {
                        frames: "follow_trail",
                        position: Vec.add(tfRescueRangerYoinkTarget, Vec.fromPolar(angle, distStart)),
                        zIndex: ZIndexes.ObstaclesLayer4,
                        lifetime: 2e3,
                        tint: new Color({ h: this.tfTeam.hue, s: random(80, 100), l: random(50, 70) }).toNumber(),
                        layer: this.layer,
                        onUpdate: (part, interp) => {
                            part.position = Vec.add(
                                tfRescueRangerYoinkTarget,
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

            ParticleManager.spawnParticles(
                distance >> 1,
                () => ({
                    frames: "follow_trail",
                    position: Vec.lerp(this.position, tfRescueRangerYoinkTarget, Math.random()),
                    zIndex: ZIndexes.ObstaclesLayer4,
                    lifetime: 2e3,
                    tint: new Color({ h: this.tfTeam.hue, s: random(80, 100), l: random(50, 70) }).toNumber(),
                    speed: Vec.fromPolar(this.rotation + randomSign() * HALF_PI, 2),
                    layer: this.layer,
                    alpha: {
                        start: 1,
                        end: 0,
                        ease: EaseFunctions.circOut
                    },
                    scale: {
                        start: randomFloat(0.9, 0.4),
                        end: randomFloat(0.5, 0.2)
                    }
                })
            );
        }

        this.tfHasMetal = data.hasMetal ?? false;

        if (data.action !== undefined) {
            const action = data.action;

            let actionSoundName = "";
            this.healingParticlesEmitter.active = false;

            this.actionSound?.stop();

            switch (action.type) {
                case PlayerActions.None: {
                    // Reset fists after reviving
                    if (this.action.type === PlayerActions.Revive) {
                        this.updateFistsPosition(true);
                        this.updateWeapon();
                    }

                    if (this.isActivePlayer) {
                        UIManager.cancelAction();
                    }
                    break;
                }
                case PlayerActions.Reload: {
                    const weaponDef = this.activeItem as GunDefinition;

                    if (weaponDef.isDual) {
                        this.spawnCasingParticles("reload", true);
                    }

                    this.spawnCasingParticles("reload", false);

                    const { weapons, activeWeaponIndex } = UIManager.inventory;
                    const reloadFullClip = weaponDef.reloadFullOnEmpty && (weapons[activeWeaponIndex]?.count ?? 0) <= 0;

                    actionSoundName = `${weaponDef.idString}_reload${reloadFullClip ? "_full" : ""}`;
                    if (this.isActivePlayer) {
                        UIManager.animateAction(
                            getTranslatedString("action_reloading"),
                            (reloadFullClip ? weaponDef.fullReloadTime : weaponDef.reloadTime) / (ClientPerkManager.mapOrDefault(PerkIds.CombatExpert, ({ reloadMod }) => reloadMod, 1))
                        );
                    }

                    break;
                }
                case PlayerActions.UseItem: {
                    const itemDef = action.item;
                    actionSoundName = itemDef.idString;
                    this.healingParticlesEmitter.active = true;
                    if (this.isActivePlayer) {
                        UIManager.animateAction(
                            getTranslatedString(
                                `action_${itemDef.idString}_use` as TranslationKeys,
                                { item: getTranslatedString(itemDef.idString as TranslationKeys) }
                            ),
                            itemDef.useTime / ClientPerkManager.mapOrDefault(PerkIds.FieldMedic, ({ usageMod }) => usageMod, 1)
                        );
                    }
                    break;
                }
                case PlayerActions.Revive: {
                    if (this.isActivePlayer) {
                        UIManager.animateAction(
                            getTranslatedString("action_reviving"),
                            GameConstants.player.reviveTime / ClientPerkManager.mapOrDefault(PerkIds.FieldMedic, ({ usageMod }) => usageMod, 1)
                        );
                    }
                    break;
                }
            }

            if (actionSoundName) {
                let speed = 1;
                if (ClientPerkManager.hasItem(PerkIds.CombatExpert) && action.type === PlayerActions.Reload) {
                    speed = PerkData[PerkIds.CombatExpert].reloadMod;
                } else if (ClientPerkManager.hasItem(PerkIds.FieldMedic) && actionSoundName === action.item?.idString) {
                    speed = PerkData[PerkIds.FieldMedic].usageMod;
                }
                this.actionSound = this.playSound(
                    actionSoundName,
                    {
                        falloff: 0.6,
                        maxRange: 48,
                        speed
                    }
                );
            }

            // @ts-expect-error 'item' not existing is okay
            this.action = action;
        }

        if (isNew && this.isActivePlayer) {
            Game.addTimeout(() => { // right now, we're not actually in the ObjectPool yet, so Game.activePlayer is undefined
                UIManager.clearWeaponCache();
                UIManager.updateWeaponSlots();
                TFBuildingHUDManager.updateBuildingIcons();
            });
        }
    }

    override updateDebugGraphics(): void {
        if (!DEBUG_CLIENT) return;
        if (!GameConsole.getBuiltInCVar("db_show_hitboxes_players")) return;

        DebugRenderer.addHitbox(this.hitbox, HITBOX_COLORS.player);
        const alpha = this.layer === Game.activePlayer?.layer ? 1 : DIFF_LAYER_HITBOX_OPACITY;

        if (this.downed) {
            DebugRenderer.addCircle(5, this.position, HITBOX_COLORS.obstacleNoCollision, alpha);
        }

        const renderMeleeReflectionSurface = (surface: { pointA: Vector, pointB: Vector }): void => {
            const start = Vec.add(
                this.position,
                Vec.rotate(surface.pointA, this.rotation)
            );

            const lineEnd = (Vec.add(
                this.position,
                Vec.rotate(surface.pointB, this.rotation)
            ));

            DebugRenderer.addLine(start, lineEnd, HITBOX_COLORS.playerWeapon, alpha);
        };

        const tfHaulTarget = this.tfHauling;

        if (tfHaulTarget !== undefined && this.tfIsHauling) {
            DebugRenderer.addHitbox(
                (this.tfHaulingMini
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    ? tfHaulTarget.mini!
                    : tfHaulTarget
                ).clearance.transform(
                    Vec.add(this.position, Vec.fromPolar(this.rotation, TFConstants.placementOffset))
                ),
                HITBOX_COLORS.playerWeapon
            );
        } else {
            switch (this.activeItem.defType) {
                case DefinitionType.Gun: {
                    const offset = this.activeItem.bulletOffset ?? 0;

                    const start = Vec.add(this.position,
                        Vec.scale(
                            Vec.rotate(Vec.create(0, offset), this.rotation),
                            this.sizeMod
                        ));

                    DebugRenderer.addRay(
                        start,
                        this.rotation,
                        this.activeItem.length,
                        HITBOX_COLORS.playerWeapon,
                        alpha
                    );
                    break;
                }
                case DefinitionType.Melee: {
                    DebugRenderer.addCircle(
                        this.activeItem.radius * this.sizeMod,
                        Vec.add(
                            this.position,
                            Vec.scale(
                                Vec.rotate(this.activeItem.offset, this.rotation),
                                this.sizeMod
                            )
                        ),
                        HITBOX_COLORS.playerWeapon,
                        alpha
                    );
                    if (this.activeItem.reflectiveSurface) {
                        renderMeleeReflectionSurface(this.activeItem.reflectiveSurface);
                    }

                    if (this.activeItem.image?.pivot) {
                        DebugRenderer.addCircle(
                            this.sizeMod,
                            Vec.add(
                                this.position,
                                Vec.scale(
                                    Vec.rotate(this.activeItem.image.pivot, this.rotation),
                                    this.sizeMod
                                )
                            ),
                            HITBOX_COLORS.pivot,
                            alpha
                        );
                    }
                    break;
                }
            }
        }

        if (this.backEquippedMelee?.onBack?.reflectiveSurface) {
            renderMeleeReflectionSurface(this.backEquippedMelee?.onBack.reflectiveSurface);
        }
    }

    private _getItemReference(): SingleGunNarrowing | Exclude<WeaponDefinition, GunDefinition> {
        const weaponDef = this.activeItem;

        return weaponDef.defType === DefinitionType.Gun && weaponDef.isDual
            ? Loots.fromString<SingleGunNarrowing>(weaponDef.singleVariant)
            : weaponDef as SingleGunNarrowing | Exclude<WeaponDefinition, GunDefinition>;
    }

    private _getOffset(): number {
        const weaponDef = this.activeItem;

        return weaponDef.defType === DefinitionType.Gun && weaponDef.isDual
            ? weaponDef.leftRightOffset * PIXI_SCALE
            : 0;
    }

    protected setWeaponTints(tint: ColorSource): void {
        this.images.weapon.setTint(tint);
        this.images.altWeapon.setTint(tint);
    }

    updateWeaponTint(): void {
        let tint: ColorSource = 0xFFFFFF;
        let filters: Filter[] = [];

        // eureka effect taunt overrides our tint/filter
        if (this.tfEurekaEffectTeleporting) return;

        if (!this.tfPdaActive && this.tfHauling === undefined) {
            if (this.tfCritBoosted) {
                tint = tfCritEffectColors[this.tfTeam.imgSuffix] ??= new Color({ h: this.tfTeam.hue, s: 100, l: 80 });

                filters = [new BloomFilter()];
            } else if (this.tfMiniCritBoosted) {
                tint = tfMiniCritEffectColors[this.tfTeam.imgSuffix] ??= new Color({ h: this.tfTeam.hue, s: 30, l: 80 });
                filters = [new BloomFilter()];
            }
        }

        this.images.weapon.filters = this.images.altWeapon.filters = filters;
        this.setWeaponTints(tint);
    }

    updateTeammateName(): void {
        if (
            Game.teamMode
            && (
                !this.isActivePlayer
                && !this.teammateName
                && !this.dead
                && this.teamID === Game.teamID
            )
        ) {
            const name = Game.playerNames.get(this.id);

            const text = new Text({
                text: UIManager.getRawPlayerName(this.id),
                style: {
                    fill: name?.hasColor ? name?.nameColor : TEAMMATE_COLORS[UIManager.getTeammateColorIndex(this.id) ?? 0],
                    fontSize: 36,
                    fontFamily: "Inter",
                    fontWeight: "600",
                    dropShadow: {
                        alpha: 0.8,
                        color: "black",
                        blur: 2,
                        distance: 2
                    }
                }
            });
            const badge = name?.badge ? new SuroiSprite(name.badge.idString) : undefined;
            const container = new Container();
            this.teammateName = { text, badge, container };

            text.anchor.set(0.5);

            if (badge) {
                const oldWidth = badge.width;
                badge.width = text.height / 1.25;
                badge.height *= badge.width / oldWidth;
                badge.position = Vec.create(
                    text.width / 2 + 20,
                    0
                );
                container.addChild(badge);
            }

            container.addChild(text);
            container.zIndex = ZIndexes.TeammateName;
            this.containers.push(container);
            this.updateLayer(true);
        } else if (
            this.teammateName
            && (
                this.isActivePlayer
                || this.dead
                || this.teamID !== Game.teamID
            )
        ) {
            const { text, badge, container } = this.teammateName;
            text?.destroy();
            badge?.destroy();
            container?.destroy();
            this.teammateName = undefined;
            removeFrom(this.containers, container);
        }
    }

    updateFistsPosition(anim: boolean): void {
        this.anims.leftFist?.kill();
        this.anims.rightFist?.kill();
        this.anims.weapon?.kill();

        this.images.leftLeg?.setVisible(this.downed);
        this.images.rightLeg?.setVisible(this.downed);

        if (this.downed) {
            this.images.leftFist.setPos(38, -35);
            this.images.rightFist.setPos(38, 35);
            this.images.leftLeg?.setPos(-35, 26);
            this.images.rightLeg?.setPos(-35, -26);
            return;
        }

        if (this.tfIsHauling || this.tfPdaActive) { // special rigging
            const { left, right } = (
                this.tfIsHauling
                    ? (
                        this.tfMovingBuilding !== undefined
                            ? TFConstants.toolboxRedeploymentRigging
                            : TFConstants.toolboxConstructionRigging
                    )
                    : (
                        this.tfBuildPdaActive
                            ? TFConstants.buildPdaRigging
                            : TFConstants.destroyPdaRigging
                    )
            ).fists;

            this.anims.leftFist?.kill();
            this.anims.rightFist?.kill();
            this.anims.leftFist = undefined;
            this.anims.rightFist = undefined;

            if (anim) {
                this.anims.leftFist = Game.addTween({
                    target: this.images.leftFist,
                    to: { x: left.x, y: left.y },
                    duration: 150,
                    onComplete: () => {
                        this.anims.leftFist = undefined;
                    }
                });

                this.anims.rightFist = Game.addTween({
                    target: this.images.rightFist,
                    to: { x: right.x, y: right.y },
                    duration: 150,
                    onComplete: () => {
                        this.anims.rightFist = undefined;
                    }
                });
            } else {
                this.images.leftFist.setVPos(left);
                this.images.rightFist.setVPos(right);
            }
            return;
        }

        type FistsRef = (SingleGunNarrowing | Exclude<WeaponDefinition, GunDefinition>)["fists"] & object;
        const fists: FistsRef = this.activeItemDefinition.fists ?? DEFAULT_HAND_RIGGING;

        const offset = this._getOffset();

        if (anim) {
            const duration: number = "animationDuration" in fists ? fists.animationDuration as number : 150;

            this.anims.leftFist = Game.addTween({
                target: this.images.leftFist,
                to: { x: fists.left.x, y: fists.left.y - offset },
                duration,
                onComplete: () => {
                    this.anims.leftFist = undefined;
                }
            });

            this.anims.rightFist = Game.addTween({
                target: this.images.rightFist,
                to: { x: fists.right.x, y: fists.right.y + offset },
                duration,
                onComplete: () => {
                    this.anims.rightFist = undefined;
                }
            });
        } else {
            this.images.leftFist.setPos(fists.left.x, fists.left.y - offset);
            this.images.rightFist.setPos(fists.right.x, fists.right.y + offset);
        }

        const reference = this._getItemReference();

        if (reference.image) {
            const { image: { position, angle } } = reference;

            if (reference.defType === DefinitionType.Throwable && !reference.noSkin) {
                this.images.weapon.setFrame(`${reference.idString}${this.halloweenThrowableSkin ? "_halloween" : ""}`);
            }

            this.images.weapon.setPos(position.x, position.y + offset);
            this.images.altWeapon.setPos(position.x, position.y - offset);
            this.images.weapon.setAngle(angle);
        }
    }

    updateWeapon(isNew = false, onlyResetRigging = false): void {
        this.anims.weapon?.kill();

        if (this.downed) {
            this.images.weapon.setVisible(false);
            this.images.altWeapon.setVisible(false);
            this.images.muzzleFlash.setVisible(false);
            this.images.leftFist.setZIndex(-1);
            this.images.rightFist.setZIndex(-1);
            this.container.sortChildren();
            return;
        }

        if (this.tfIsHauling || this.tfPdaActive) { // special rigging
            const { fists, image: rigging } = (
                this.tfIsHauling
                    ? (
                        this.tfMovingBuilding !== undefined
                            ? TFConstants.toolboxRedeploymentRigging
                            : TFConstants.toolboxConstructionRigging
                    )
                    : (
                        this.tfBuildPdaActive
                            ? TFConstants.buildPdaRigging
                            : TFConstants.destroyPdaRigging
                    )
            );

            this.anims.weapon?.kill();
            this.anims.weapon = undefined;

            this.images.rightFist.setZIndex(fists.right.zIndex);
            this.images.leftFist.setZIndex(fists.left.zIndex);
            this.images.body.setZIndex(3);

            let frame: string;

            if (this.tfIsHauling) {
                frame = withTeamName("tf_toolbox", this.tfTeam);
            } else {
                frame = `${this.tfBuildPdaActive ? "construction" : "destruction"}_pda_world`;
            }

            this.images.weapon
                .setFrame(frame)
                .setAngle(rigging.angle)
                .setVPos(rigging.position)
                .setZIndex(rigging.zIndex)
                .setVisible(true);
            this.images.altWeapon.setVisible(false);

            return;
        }

        const weaponDef = this.activeItem;
        const reference = this._getItemReference();

        const { image } = reference;
        const { fists } = weaponDef;

        const imagePresent = image !== undefined;
        if (imagePresent) {
            let frame = `${reference.idString}${weaponDef.defType === DefinitionType.Gun || (image as NonNullable<MeleeDefinition["image"]>).separateWorldImage
                ? "_world"
                : ""
            }`;

            if (
                weaponDef.defType === DefinitionType.Throwable
                && this.halloweenThrowableSkin
                && !weaponDef.noSkin
            ) {
                frame += "_halloween";
            }

            if (weaponDef.tfTeamSensitive) {
                frame += `_${this.tfTeam.imgSuffix}`;
            }

            const { angle, position: { x: pX, y: pY } } = image;

            this.images.weapon.setFrame(frame);
            this.images.altWeapon.setFrame(frame);
            this.images.weapon.setAngle(angle);
            this.images.altWeapon.setAngle(angle); // there's an ambiguity here as to whether the angle should be inverted or the same
            this.images.weapon.setPivot(reference.image && "pivot" in reference.image && reference.image.pivot ? reference.image.pivot : Vec.create(0, 0));

            const offset = this._getOffset();
            this.images.weapon.setPos(pX, pY + offset);
            this.images.altWeapon.setPos(pX, pY - offset);
        }

        if (this.activeItem !== this._oldItem && !onlyResetRigging) {
            this.anims.muzzleFlashFade?.kill();
            this.anims.muzzleFlashRecoil?.kill();
            this.images.muzzleFlash.alpha = 0;
            if (this.isActivePlayer && !isNew) {
                let soundID: string;
                if (reference.defType === DefinitionType.Throwable) {
                    soundID = "throwable";
                } else if (reference.defType === DefinitionType.Gun && reference.isDual) {
                    soundID = reference.idString.slice("dual_".length);
                } else if (SoundManager.has(`${reference.idString}_switch`)) {
                    soundID = reference.idString;
                } else {
                    soundID = "default";
                }
                SoundManager.play(`${soundID}_switch`);
            }
        }

        this.images.weapon.setVisible(imagePresent);
        this.images.muzzleFlash.setVisible(imagePresent);

        this.images.altWeapon.setVisible(weaponDef.defType === DefinitionType.Gun && (weaponDef.isDual ?? false));

        switch (weaponDef.defType) {
            case DefinitionType.Gun: {
                this.images.rightFist.setZIndex((fists as SingleGunNarrowing["fists"]).rightZIndex ?? 1);
                this.images.leftFist.setZIndex((fists as SingleGunNarrowing["fists"]).leftZIndex ?? 1);
                this.images.weapon.setZIndex(image?.zIndex ?? 2);
                this.images.altWeapon.setZIndex(2);
                this.images.body.setZIndex(3);
                break;
            }
            case DefinitionType.Melee: {
                this.images.leftFist.setZIndex(4);
                this.images.rightFist.setZIndex(4);
                this.images.body.setZIndex(2);
                this.images.weapon.setZIndex(reference.image?.zIndex ?? 1);
                break;
            }
            case DefinitionType.Throwable: {
                this.images.leftFist.setZIndex(4);
                this.images.rightFist.setZIndex(4);
                this.images.body.setZIndex(2);
                this.images.weapon.setZIndex(reference.image?.zIndex ?? 5);
                break;
            }
        }

        this.images.waterOverlay.setZIndex(this.images.body.zIndex + 1);
        this.container.sortChildren();
    }

    updateTFBlueprint(): void {
        if (!this.isActivePlayer) return;

        if (this.tfIsHauling) {
            if (this.images.tfBlueprint === undefined) {
                this.images.tfBlueprint = new SuroiSprite();
                this.images.tfBlueprint
                    .setPos(TFConstants.placementOffset * PIXI_SCALE, 0);
                this.container.addChild(this.images.tfBlueprint);
            }

            if (this.images.tfWireframe === undefined) {
                this.images.tfWireframe = new SuroiSprite();
                this.images.tfWireframe
                    .setPos(TFConstants.placementOffset * PIXI_SCALE, 0);
                this.container.addChild(this.images.tfWireframe);
            }

            if (this.images.tfBuildingClearance === undefined) {
                this.images.tfBuildingClearance = new Graphics();
                this.images.tfBuildingClearance
                    .position = Vec.create(TFConstants.placementOffset * PIXI_SCALE, 0);

                this.container.addChild(this.images.tfBuildingClearance);
            }

            const building = this.tfHauling?.idString.replace("tf_", "");
            const miniPostfix = this.tfHaulingMini ? "_mini" : "";
            const level = this.tfHaulingMini || building?.includes("tele") ? "" : `_${this.tfMovingBuilding ?? 0}`;
            const name = building !== undefined ? `${building}${miniPostfix}` : undefined;
            const isValidPlacement = this.tfPlacementValid && name !== undefined;

            this.images.tfBlueprint
                .setFrame(`tf_blueprint_${name}`)
                .setVisible(true)
                .setAlpha(0.8)
                .setRotation(this.tfPlacementOrientation * HALF_PI);

            this.images.tfWireframe
                .setFrame(
                    isValidPlacement
                        ? `tf_wireframe_${name}${level}`
                        : "tf_wireframe_invalid"
                )
                .setVisible(true)
                .setRotation(this.tfPlacementOrientation * HALF_PI);

            const initPlacementHelper = (): void => {
                if (this.images.tfPlacementHelper !== undefined) return;

                this.images.tfPlacementHelper = new SuroiSprite();
                this.images.tfPlacementHelper
                    .setZIndex(999)
                    .setVPos(
                        Vec.scale(
                            Vec.add(
                                this.position,
                                Vec.fromPolar(this.rotation, TFConstants.placementOffset)
                            ),
                            PIXI_SCALE
                        )
                    );
                CameraManager.addObject(this.images.tfPlacementHelper);
            };

            const color = isValidPlacement ? 0x00ff00 : 0x000000;
            this.images.tfBuildingClearance
                .clear()
                .stroke({ width: isValidPlacement ? 3 : 1, color })
                .fill({ color, alpha: isValidPlacement ? 0.2 : 0.1 })
                .visible = this.tfHauling !== undefined;

            if (this.tfHauling !== undefined) {
                this.images.tfBuildingClearance
                    .circle(0, 0, PIXI_SCALE * this.tfHauling.clearance.radius)
                    .stroke()
                    .fill();
            }

            switch (this.tfHauling?.idString) {
                case TFBuildingType.Sentry: {
                    initPlacementHelper();
                    this.images.tfPlacementHelper
                        ?.setVisible(true)
                        .setScale(8)
                        .setFrame(withTeamName("tf_range_bubble", this.tfTeam));
                    break;
                }
                case TFBuildingType.Dispenser: {
                    initPlacementHelper();
                    this.images.tfPlacementHelper
                        ?.setVisible(true)
                        .setScale(8 * TFDispenserConstants.dispenserRange / TFSentryConstants.detectionRadius)
                        .setFrame(withTeamName("tf_range_bubble", this.tfTeam));
                    break;
                }
                default:
                case undefined:
                case TFBuildingType.TeleEntrance:
                case TFBuildingType.TeleExit: {
                    this.images.tfPlacementHelper?.setVisible(false);
                    break;
                }
            }
        } else {
            this.images.tfBlueprint?.setVisible(false);
            this.images.tfWireframe?.setVisible(false);
            this.images.tfPlacementHelper?.setVisible(false);
            if (this.images.tfBuildingClearance !== undefined) {
                this.images.tfBuildingClearance.visible = false;
            }
        }
    }

    updateEquipment(): void {
        for (const item of ["helmet", "vest", "backpack"] as const) {
            this.updateEquipmentWorldImage(item);

            if (this.isActivePlayer) {
                this.updateEquipmentSlot(item);
            }
        }
    }

    updateEquipmentWorldImage(type: "helmet" | "vest" | "backpack"): void {
        const image = this.images[type];
        const def = this.equipment[type];

        if (
            def
            && def.level > 0
            && !this.hideEquipment
            && (type !== "backpack" || !this.downed)
        ) {
            if (type !== "vest") {
                image.setFrame(`${def.idString}_world`).setVisible(true);

                if (type === "helmet") {
                    image.setPos(
                        this.downed ? 10 : -8,
                        0
                    );
                }
            } else {
                let color: number | undefined;
                if ((color = (def as { color?: number }).color) !== undefined) {
                    image.setFrame("vest_world")
                        .setVisible(true)
                        .setTint(color);
                }
            }
        } else {
            image.setVisible(false);
        }
    }

    updateEquipmentSlot(equipmentType: "helmet" | "vest" | "backpack"): void {
        const container = $(`#${equipmentType}-slot`);
        const def = this.equipment[equipmentType];

        if (def && def.level > 0) {
            container.children(".item-name").text(`Lvl. ${def.level}`);
            container.children(".item-image").attr("src", `./img/game/shared/loot/${def.idString}.svg`);

            let itemTooltip = getTranslatedString(def.idString as TranslationKeys);
            if (def.defType === DefinitionType.Armor) {
                itemTooltip = getTranslatedString("tt_reduces", {
                    item: `<b>${getTranslatedString(def.idString as TranslationKeys)}</b><br>`,
                    percent: (def.damageReduction * 100).toString()
                });
            }

            container.children(".item-tooltip").html(itemTooltip);
        }

        container.css("visibility", (def?.level ?? 0) > 0 || UI_DEBUG_MODE ? "visible" : "hidden");

        container[0].addEventListener(
            "pointerdown",
            e => {
                e.stopImmediatePropagation();
                if (e.button === 2 && def && Game.teamMode) {
                    InputManager.addAction({
                        type: InputActions.DropItem,
                        item: def
                    });
                }
            }
        );

        if (equipmentType === "backpack") {
            UIManager.updateItems();
        }
    }

    getEquipment<
        const Type extends "helmet" | "vest" | "backpack"
    >(equipmentType: Type): Type extends "backpack" ? BackpackDefinition : ArmorDefinition | undefined {
        type Ret = Type extends "backpack" ? BackpackDefinition : ArmorDefinition | undefined;

        switch (equipmentType) {
            case "helmet": return this.equipment.helmet as Ret;
            case "vest": return this.equipment.vest as Ret;
            case "backpack": return this.equipment.backpack as Ret;
        }

        // never happens
        return undefined as Ret;
    }

    canInteract(player: Player): boolean {
        return Game.teamMode
            && !player.downed
            && !player.tfIsHauling
            && !player.tfChargingShot
            && !player.tfPdaActive
            && !player.tfEurekaEffectTeleporting
            && this.downed
            && !this.beingRevived
            && this !== player
            && this.teamID === player.teamID;
    }

    showEmote(emote: EmoteDefinition): void {
        this.anims.emote?.kill();
        this.anims.emoteHide?.kill();
        this._emoteHideTimeout?.kill();

        this.playSound("emote", {
            falloff: 0.4,
            maxRange: 128
        });

        const { container, background, image } = this.emote;

        container.visible = true;
        container.scale.set(0);

        const { backgroundTexture, scale } = Loot.getBackgroundAndScale(Loots.fromStringSafe(emote.idString));
        background.setFrame(backgroundTexture ?? "emote_background");
        image.setFrame(emote.idString).setScale(scale ?? 1);

        this.anims.emote = Game.addTween({
            target: container.scale,
            to: { x: 1, y: 1 },
            duration: 250,
            ease: EaseFunctions.backOut,
            onComplete: () => {
                this.anims.emote = undefined;
            }
        });

        this._emoteHideTimeout = this.addTimeout(() => {
            this.anims.emoteHide = Game.addTween({
                target: container.scale,
                to: { x: 0, y: 0 },
                duration: 200,
                ease: EaseFunctions.backIn,
                onComplete: () => {
                    this._emoteHideTimeout = undefined;
                    this.anims.emoteHide = undefined;

                    container.visible = false;
                    this.anims.emote?.kill();
                    this.anims.emote = undefined;
                    this._emoteHideTimeout = undefined;
                }
            });
        }, 2000);
    }

    playAnimation(anim: AnimationType): void {
        switch (anim) {
            case AnimationType.Melee: {
                if (this.activeItem.defType !== DefinitionType.Melee) {
                    console.warn(`Attempted to play melee animation with non-melee item '${this.activeItem.idString}'`);
                    return;
                }
                this.updateFistsPosition(false);
                const weaponDef = this.activeItem;

                let altFist = Math.random() < 0.5;
                if (!weaponDef.fists.randomFist) altFist = true;
                let previousDuration = 0;

                if (weaponDef.animation.length > 0) {
                    const This = this;
                    const currentWeapon = this.activeItem;
                    const frameSchedules: Timeout[] = [];
                    let last: Timeout;

                    for (const frame of weaponDef.animation) {
                        const duration = frame.duration;

                        const timeout = this.addTimeout(() => {
                            if (this.activeItem !== currentWeapon || this.tfIsHauling) {
                                for (const t of frameSchedules) {
                                    t.kill();
                                }
                                frameSchedules.length = 0;
                                return;
                            }

                            if (!weaponDef.fists.randomFist || !altFist) {
                                this.anims.leftFist = Game.addTween({
                                    target: this.images.leftFist,
                                    to: { x: frame.fists.left.x, y: frame.fists.left.y },
                                    duration,
                                    ease: EaseFunctions.cubicOut,
                                    onComplete() {
                                        if (timeout === last) {
                                            This.anims.leftFist = undefined;

                                            // last anim to finish
                                            if (This.anims.rightFist === undefined && This.anims.weapon === undefined) {
                                                This.updateWeapon();
                                            }
                                        } else {
                                            This.images.leftFist.setVPos(frame.fists.left);
                                        }
                                    }
                                });
                            }

                            if (altFist) {
                                this.anims.rightFist = Game.addTween({
                                    target: this.images.rightFist,
                                    to: { x: frame.fists.right.x, y: frame.fists.right.y },
                                    duration,
                                    ease: EaseFunctions.cubicOut,
                                    onComplete() {
                                        if (timeout === last) {
                                            This.anims.rightFist = undefined;

                                            // last anim to finish
                                            if (This.anims.leftFist === undefined && This.anims.weapon === undefined) {
                                                This.updateWeapon(false, true);
                                            }
                                        } else {
                                            This.images.rightFist.setVPos(frame.fists.right);
                                        }
                                    }
                                });
                            }

                            if (weaponDef.image !== undefined && frame.image !== undefined) {
                                const { position, angle } = frame.image;

                                this.anims.weapon = Game.addTween({
                                    target: this.images.weapon,
                                    to: {
                                        x: position.x,
                                        y: position.y,
                                        angle: angle
                                    },
                                    duration,
                                    ease: EaseFunctions.cubicOut,
                                    onComplete() {
                                        if (timeout === last) {
                                            This.anims.weapon = undefined;

                                            // last anim to finish
                                            if (This.anims.leftFist === undefined && This.anims.rightFist === undefined) {
                                                This.updateWeapon(false, true);
                                            }
                                        } else {
                                            This.images.weapon.setVPos(position);
                                            This.images.weapon.setAngle(angle);
                                        }
                                    }
                                });
                            }
                        }, previousDuration);

                        frameSchedules.push(last = timeout);

                        previousDuration += duration;
                    }
                }

                if (weaponDef.hitDelay) {
                    clearTimeout(this._meleeSoundTimeoutID);
                    this._meleeSoundTimeoutID = window.setTimeout(() => {
                        this.playSound(
                            weaponDef.swingSound ?? "swing",
                            {
                                falloff: 0.4,
                                maxRange: 96
                            }
                        );
                    }, weaponDef.hitDelay);
                } else {
                    this.playSound(
                        weaponDef.swingSound ?? "swing",
                        {
                            falloff: 0.4,
                            maxRange: 96
                        }
                    );
                }

                if (weaponDef.stopSound && this.meleeStopSound === undefined) {
                    this.meleeStopSound = this.playSound(
                        weaponDef.stopSound,
                        {
                            falloff: 0.4,
                            maxRange: 96
                        }
                    );
                } else {
                    this.meleeStopSound = undefined;
                }

                if (weaponDef.image?.animated) {
                    if (this.meleeAttackCounter >= 1) {
                        this.meleeAttackCounter--;
                    } else {
                        this.meleeAttackCounter++;
                    }
                    this.images.weapon.setFrame(`${weaponDef.idString}${this.meleeAttackCounter <= 0 ? "_used" : ""}`);
                }

                this.addTimeout(() => {
                    if (this.activeItem !== weaponDef) return;

                    // Play hit effect on closest object
                    // TODO: share this logic with the server

                    type MeleeObject = Player | Obstacle | Building | TFBuilding | Projectile;

                    const position = Vec.add(
                        this.position,
                        Vec.scale(Vec.rotate(weaponDef.offset, this.rotation), this.sizeMod)
                    );
                    const hitbox = new CircleHitbox(weaponDef.radius * this.sizeMod, position);
                    const targets: MeleeObject[] = [];

                    for (const object of Game.grid.intersectsHitbox(hitbox.scale(1.5))) {
                        if (
                            (object.dead && !(object.isBuilding && object.definition.hasDamagedCeiling))
                            || object === this
                            || !(object.isPlayer || object.isObstacle || object.isTFBuilding || object.isBuilding || object.isProjectile)
                            || !object.damageable
                            || (object.isObstacle && object.definition.isStair)
                            || !adjacentOrEquivLayer(object, this.layer)
                            || !object.hitbox?.collidesWith(hitbox)
                        ) continue;

                        targets.push(object);
                    }

                    targets.sort((a, b) => {
                        if (Game.teamMode && a.isPlayer && a.teamID === this.teamID) return Infinity;
                        if (Game.teamMode && b.isPlayer && b.teamID === this.teamID) return -Infinity;

                        return (a.hitbox?.distanceTo(this.hitbox).distance ?? 0) - (b.hitbox?.distanceTo(this.hitbox).distance ?? 0);
                    });

                    const angleToPos = Angle.betweenPoints(this.position, position);
                    const numTargets = Numeric.min(targets.length, weaponDef.maxTargets ?? 1);
                    for (let i = 0; i < numTargets; i++) {
                        const target = targets[i];

                        if (target.isPlayer || target.isTFBuilding || target.isObstacle) {
                            if (
                                target.isTFBuilding
                                && (
                                    areFriendlyTeams(this.tfTeam, target.tfTeam)
                                    || target.ownerId === this.id
                                    || (Game.teamMode && target.teamId === this.teamID)
                                )
                                && weaponDef.tfIsWrench
                            ) {
                                target.doWrenchHitEffect(position, angleToPos, this);
                            } else {
                                target.hitEffect(
                                    position,
                                    angleToPos,
                                    weaponDef.hitSound,
                                    this.tfCritBoosted
                                        ? "crit"
                                        : this.tfMiniCritBoosted
                                            ? "mini"
                                            : undefined
                                );
                            }
                        }
                    }
                }, weaponDef.hitDelay ?? 50);

                break;
            }
            case AnimationType.Downed: {
                this.updateFistsPosition(false);

                if (this.images.rightLeg && !this.destroyed) {
                    this.anims.rightLeg = Game.addTween({
                        target: this.images.rightLeg,
                        to: { x: this.images.rightLeg.x - 10, y: this.images.rightLeg.y },
                        duration: 200,
                        ease: EaseFunctions.sineIn,
                        yoyo: true,
                        onComplete: () => {
                            this.anims.rightLeg = undefined;
                        }
                    });

                    this.anims.leftFist = Game.addTween({
                        target: this.images.leftFist,
                        to: { x: this.images.leftFist.x - 10, y: this.images.leftFist.y - 5 },
                        duration: 200,
                        ease: EaseFunctions.sineIn,
                        yoyo: true,
                        onComplete: () => {
                            this.anims.leftFist = undefined;
                        }
                    });
                }

                setTimeout(() => {
                    if (this.images.leftLeg && !this.destroyed) {
                        this.anims.leftLeg = Game.addTween({
                            target: this.images.leftLeg,
                            to: { x: this.images.leftLeg.x - 10, y: this.images.leftLeg.y },
                            duration: 200,
                            ease: EaseFunctions.sineIn,
                            yoyo: true,
                            onComplete: () => {
                                this.anims.leftLeg = undefined;
                            }
                        });

                        this.anims.rightFist = Game.addTween({
                            target: this.images.rightFist,
                            to: { x: this.images.rightFist.x - 10, y: this.images.rightFist.y + 5 },
                            duration: 200,
                            ease: EaseFunctions.sineIn,
                            yoyo: true,
                            onComplete: () => {
                                this.anims.rightFist = undefined;
                            }
                        });
                    }
                }, 200);
                break;
            }
            case AnimationType.GunFire:
            case AnimationType.GunFireAlt:
            case AnimationType.LastShot: {
                if (this.activeItem.defType !== DefinitionType.Gun) {
                    const name = ({
                        [AnimationType.GunFire]: "GunFire",
                        [AnimationType.GunFireAlt]: "GunFireAlt",
                        [AnimationType.LastShot]: "LastShot"
                    })[anim];
                    console.warn(`Attempted to play gun animation (${name}) with non-gun item '${this.activeItem.idString}'`);
                    return;
                }
                const weaponDef = this.activeItem;
                const {
                    idString,
                    image: { position: { x: imgX } }
                } = this._getItemReference() as SingleGunNarrowing;
                const {
                    fists: {
                        left: { x: leftFistX },
                        right: { x: rightFistX }
                    }
                } = weaponDef;

                if (anim === AnimationType.LastShot) {
                    this.playSound(
                        `${idString}_fire_last`,
                        {
                            falloff: 0.5
                        }
                    );
                } else {
                    this.playSound(
                        `${idString}_fire`,
                        {
                            falloff: 0.5
                        }
                    );
                }

                const isAltFire = weaponDef.isDual
                    ? anim === AnimationType.GunFireAlt
                    : undefined;

                this.updateFistsPosition(false);
                const recoilAmount = PIXI_SCALE * (1 - weaponDef.recoilMultiplier);

                this.anims.weapon = Game.addTween({
                    target: isAltFire ? this.images.altWeapon : this.images.weapon,
                    to: { x: imgX - recoilAmount },
                    duration: 50,
                    yoyo: true
                });

                if (weaponDef.gasParticles && GameConsole.getBuiltInCVar("cv_cooler_graphics")) {
                    const offset = weaponDef.isDual
                        ? (isAltFire ? -1 : 1) * weaponDef.leftRightOffset
                        : (weaponDef.bulletOffset ?? 0);

                    const position = Vec.add(
                        this.position,
                        Vec.scale(Vec.rotate(Vec.create(weaponDef.length, offset), this.rotation), this.sizeMod)
                    );

                    const gas = weaponDef.gasParticles;
                    const halfSpread = 0.5 * gas.spread;

                    ParticleManager.spawnParticles(gas.amount, () => ({
                        frames: "small_gas",
                        layer: this.layer,
                        lifetime: random(gas.minLife, gas.maxSize),
                        scale: {
                            start: 0, end: randomFloat(gas.minSize, gas.maxSize)
                        },
                        position,
                        speed: Vec.fromPolar(
                            this.rotation + Angle.degreesToRadians(
                                randomFloat(-halfSpread, halfSpread)
                            ),
                            randomFloat(gas.minSpeed, gas.maxSpeed)
                        ),
                        zIndex: ZIndexes.BuildingsCeiling - 2,
                        alpha: {
                            start: randomFloat(0.5, 1),
                            end: 0
                        },
                        tint: 0x555555
                    }));
                }

                if (!weaponDef.noMuzzleFlash) {
                    const muzzleFlash = this.images.muzzleFlash;

                    muzzleFlash.x = weaponDef.length * PIXI_SCALE;
                    muzzleFlash.y = (isAltFire ? -1 : 1) * this._getOffset();
                    muzzleFlash.setVisible(true);
                    muzzleFlash.alpha = 0.95;
                    muzzleFlash.scale = Vec.create(
                        randomFloat(0.75, 1.25),
                        randomFloat(0.5, 1.5) * (randomBoolean() ? 1 : -1)
                    );

                    this.anims.muzzleFlashFade?.kill();
                    this.anims.muzzleFlashRecoil?.kill();
                    this.anims.muzzleFlashFade = Game.addTween({
                        target: muzzleFlash,
                        to: { alpha: 0 },
                        duration: 100,
                        onComplete: () => {
                            muzzleFlash.setVisible(false);
                            this.anims.muzzleFlashFade = undefined;
                        }
                    });

                    this.anims.muzzleFlashRecoil = Game.addTween({
                        target: muzzleFlash,
                        to: { x: muzzleFlash.x - recoilAmount },
                        duration: 50,
                        yoyo: true,
                        onComplete: () => {
                            this.anims.muzzleFlashRecoil = undefined;
                        }
                    });
                }

                if (isAltFire !== false) {
                    this.anims.leftFist = Game.addTween({
                        target: this.images.leftFist,
                        to: { x: leftFistX - recoilAmount },
                        duration: 50,
                        yoyo: true,
                        onComplete: () => {
                            this.anims.leftFist = undefined;
                        }
                    });
                }

                if (isAltFire !== true) {
                    this.anims.rightFist = Game.addTween({
                        target: this.images.rightFist,
                        to: { x: rightFistX - recoilAmount },
                        duration: 50,
                        yoyo: true,
                        onComplete: () => {
                            this.anims.rightFist = undefined;
                        }
                    });
                }

                this.spawnCasingParticles("fire", isAltFire);
                break;
            }
            case AnimationType.GunClick: {
                this.playSound(
                    "gun_click",
                    {
                        falloff: 0.8,
                        maxRange: 48
                    }
                );
                break;
            }
            case AnimationType.ThrowableCook: {
                if (this.activeItem.defType !== DefinitionType.Throwable) {
                    console.warn(`Attempted to play throwable cooking animation with non-throwable item '${this.activeItem.idString}'`);
                    return;
                }

                this.playSound(this.activeItem.c4 ? "c4_pin" : "throwable_pin");

                const def = this.activeItem;
                const projImage = this.images.weapon;
                const pinImage = this.images.altWeapon;

                projImage.visible = true;
                if (def.animation.pinImage) {
                    pinImage.setFrame(def.animation.pinImage);
                    pinImage.setPos(35, 0);
                    pinImage.setZIndex(ZIndexes.Players + 1);
                }

                let frame = def.animation.cook.cookingImage ?? def.animation.liveImage;
                if (typeof frame !== "string") {
                    frame = frame.frames[0];
                }

                if (this.halloweenThrowableSkin && !def.noSkin) {
                    frame += "_halloween";
                }

                this.updateFistsPosition(false);
                projImage.setFrame(frame);

                this.anims.leftFist = Game.addTween({
                    target: this.images.leftFist,
                    to: { x: 35, y: 0 },
                    duration: def.cookTime / 2,
                    onComplete: () => {
                        this.anims.leftFist = Game.addTween({
                            target: this.images.leftFist,
                            to: Vec.scale(def.animation.cook.leftFist, PIXI_SCALE),
                            duration: def.cookTime / 2,
                            onComplete: () => {
                                this.anims.leftFist = undefined;
                            }
                        });

                        if (def.animation.pinImage) {
                            pinImage.visible = true;
                            this.anims.pin = Game.addTween({
                                target: pinImage,
                                duration: def.cookTime / 2,
                                to: {
                                    ...Vec.add(Vec.scale(def.animation.cook.leftFist, PIXI_SCALE), Vec.create(15, 0))
                                },
                                onComplete: () => {
                                    this.anims.pin = undefined;
                                }
                            });
                        }
                    }
                });

                if (def.cookable && def.animation.leverImage !== undefined) {
                    ParticleManager.spawnParticle({
                        frames: def.animation.leverImage,
                        lifetime: 600,
                        position: Vec.add(
                            this.position,
                            Vec.scale(def.animation.cook.rightFist, this.sizeMod)
                        ),
                        layer: this.layer,
                        zIndex: ZIndexes.Players + 1,
                        speed: Vec.rotate(Vec.create(8, 8), this.rotation),
                        rotation: this.rotation,
                        alpha: {
                            start: 1,
                            end: 0
                        },
                        scale: {
                            start: 0.8 * this.sizeMod,
                            end: this.sizeMod
                        }
                    });
                }

                this.anims.weapon = Game.addTween({
                    target: projImage,
                    to: { x: 25, y: 10 },
                    duration: def.cookTime / 2,
                    onComplete: () => {
                        this.anims.weapon = undefined;
                    }
                });

                this.anims.rightFist = Game.addTween({
                    target: this.images.rightFist,
                    to: { x: 25, y: 10 },
                    duration: def.cookTime / 2,
                    onComplete: () => {
                        this.anims.weapon = Game.addTween({
                            target: projImage,
                            to: Vec.scale(def.animation.cook.rightFist, PIXI_SCALE),
                            duration: def.cookTime / 2,
                            onComplete: () => {
                                this.anims.weapon = undefined;
                            }
                        });

                        this.anims.rightFist = Game.addTween({
                            target: this.images.rightFist,
                            to: Vec.scale(def.animation.cook.rightFist, PIXI_SCALE),
                            duration: def.cookTime / 2,
                            onComplete: () => {
                                this.anims.rightFist = undefined;
                            }
                        });
                    }
                });

                break;
            }
            case AnimationType.ThrowableThrow: {
                if (this.activeItem.defType !== DefinitionType.Throwable) {
                    console.warn(`Attempted to play throwable throwing animation with non-throwable item '${this.activeItem.idString}'`);
                    return;
                }
                this.playSound("throwable_throw");

                const def = this.activeItem;

                this.images.altWeapon.visible = false;
                const projImage = this.images.weapon;
                projImage.visible = false;

                projImage.setFrame(`${def.idString}${this.halloweenThrowableSkin && !def.noSkin ? "_halloween" : ""}`);

                if (!def.cookable && def.animation.leverImage !== undefined) {
                    ParticleManager.spawnParticle({
                        frames: def.animation.leverImage,
                        lifetime: 600,
                        layer: this.layer,
                        position: Vec.add(
                            this.position,
                            Vec.scale(def.animation.cook.rightFist, this.sizeMod)
                        ),
                        zIndex: ZIndexes.Players + 1,
                        speed: Vec.rotate(Vec.create(8, 8), this.rotation),
                        rotation: this.rotation,
                        alpha: {
                            start: 1,
                            end: 0
                        },
                        scale: {
                            start: 0.8 * this.sizeMod,
                            end: this.sizeMod
                        }
                    });
                }

                this.anims.rightFist?.kill();
                this.anims.leftFist?.kill();
                this.anims.weapon?.kill();

                this.anims.leftFist = Game.addTween({
                    target: this.images.leftFist,
                    to: Vec.scale(def.animation.throw.leftFist, PIXI_SCALE),
                    duration: def.throwTime,
                    onComplete: () => {
                        this.anims.leftFist = undefined;
                        projImage.setVisible(true);
                        projImage.setFrame(`${def.idString}${this.halloweenThrowableSkin && !def.noSkin ? "_halloween" : ""}`);
                        this.updateFistsPosition(true);
                    }
                });

                this.anims.rightFist = Game.addTween({
                    target: this.images.rightFist,
                    to: Vec.scale(def.animation.throw.rightFist, PIXI_SCALE),
                    duration: def.throwTime,
                    onComplete: () => {
                        this.anims.rightFist = undefined;
                    }
                });

                break;
            }
            case AnimationType.Revive: {
                this.images.weapon.setVisible(false);
                this.images.altWeapon.setVisible(false);
                this.images.muzzleFlash.setVisible(false);
                this.images.leftFist.setZIndex(4);
                this.images.rightFist.setZIndex(4);
                this.anims.leftFist = Game.addTween({
                    target: this.images.leftFist,
                    to: Vec.create(28, -45),
                    duration: 100,
                    onComplete: () => {
                        this.anims.leftFist = undefined;
                    }
                });
                this.anims.rightFist = Game.addTween({
                    target: this.images.rightFist,
                    to: Vec.create(58, 48),
                    duration: 100,
                    onComplete: () => {
                        this.anims.rightFist = undefined;
                    }
                });
                break;
            }
        }
    }

    private readonly _bloodDecals = new Set<Particle>();
    get bloodDecals(): Set<Particle> { return this._bloodDecals; }

    hitEffect(position: Vector, angle: number, sound?: string, critType?: "mini" | "crit"): void {
        if (!Game.gameOver) {
            SoundManager.play(
                sound ?? `${
                    this.activeDisguise
                        ? MaterialSounds[this.activeDisguise.material]?.hit ?? this.activeDisguise.material
                        : "player"
                }_hit_${randomBoolean() ? "1" : "2"}`,
                {
                    position,
                    falloff: 0.2,
                    maxRange: 96,
                    layer: this.layer
                }
            );
        }

        let particle = this.activeDisguise
            ? (this.activeDisguise.frames?.particle ?? `${this.activeDisguise.idString}_particle`)
            : "blood_particle";

        if (this.activeDisguise?.particleVariations) particle += `_${random(1, this.activeDisguise.particleVariations)}`;

        if (critType !== undefined) {
            let frame: string;
            switch (critType) {
                case "mini": {
                    frame = "minicrit_text";
                    break;
                }
                case "crit": {
                    frame = "crit_text";
                    break;
                }
            }

            const This = this;
            const offset = -5;
            const speed = -2;
            ParticleManager.spawnParticle({
                frames: frame,
                zIndex: ZIndexes.Players + 0.5,
                rotation: 0,
                layer: this.layer,
                position: Vec.addComponent(this.position, 0, offset),
                lifetime: 1000,
                tint: 0xffff00,
                scale: {
                    start: 3,
                    end: 2.7
                },
                alpha: {
                    start: 1,
                    end: 0
                },
                speed: Vec.create(0, speed),
                ...(critType === "crit"
                    ? {
                        onUpdate(particle, interp) {
                            particle.image.tint = new Color({ h: Numeric.lerp(120, 0, interp ** 0.8), s: 100, l: 50 });
                            particle.position.x = This.position.x;
                            particle.position.y = This.position.y + offset + speed * interp;
                        }
                    }
                    : {
                        onUpdate(particle, interp) {
                            particle.image.tint = new Color({ h: Numeric.lerp(60, 30, interp ** 0.8), s: 100, l: 50 });
                            particle.position.x = This.position.x;
                            particle.position.y = This.position.y + offset + speed * interp;
                        }
                    }
                )
            });
        }

        ParticleManager.spawnParticle({
            frames: particle,
            zIndex: ZIndexes.Players + 0.5,
            layer: this.layer,
            position,
            lifetime: 1000,
            scale: {
                start: 0.5 * this.sizeMod,
                end: this.sizeMod
            },
            alpha: {
                start: 1,
                end: 0
            },
            speed: Vec.fromPolar(angle, randomFloat(0.5, 1))
        });

        if (GameConsole.getBuiltInCVar("cv_cooler_graphics") && !this.downed) {
            const isOnWater = this.floorType === FloorNames.Water;
            this._bloodDecals.add(
                ParticleManager.spawnParticle({
                    frames: "blood_particle",
                    zIndex: ZIndexes.Decals,
                    layer: this.layer,
                    position: randomPointInsideCircle(position, 2.5),
                    lifetime: 60000 * (isOnWater ? 0.1 : 1),
                    scale: randomFloat(0.8, 1.6),
                    alpha: {
                        start: isOnWater ? 0.5 : 1,
                        end: 0,
                        ease: EaseFunctions.expoIn
                    },
                    speed: Vec.create(0, 0),
                    tint: isOnWater ? 0xaaffff : 0xeeeeee,
                    onDeath: self => {
                        this._bloodDecals.delete(self);
                    }
                })
            );

            if (Skins.reify(this._skin).hideBlood || Math.random() > 0.6) return;

            const bodyBlood = new SuroiSprite("blood_particle");

            bodyBlood.position = randomPointInsideCircle(Vec.create(0, 0), 45);
            bodyBlood.rotation = randomRotation();
            bodyBlood.scale = randomFloat(0.4, 0.8);

            this.images.blood.addChild(bodyBlood);

            // eslint-disable-next-line @typescript-eslint/no-unused-expressions
            setTimeout(() => { bodyBlood.destroyed || bodyBlood.destroy(); }, 30000);
        }
    }

    destroy(): void {
        super.destroy();

        const { images, emote, teammateName, anims, tfMarkedForDeathEffect } = this;

        images.aimTrail?.destroy();
        images.vest.destroy();
        images.body.destroy();
        images.leftFist.destroy();
        images.rightFist.destroy();
        images.leftLeg?.destroy();
        images.rightLeg?.destroy();
        images.tfBlueprint?.destroy();
        images.tfPlacementHelper?.destroy();
        images.tfWireframe?.destroy();
        images.tfYoinkTracer?.destroy();
        images.tfBuildingClearance?.destroy();
        images.backpack.destroy();
        images.helmet.destroy();
        images.weapon.destroy();
        images.altWeapon.destroy();
        images.muzzleFlash.destroy();
        images.waterOverlay.destroy();
        images.blood.destroy();
        images.disguiseSprite?.destroy();

        emote.image.destroy();
        emote.background.destroy();
        emote.container.destroy();

        teammateName?.text.destroy();
        teammateName?.badge?.destroy();
        teammateName?.container.destroy();

        tfMarkedForDeathEffect.container.destroy();
        tfMarkedForDeathEffect.image.destroy();

        anims.emoteHide?.kill();
        anims.waterOverlay?.kill();
        anims.emote?.kill();
        anims.leftFist?.kill();
        anims.rightFist?.kill();
        anims.weapon?.kill();
        anims.muzzleFlashFade?.kill();
        anims.muzzleFlashRecoil?.kill();

        images.backMeleeSprite?.destroy();

        this.healingParticlesEmitter.destroy();
        this._tfSpeedBoostEffect?.destroy();
        this._tfSpeedBoostEffect = undefined;
        this._tfSbTrailPoints.length = 0;
        this._tfSbTrailOffsets.length = 0;
        this._tfCritParticlesEmitter?.destroy();
        this._tfCritParticlesEmitter = undefined;
        this._tfFireParticlesEmitter?.destroy();
        this._tfFireParticlesEmitter = undefined;
        this._tfTeleFxManager.destroy();
        this._tfEurekaEffectAnimManager.destroy();
        this.actionSound?.stop();
        clearInterval(this.bleedEffectInterval);
        if (this.isActivePlayer) $("#action-container").hide();
    }
}
