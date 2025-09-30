import { FlyoverPref, ObjectCategory } from "@common/constants";
import type { BulletDefinition } from "@common/definitions/bullets";
import { StatusFXIds } from "@common/definitions/statusFX";
import { TFBuildings, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFDispenserConstants, TFSentryAnimation, TFSentryConstants, TFSentryState, TFTeleporterConstants, TFTeleporterState } from "@common/definitions/tf/tfConstants";
import { tfMiniSentryBullet, tfMiniSentryBulletWrangled, tfSentryBullet, tfSentryBulletWrangled, tfSentryRockets, tfSentryRocketsWrangled } from "@common/definitions/tf/tfEntities";
import { DamageSources, KillPacket } from "@common/packets/killPacket";
import type { Orientation } from "@common/typings";
import { CircleHitbox, RectangleHitbox, type Hitbox } from "@common/utils/hitbox";
import { adjacentOrEqualLayer } from "@common/utils/layer";
import { Logger } from "@common/utils/logging";
import { Angle, Geometry, HALF_PI, Numeric, τ } from "@common/utils/math";
import { Queue, type Mutable, type Rest, type Timeout } from "@common/utils/misc";
import { type ReifiableDef } from "@common/utils/objectDefinitions";
import type { FullData } from "@common/utils/objectsSerializations";
import { randomFloat } from "@common/utils/random";
import { areFriendlyPlayers, idxOfTeam, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../game";
import type { NavArea } from "../navigation/navArea";
import { BaseGameObject, itemToDamageSource, type DamageParams, type GameObject } from "./gameObject";
import { type Player } from "./player";

export interface TFBuildingSvData {
    [TFBuildingType.TeleEntrance]: {
        other?: TFTeleporterExit
        state: TFTeleporterState
        teleportTarget?: readonly [Player, number]
        //                         ^^^^^^  ^^^^^^
        //                  player (duh)    timestamp
    }
    [TFBuildingType.TeleExit]: {
        other?: TFTeleporterEntrance
        state: TFTeleporterState
    }
    [TFBuildingType.Sentry]: {
        state: TFSentryState
        angle: number
        aimPoint?: Vector
    }
    [TFBuildingType.Dispenser]: {
        enabled: boolean
        metal: number
    }
}

export type TFBuildingForType<Type extends TFBuildingType> = {
    [TFBuildingType.TeleEntrance]: TFTeleporterEntrance
    [TFBuildingType.TeleExit]: TFTeleporterExit
    [TFBuildingType.Sentry]: TFSentry
    [TFBuildingType.Dispenser]: TFDispenser
}[Type];

export abstract class TFBuilding<Type extends TFBuildingType = TFBuildingType> extends BaseGameObject.derive(ObjectCategory.TFBuilding) {
    override readonly fullAllocBytes: number = 24;
    override readonly partialAllocBytes: number = 24;
    override readonly damageable = true;
    collidable = true;

    override readonly type = ObjectCategory.TFBuilding;
    readonly tag: Type;

    protected _hitbox: Hitbox;
    get hitbox(): Hitbox { return this._hitbox; }
    set hitbox(hitbox: Hitbox) {
        if (this._hitbox === hitbox) return;

        this._hitbox = hitbox;

        // this is mildly bad! so try not to change hitboxes too often…
        // (should only happen on level changes & construction)
        // there's also only a basic self-assignability test, because Hitbox
        // has no comparison operation…
        // so if that's important, do the equality check before calling this setter

        for (const obj of this.game.grid.intersectsHitbox(hitbox, this.layer)) {
            if (!obj.isLoot) continue;

            if (this.definition.noCollisions) {
                if (hitbox.collidesWith(obj.hitbox)) {
                    obj.velocity = Vec.scale(Vec.normalize(Vec.sub(obj.position, this.position)), 1e-2);
                }
            } else {
                obj.velocity = Vec.scale(Vec.normalize(Vec.sub(obj.position, this.position)), 1e-4);
            }

            obj.forceUpdate = true;
        }
    }

    override get position(): Vector { return this._position; }
    override set position(position: Vector) {
        this._position = position;
        this.hitbox = this.levelData.hitbox.transform(this.position);
    }

    readonly isMini: boolean = false;

    specificData: TFBuildingSvData[Type];

    protected _health = 0;
    get health(): number { return this._health; }
    set health(value: number) {
        this._health = value;
        this.owner.dirty.tfHudDirty = true;
    }

    readonly tfTeam: TFTeamObj;

    deathTime?: number;

    upgradeTarget = Infinity;
    upgradeProgress = 0;

    startHealth = 1;
    constructing = true;

    isBeingHauled = false;
    redeployData?: {
        readonly level: number
        readonly health: number
    };

    constructionProgress = 0;
    readonly constructionBoosts = new Map<number, number>();
    readonly constructionTimeTarget: number;

    upgradeStart?: number;
    get upgrading(): boolean { return this.upgradeStart !== undefined; }

    protected _level!: number;
    get level(): number { return this._level; }
    set level(level: number) {
        if (this.isMini && level !== 0) {
            Logger.warn(`Trying to set a mini building's level to ${level}; ignored`);
        }

        this._level = level;
        this._levelData = this.isMini
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            ? this.definition.mini!
            : this.definition.levels[level];

        if (this.levelData === undefined) {
            throw new RangeError(`Level ${level} '${this.tag}' doesn't exist`);
        }

        this.upgradeTarget = this._level < this.maxLevel
            ? this.definition.levels[this._level + 1].upgradeCost
            : Infinity;
    }

    readonly maxLevel: number;

    protected _levelData!: TFBuildingLevelData<Type>;
    get levelData(): TFBuildingLevelData<Type> { return this._levelData; }

    private _kills = 0;
    get kills(): number { return this._kills; }
    set kills(value: number) {
        this._kills = value;
        this.owner.dirty.tfHudDirty = true;
    }

    get height(): number {
        switch (this.definition.allowFlyover) {
            case FlyoverPref.Always:
                return 0.2;
            case FlyoverPref.Never:
                return Infinity;
            case FlyoverPref.Sometimes:
            default:
                return 0.5;
        }
    }

    static create<Type extends TFBuildingType = TFBuildingType>(
        type: ReifiableDef<TFBuildingDefinitionSpecific<Type>>,
        ...args: Rest<ConstructorParameters<typeof TFBuilding<Type>>>
    ): TFBuildingForType<Type> {
        const def = TFBuildings.reify(type);
        switch (def.idString) {
            case TFBuildingType.TeleEntrance: {
                // @ts-expect-error silly
                return new TFTeleporterEntrance(def, ...args);
            }
            case TFBuildingType.TeleExit: {
                // @ts-expect-error silly
                return new TFTeleporterExit(def, ...args);
            }
            case TFBuildingType.Sentry: {
                // @ts-expect-error silly
                return new TFSentry(def, ...args);
            }
            case TFBuildingType.Dispenser: {
                // @ts-expect-error silly
                return new TFDispenser(def, ...args);
            }
        }
        throw new Error("Shouldn't get here!");
    }

    static createMini<Type extends TFBuildingType = TFBuildingType>(
        type: ReifiableDef<TFBuildingDefinitionSpecific<Type>>,
        ...args: Rest<ConstructorParameters<typeof TFBuilding<Type>>>
    ): TFBuildingForType<Type> {
        const def = TFBuildings.reify(type);
        switch (def.idString) {
            case TFBuildingType.Sentry: {
                // @ts-expect-error silly
                return new TFMiniSentry(def, ...args);
            }
            case TFBuildingType.TeleEntrance:
            case TFBuildingType.TeleExit:
            case TFBuildingType.Dispenser: {
                throw new Error(`No known 'mini' variant for building '${def.idString}'; did you forget to create a class for it?`);
            }
        }
        throw new Error("Shouldn't get here!");
    }

    /**
     * If this TFBuilding has the given tag, return it as its correctly-narrowed type. If not, return `undefined`.
     *
     * Similar to `dynamic_cast`
     */
    castTo<Target extends TFBuildingType = TFBuildingType>(tag: Target): TFBuildingForType<Target> | undefined {
        // ts flags this comparison as "no overlap between Type and Target", which is like
        // what lmao

        if (this.tag as unknown === tag) {
            return this as unknown as TFBuildingForType<Target>;
        }
    }

    lastNavArea: NavArea | undefined;

    constructor(
        readonly definition: TFBuildingDefinitionSpecific<Type>,
        readonly game: Game,
        readonly owner: Player,
        position: Vector,
        rotation: number,
        level?: number,
        layer?: number
    ) {
        super(game, position);

        this.tag = this.definition.idString;
        this.lastUpdate = this.game.now;

        this.layer = layer ?? 0;
        this.constructionTimeTarget = definition.constructionTime;

        this.tfTeam = this.owner.tfTeam;
        this.rotation = rotation;

        this.maxLevel = definition.levels.length - 1;

        this.health = this.startHealth;
        if (level === undefined) {
            this.doInitialConstruct();
        } else {
            this.level = level;
            this.health = this.levelData.maxHealth;
            this.constructing = false;
            this.upgradeProgress = 0;
        }
        this._hitbox = this.levelData.hitbox.transform(position);
        this.lastNavArea = game.map.navMesh.getClosestNavArea(position);

        this.specificData = this.getSpecificData();
    }

    doInitialConstruct(): void {
        this.upgradeStart = this.game.now;
        this.constructing = true;
        this.level = 0;
        this.constructionProgress = 0;
        this.isBeingHauled = false;
        if (this.redeployData === undefined) {
            this.upgradeProgress = 0;
        } else {
            this.lastUpdate = this.game.now;
        }

        this.health = this.startHealth;
        this.hitbox = this.levelData.hitbox.transform(this.position);

        this.setPartialDirty();
    }

    abstract getSpecificData(): TFBuildingSvData[Type];

    canInteract(player: Player): boolean {
        return !this.upgrading
            && !this.dead
            && !this.constructing
            && !this.isBeingHauled
            && !player.downed
            && !player.dead
            && !player.tfPdaActive
            && player.tfHaulingBuilding === undefined
            && !player.hasAction()
            && this.owner === player;
    }

    /**
     * Precondition: `this.canInteract(this.owner)` is true
     */
    interact(): void {
        if (this.game.pluginManager.emit("tf_building_will_start_hauling", this) !== undefined) return;

        const owner = this.owner;
        owner.tfHaulingBuilding = this;
        owner.tfHaulingMini = this.isMini;
        owner.dirty.tfPlacing = true;
        owner.dirty.tfPlacementValid = true;
        owner.cancelReload();
        owner.inventory.setActiveWeaponIndex(2);
        owner.setDirty();

        this.isBeingHauled = true;
        this.game.updateObjects = true;
        this.game.grid.removeObject(this);
        this.redeployData = {
            level: this._level,
            health: this.health
        };
        this.setDirty();

        this.game.pluginManager.emit("tf_building_did_start_hauling", this);
    }

    protected _endLevelChangeTimeout?: Timeout;
    /**
     * Takes care of upgrading this building, calling {@link _startLevelChange()} and scheduling a call to {@link _endLevelChange}
     */
    doUpgrade(): void {
        if (this.dead) return;
        if (this.upgrading) {
            Logger.warn(`Building '${this.definition.idString}' is already upgrading; did you accidentally call this method twice? (ignoring extra call)`);
            return;
        }

        if (this._level === this.maxLevel) {
            Logger.warn(`Tried to upgrade a building '${this.definition.idString}' which is already at max level! (${this.maxLevel})`);
            return;
        }

        const redeployData = this.redeployData;
        const redeploying = redeployData !== undefined;

        this.upgradeStart = this.game.now;
        ++this.level;
        if (!redeploying) {
            this.health = this.levelData.maxHealth;
            this.upgradeTarget = this._level < this.maxLevel
                ? this.definition.levels[this._level + 1].upgradeCost
                : Infinity;
            this.upgradeProgress = 0;
        }

        this.hitbox = this.levelData.hitbox.transform(this.position);

        this._startLevelChange();
        this._endLevelChangeTimeout = this.game.addTimeout(() => {
            this._endLevelChange();
            this._endLevelChangeTimeout = undefined;
            this.upgradeStart = undefined;

            if (redeploying) {
                if (this.level < redeployData.level) {
                    this.doUpgrade();
                } else {
                    this.redeployData = undefined;
                }
            }
            this.setPartialDirty();
        }, TFConstants.upgradeAnimTime);

        this.setPartialDirty();
    }

    /**
     * Method called by {@link doUpgrade()} which is responsible for initiating the
     * upgrade process. This is followed by a delay (regulated by {@linkcode TFConstants.upgradeAnimTime}),
     * after which {@link _endLevelChange()} will be called.
     *
     * Usually, the division of logic between this method and the other is not important; however,
     * implementors should be aware that {@link _endLevelChange()} will be called even
     * if the building dies during the upgrade process. This is done to allow subclasses to perform
     * appropriate cleanup, but means that implementors must correctly check for it.
     */
    protected abstract _startLevelChange(): void;

    /**
     * Method called when the building has finished upgrading. By this point, both {@link doUpgrade()}
     * and {@link _startLevelChange()} should have been called in the past. This method is meant to
     * perform any "activation" logic that should run after the building has finished its upgrade
     * animation and is ready to function.
     *
     * Implementors should be aware that {@link _endLevelChange()} will be called even
     * if the building dies during the upgrade process. This is done to allow subclasses to perform
     * appropriate cleanup, but means that implementors must correctly check for it.
     */
    protected _endLevelChange(): void {
        this.owner.dirty.tfHudDirty = true;
    }

    /**
     * A method that will be called when this building finishes constructing
     */
    protected _onFinishedBuild(): void {
        this.game.pluginManager.emit("tf_building_did_finish_construction", this);

        this.constructing = false;
        this.constructionBoosts.clear();
        this.upgradeStart = undefined;
        this.owner.dirty.tfHudDirty = true;

        if (this.redeployData === undefined) {
            this.health = Numeric.min(this.levelData.maxHealth, this.health);
        }
    }

    disabled = false;
    protected _reenableTimeout?: Timeout | undefined;

    /**
     * Mark this building as 'disabled', whatever that may mean. Subclasses
     * should override this method; the base class method simply sets the `disabled`
     * flag
     *
     * @param reenableIn A time, in milliseconds, after which the building should be
     *                   re-enabled through a call to {@link enable()}. If unspecified,
     *                   no scheduling is made
     */
    disable(reenableIn?: number): void {
        this.disabled = true;

        if (reenableIn === undefined) return;

        this._reenableTimeout?.kill();
        this._reenableTimeout = this.game.addTimeout(() => this.enable(), reenableIn);
    }

    /**
     * Unmark this building as 'disabled', whatever that may mean. Subclasses
     * should override this method; the base class method simply sets the `disabled`
     * flag
     */
    enable(): void {
        this._reenableTimeout?.kill();
        this._reenableTimeout = undefined;
        this.disabled = false;
    }

    lastUpdate: number;
    update(): void {
        if (this.isBeingHauled) {
            this.lastUpdate = this.game.now;
            return;
        }

        const now = this.game.now;
        const dt = now - this.lastUpdate;

        if (this.upgrading) {
            const redeployData = this.redeployData;
            const redeploying = redeployData !== undefined;

            if (this.constructing) {
                const redeployBoost = this.tag === TFBuildingType.Sentry
                    ? TFConstants.redeployBoostSentry
                    : TFConstants.redeployBoostOther;

                const boostedDt = dt * (
                    1 + [...this.constructionBoosts.values()].reduce(
                        (acc, val) => acc + val,
                        (this.isMini ? TFConstants.miniBuildingBoost : 0)
                        + (
                            redeploying && this._level === 0
                                ? redeployBoost
                                : 0
                        )
                    )
                );

                this.constructionProgress += boostedDt;

                // source:
                // Uncle Dane, "Healing Redeploying Buildings: What's The Deal? [Outdated]"
                // https://www.youtube.com/watch?v=xGufBYLAKv0
                // despite the 'outdated' tag, the only outdated part is the mentioned bug;
                // all the other stuff about the rules regarding healing redeploying buildings
                // is okay
                // complementary TF2 wiki link
                // https://wiki.teamfortress.com/wiki/Buildings#Hauling

                const healthLimit = redeploying
                    ? redeployData.health
                    : this.levelData.maxHealth;

                const gain = redeploying
                    ? boostedDt * redeployBoost * this.levelData.maxHealth / this.constructionTimeTarget
                    : boostedDt * (healthLimit - this.startHealth) / this.constructionTimeTarget;

                this.health = Numeric.min(
                    healthLimit,
                    this.health + gain
                );

                if (this.constructionProgress >= this.constructionTimeTarget) {
                    this._onFinishedBuild();

                    if (redeploying) {
                        if (this._level < redeployData.level) {
                            this.doUpgrade();
                        } else {
                            this.redeployData = undefined;
                        }
                    }
                }
            }

            this.setPartialDirty();
        }

        const { gas } = this.game;
        if (gas.isInGas(this.position)) {
            if (gas.doDamage) {
                this.damage({
                    amount: gas.scaledDamage(this.position) * 3,
                    source: DamageSources.Gas
                });
            }
        }

        if (
            this.dead
            && now - (this.deathTime ?? Infinity) > TFConstants.buildingGibFadeTime
        ) {
            this.game.removeObject(this);
        }

        this.lastUpdate = now;
    }

    handleFriendlyCollision(target: Player): void {
        const timeDiff = this.game.now - (target.tfEnteredBuilding ?? this.game.now);
        const gracePeriod = 500;
        if (timeDiff > gracePeriod) {
            const diff = Vec.normalize(Vec.sub(target.position, this.position));
            target.tfBuildingPushForce = Vec.scale(diff, 0.01);
        }
    }

    damage(params: DamageParams): void {
        if (
            // hack to make the rescue ranger work, delegate all logic to the plugin
            this.game.pluginManager.emit("tf_building_will_damage", {
                tfBuilding: this,
                params
            }) !== undefined
        ) return;

        if (this.dead) return;

        if ((this.health -= params.amount) < 0) {
            this.die(params);
        }
        this.setPartialDirty();

        this.game.pluginManager.emit("tf_building_did_damage", {
            tfBuilding: this,
            params
        });
    }

    die(params?: Omit<DamageParams, "amount"> & { readonly dropped?: boolean }): void {
        if (this.dead) return;

        this.game.pluginManager.emit("tf_building_will_destroy", {
            tfBuilding: this,
            params
        });

        if (this.owner.tfHaulingBuilding === this) {
            this.owner.exitTFHaulingState();
        }

        this.owner.dirty.tfHudDirty = true;
        this._reenableTimeout?.kill();
        this._reenableTimeout = undefined;

        this.health = 0;
        this.dead = true;
        this.upgradeStart = undefined;
        this.constructing = false;
        this.constructionBoosts.clear();
        this.collidable = false;
        this.owner.tfBuildings.delete(this.definition.idString);
        this.deathTime = this.game.now;
        this.setDirty();

        if (params !== undefined) {
            const { source, weaponUsed } = params;

            const packet = KillPacket.create({
                victimId: this.owner.id,
                tfBuildingTarget: this.definition,
                killed: true,
                tfDroppedBuilding: params.dropped,
                useAltFrame: params.useAltFrame
            });

            if (weaponUsed !== undefined) {
                packet.weaponUsed = weaponUsed.definition;
                packet.damageSource = itemToDamageSource(weaponUsed);
            }

            if (
                source === DamageSources.Gas
                || source === DamageSources.Airdrop
                || source === DamageSources.TFTelefrag
            ) {
                packet.damageSource = source;
                if (source === DamageSources.TFTelefrag) {
                    const tfTelefragger = params.tfTelefragger;
                    if (tfTelefragger !== undefined) {
                        packet.attackerId = tfTelefragger.id;
                    } // else { <invalid state> }
                }
            } else if (source instanceof BaseGameObject && (source?.isPlayer || source?.isTFBuilding)) {
                const player = source?.isPlayer ? source : source.owner;

                if (source.isTFBuilding && !source.isMini) {
                    packet.tfBuildingLevel = source.level;
                }

                packet.attackerId = player.id;

                player.tfMetal = Numeric.min(
                    player.tfMetal + TFConstants.metalOnBuildingDestroy * ((this.redeployData?.level ?? this._level) / 2 + 1),
                    TFConstants.maxMetal
                );
            } // else { <invalid state> }

            this.game.packets.push(packet);
        }

        this.game.pluginManager.emit("tf_building_did_destroy", {
            tfBuilding: this,
            params
        });
    }

    protected abstract getSerializationSpecificData(): TFBuildingDataMap[Type];

    get data(): FullData<ObjectCategory.TFBuilding> {
        const serializationData = this.getSerializationSpecificData();
        return {
            definition: this.definition,
            health: this.health / (
                this.isMini
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    ? this.definition.mini!
                    : this.definition.levels[this.redeployData?.level ?? this.level]
            ).maxHealth,
            dead: this.dead,
            level: this.level,
            upgradeAnimProgress: this.upgradeStart !== undefined
                ? this.constructing
                    ? this.constructionProgress / this.constructionTimeTarget
                    : (this.game.now - this.upgradeStart) / TFConstants.upgradeAnimTime
                : undefined,
            upgradeTarget: this.redeployData?.level,
            specificData: serializationData,
            full: {
                position: this.position,
                rotation: this.rotation,
                layer: this.layer,
                tfTeamIdx: idxOfTeam(this.tfTeam),
                ownerId: this.owner.id,
                teamId: this.owner.teamID ?? 0
            }
        };
    }
}

abstract class TFTeleporter<
    TeleType extends TFBuildingType.TeleEntrance | TFBuildingType.TeleExit = TFBuildingType.TeleEntrance | TFBuildingType.TeleExit
> extends TFBuilding<TeleType> {
    protected _reducedCost = false;
    get reducedCost(): boolean { return this._reducedCost; }
    set reducedCost(value: boolean) {
        if (this._reducedCost === value) return;

        this._reducedCost = value;

        if (this._level < this.maxLevel) {
            this.upgradeTarget = this.definition.levels[this._level + 1].upgradeCost * (this.reducedCost ? TFConstants.eurekaEffectTeleporterCostMult : 1);
        }
    }

    constructor(
        definition: TFBuildingDefinitionSpecific<TeleType>,
        game: Game,
        owner: Player,
        position: Vector,
        rotation: number,
        level?: number,
        layer?: number
    ) {
        super(definition, game, owner, position, rotation, level, layer);

        this.collidable = false;
    }

    protected override _onFinishedBuild(): void {
        super._onFinishedBuild();

        const other = this.owner.tfBuildings.get(
            this.tag === TFBuildingType.TeleEntrance
                ? TFBuildingType.TeleExit
                : TFBuildingType.TeleEntrance
        ) as TFTeleporterEntrance | undefined;

        const redeploying = this.redeployData !== undefined;
        if (other?.constructing === false) {
            if (!redeploying) {
                other.specificData.other = this as unknown as TFTeleporterExit;
                this.specificData.other = other;

                this.reducedCost = other.reducedCost = (this._reducedCost || other._reducedCost);
            }

            if (this.level < other.level) {
                this.doUpgrade();
            } else if (!other.upgrading && !other.isBeingHauled) {
                this.upgradeProgress = other.upgradeProgress;
                this.setPartialDirty();
                if (!this.disabled) {
                    this.setState(TFTeleporterState.Activating);
                    this.markAsActiveIn(TFTeleporterConstants.activationTime);
                }
            } else {
                this._markActiveTimeout?.kill();
                other._markActiveTimeout?.kill();
            }
        }
    }

    override getSpecificData(): TFBuildingSvData[TeleType] {
        return {
            state: TFTeleporterState.Inactive
        };
    }

    /**
     * Utility method to set both this teleporter's state and the
     * other teleporter's state (if it exists), as well as marking
     * both as partially dirty
     *
     * @param state The state to switch to. No validation performed.
     */
    setState(state: TFTeleporterState): void {
        if (this.dead) return;
        this.specificData.state = state;
        this.setPartialDirty();

        this._markActiveTimeout?.kill();
        const other = this.specificData.other;
        if (other?.dead !== false) return;

        other._markActiveTimeout?.kill();
        other.specificData.state = state;
        other.setPartialDirty();
    }

    _markActiveTimeout?: Timeout;

    protected markAsActiveIn(delay: number): void {
        if (this.dead) return;

        const other = this.specificData.other;
        if (other === undefined) return;

        this._markActiveTimeout?.kill();
        this._markActiveTimeout = this.game.addTimeout(() => {
            if (
                this.specificData.other !== other
                || this.dead
                || other.dead
                || this.upgrading
                || other.upgrading
                || this.isBeingHauled
                || other.isBeingHauled
                || other.specificData.other !== this as TFTeleporter
                || (
                    this.specificData.state !== TFTeleporterState.Activating
                    && this.specificData.state !== TFTeleporterState.Recharging
                )
                || (
                    other.specificData.state !== TFTeleporterState.Activating
                    && other.specificData.state !== TFTeleporterState.Recharging
                )
            ) { return; }

            this.setState(TFTeleporterState.Active);
        }, delay);
    }

    override interact(): void {
        super.interact();
        this.setState(TFTeleporterState.Inactive);
    }

    override doUpgrade(): void {
        super.doUpgrade();

        if (this._reducedCost) {
            this.upgradeTarget *= TFConstants.eurekaEffectTeleporterCostMult;
        }
    }

    _upgradeAnimTimeout?: Timeout;

    protected _startLevelChange(): void {
        this.owner.dirty.tfHudDirty = true;
        this.setState(TFTeleporterState.Activating);

        const other = this.specificData.other;
        if (other !== undefined) {
            if (other.level === this._level - 1 && !other.upgrading && !other.isBeingHauled) {
                other.doUpgrade();
            }

            this.markAsActiveIn(TFTeleporterConstants.activationTime);
        } else {
            this._upgradeAnimTimeout = this.game.addTimeout(
                () => {
                    this._upgradeAnimTimeout = undefined;
                    const other = this.specificData.other;
                    if (other === undefined) {
                        this._markActiveTimeout?.kill();
                        this._markActiveTimeout = undefined;
                        this.setState(TFTeleporterState.Inactive);
                    } else if (!other.upgrading && !other.isBeingHauled) {
                        this.markAsActiveIn(0);
                    }
                },
                TFTeleporterConstants.activationTime
            );
        }
    }

    protected _endLevelChange(): void {
        super._endLevelChange();

        const other = this.specificData.other;
        if (other !== undefined) {
            if (this.level < other.level) {
                this._markActiveTimeout?.kill();
                this._markActiveTimeout = undefined;
                if (this.redeployData === undefined) {
                    setImmediate(() => this.doUpgrade());
                }
            }
        }
    }

    override die(params?: Omit<DamageParams, "amount"> & { readonly dropped?: boolean }): void {
        super.die(params);

        const other = this.specificData.other;
        if (other !== undefined) {
            other.setDirty();
            other._markActiveTimeout?.kill();
            other._markActiveTimeout = undefined;

            const entrance = this instanceof TFTeleporterEntrance ? this : other as TFTeleporterEntrance;

            entrance._doTeleportTimeout?.kill();
            entrance._doTeleportTimeout = undefined;

            entrance._startRechargeTimeout?.kill();
            entrance._startRechargeTimeout = undefined;
            entrance.rechargeStart = undefined;

            entrance._upgradeAnimTimeout?.kill();
            entrance._upgradeAnimTimeout = undefined;

            entrance.teleportCount = 0;

            other.specificData.state = TFTeleporterState.Inactive;
            other.specificData.other = undefined;
            other.level = 0;
            other.reducedCost = false;
            other.upgradeProgress = 0;
            other.health = Numeric.min(other.health, other.levelData.maxHealth);
            this.specificData.other = undefined;
        }
        this._markActiveTimeout?.kill();
        this.specificData.state = TFTeleporterState.Inactive;
    }
}

class TFTeleporterEntrance extends TFTeleporter<TFBuildingType.TeleEntrance> {
    private _isValidTeleportTarget(player: Player): boolean {
        return !player.dead
            && !player.disconnected
            && !player.tfEurekaEffectTeleporting
            && areFriendlyPlayers(this.owner, player)
            && this.hitbox.collidesWith(player.hitbox)
            && Vec.squaredLength(player.velocity) <= TFTeleporterConstants.sqSpeedCap;
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.TeleEntrance] {
        return {
            state: this.specificData.state,
            otherPos: this.specificData.other?.position,
            teleportCount: this.teleportCount
        };
    }

    _doTeleportTimeout?: Timeout;
    _startRechargeTimeout?: Timeout;

    rechargeStart?: number;

    private _teleportCount = 0;
    get teleportCount(): number { return this._teleportCount; }
    set teleportCount(value: number) {
        this._teleportCount = value;
        this.owner.dirty.tfHudDirty = true;
    }

    protected override _startLevelChange(): void {
        this.disable();
        super._startLevelChange();
    }

    override interact(): void {
        this.disable();
        this.disabled = false;
        super.interact();
    }

    protected oldState = TFTeleporterState.Inactive;
    override disable(reenableIn?: number): void {
        super.disable(reenableIn);

        this._doTeleportTimeout?.kill();
        this._doTeleportTimeout = undefined;

        this._markActiveTimeout?.kill();
        this._markActiveTimeout = undefined;

        this._startRechargeTimeout?.kill();
        this._startRechargeTimeout = undefined;
        this.rechargeStart = undefined;

        this._upgradeAnimTimeout?.kill();
        this._upgradeAnimTimeout = undefined;

        this.setState(TFTeleporterState.Inactive);

        const teleportTarget = this.specificData.teleportTarget;
        if (teleportTarget !== undefined) {
            teleportTarget[0].tfIsBeingTeleported = false;
        }
        this.specificData.teleportTarget = undefined;
    }

    override enable(): void {
        const hasOther = this.specificData.other !== undefined;
        if (hasOther) {
            this.setState(TFTeleporterState.Activating);
            this.markAsActiveIn(TFTeleporterConstants.activationTime);
        } else {
            this.setState(TFTeleporterState.Inactive);
        }
    }

    override update(): void {
        super.update();
        if (
            this.specificData.state !== TFTeleporterState.Active
            || this.dead
            || this.upgrading
        ) return;

        if (this.specificData.teleportTarget !== undefined) {
            const [target, time] = this.specificData.teleportTarget;

            if (this._isValidTeleportTarget(target)) {
                if (this.game.now - time >= TFTeleporterConstants.standstill) {
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    const other = this.specificData.other!;

                    this.setState(TFTeleporterState.Teleporting);

                    if (this._doTeleportTimeout !== undefined) {
                        Logger.warn(`Somehow, a teleport timeout was already present; possible state corruption. (id: ${this.id})`);
                        this._doTeleportTimeout.kill();
                    }

                    this._doTeleportTimeout = this.game.addTimeout(
                        () => {
                            this._doTeleportTimeout = undefined;
                            this.specificData.teleportTarget = undefined;
                            ++this.teleportCount;

                            target.teleportTo(Vec.clone(other.position));
                            target.rotation = other.rotation;
                            target.layer = other.layer;
                            target.tfIsBeingTeleported = false;
                            target.tfDoTeleportFx = true;
                            target.forceRotation = true;

                            // telefragging
                            for (const player of this.game.grid.intersectsHitbox(target.hitbox, target.layer)) {
                                // ignore this object if
                                if (
                                    !player.isPlayer                              // it's not a player
                                    || player.dead                                // they're dead
                                    || areFriendlyPlayers(player, target)         // they're friendly
                                    || !player.hitbox.collidesWith(target.hitbox) // the hitboxes aren't intersecting
                                ) continue;

                                // telefrag
                                player.health = 0;
                                player.piercingDamage({
                                    amount: Infinity,
                                    source: DamageSources.TFTelefrag,
                                    tfTelefragger: target
                                });
                            }

                            this.game.grid.updateObject(target);
                            this.setState(TFTeleporterState.Teleported);

                            if (this._startRechargeTimeout !== undefined) {
                                Logger.warn(`Somehow, a 'start recharge' timeout was already present; possible state corruption. (id: ${this.id})`);
                                this._startRechargeTimeout.kill();
                            }

                            this.owner.dirty.tfHudDirty = true;
                            this.rechargeStart = this.game.now;
                            this._startRechargeTimeout = this.game.addTimeout(
                                () => {
                                    this._startRechargeTimeout = undefined;
                                    this.rechargeStart = undefined;
                                    this.setState(TFTeleporterState.Recharging);
                                    this.markAsActiveIn(this.levelData.rechargeTime);
                                },
                                TFTeleporterConstants.teleportedAnimTme
                            );
                        },
                        TFTeleporterConstants.teleportDelay
                    );
                }
                return;
            }

            target.tfIsBeingTeleported = false;
            this.specificData.teleportTarget = undefined;
        }

        for (const entity of this.game.grid.intersectsHitbox(this.hitbox, this.layer)) {
            if (
                !entity.isPlayer
                || entity.tfIsBeingTeleported
                || !this._isValidTeleportTarget(entity)
            ) continue;

            this.specificData.teleportTarget = [entity, this.game.now];
            entity.tfIsBeingTeleported = true;
            break;
        }
    }
}

class TFTeleporterExit extends TFTeleporter<TFBuildingType.TeleExit> {
    override interact(): void {
        super.interact();

        const other = this.specificData.other;
        other?.disable();
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.TeleExit] {
        return {
            state: this.specificData.state,
            hasOther: this.specificData.other !== undefined
        };
    }
}

class TFSentry extends TFBuilding<TFBuildingType.Sentry> {
    protected _lastFire = -1;
    protected _lastRocketFire = -1;

    protected _aimPoint?: Vector;
    protected _target?: readonly [Player | TFBuilding, number];
    //                            ^^^^^^^^^^^^^^^^^^^  ^^^^^^
    //                          target obj              sq. dist.
    getTarget(): Player | TFBuilding | undefined { return this._target?.[0]; }

    protected _angleTarget = 0;
    protected _reachedAngleTarget = false;

    protected _targetLastSeen?: number;
    protected _transitioningToIdle = false;

    protected _currentAngularSpeed: number;
    protected readonly maxTurnSpeed: number;

    protected readonly bulletDef: BulletDefinition;
    protected readonly wrangledBulletDef: BulletDefinition;
    protected readonly rocketDef: BulletDefinition;
    protected readonly wrangledRocketDef: BulletDefinition;

    protected _detectionHitbox = new CircleHitbox(TFSentryConstants.detectionRadius, this.position);
    get detectionHitbox(): CircleHitbox { return this._detectionHitbox; }

    protected readonly _animationsToPlay: TFSentryAnimation[] = [];

    override get position(): Vector { return this._position; }
    override set position(position: Vector) {
        if (this._position === position) return;

        super.position = position;
        this._detectionHitbox = new CircleHitbox(TFSentryConstants.detectionRadius, this.position);
    }

    protected readonly _sqDetection = TFSentryConstants.detectionRadius ** 2;

    protected _useAlt = false;

    ammo: number;
    rockets: number;

    activeWranglerShield = false;
    isWrangled = false;
    doWranglerAttack = false;
    doWranglerAttackAlt = false;

    doBeep = false;

    constructor(
        definition: TFBuildingDefinitionSpecific<TFBuildingType.Sentry>,
        game: Game,
        owner: Player,
        position: Vector,
        rotation: number,
        level?: number,
        layer?: number
    ) {
        super(definition, game, owner, position, rotation, level, layer);

        this.maxTurnSpeed = TFSentryConstants.maxTurnSpeed;
        this._currentAngularSpeed = this.maxTurnSpeed;

        this.ammo = this.levelData.capacity;
        this.rockets = this.levelData.rockets?.capacity ?? 0;

        this.bulletDef = tfSentryBullet;
        this.wrangledBulletDef = tfSentryBulletWrangled;
        this.rocketDef = tfSentryRockets;
        this.wrangledRocketDef = tfSentryRocketsWrangled;
    }

    protected _onFinishedBuild(): void {
        super._onFinishedBuild();
        if (this._wantsToWrangleAfterConstruction) {
            this.startWrangle();
        }
    }

    protected _wantsToWrangleAfterConstruction = false;

    wrangleAfterConstruction(value = true): void {
        this._wantsToWrangleAfterConstruction = value;
    }

    startWrangle(): void {
        if (this.constructing) {
            this.wrangleAfterConstruction(true);
            return;
        }

        this.activeWranglerShield = true;
        this.isWrangled = true;
        this.specificData.state = TFSentryState.Idle;
        this._wranglerRebootTimer?.kill();
        this._wranglerRebootTimer = undefined;
    }

    protected _wranglerRebootTimer?: Timeout;
    endWrangle(): void {
        if (this.constructing) {
            this.wrangleAfterConstruction(false);
            return;
        }

        this.isWrangled = false;
        this._attacking = false;
        this.specificData.state = TFSentryState.Disabled;
        this.setPartialDirty();

        if (this._wranglerRebootTimer !== undefined) return;
        this._wranglerRebootTimer = this.game.addTimeout(() => {
            if (this.dead) return;

            this.activeWranglerShield = false;
            this._wranglerRebootTimer = undefined;
            this.specificData.state = TFSentryState.Idle;
        }, TFSentryConstants.wranglerDisableTime);
    }

    override disable(reenableIn?: number): void {
        super.disable(reenableIn);

        this._attacking = false;
        this.specificData.state = TFSentryState.Disabled;
        this.specificData.aimPoint = undefined;
        this.setPartialDirty();
    }

    override enable(): void {
        super.enable();

        this.specificData.state = TFSentryState.Idle;
        this.setPartialDirty();
    }

    private _doWranglerUpdate(): void {
        this.specificData.state = TFSentryState.Idle;
        const aimPoint = Vec.add(this.owner.position, Vec.fromPolar(this.owner.rotation, this.owner.distanceToMouse));

        this._aimPoint = aimPoint;
        this.specificData.angle = this._angleTarget = Math.atan2(aimPoint.y - this.position.y, aimPoint.x - this.position.x) - this.rotation;

        if (this.doWranglerAttack) {
            this.specificData.state = TFSentryState.Attacking;
            this._startBulletAttack(true);
        } else {
            clearInterval(this._autofireTimeout);
            this._autofireTimeout = undefined;
        }

        if (this.doWranglerAttackAlt && this.levelData.rockets !== undefined) {
            this.specificData.state = TFSentryState.Attacking;
            this._startRocketAttack(true);
        } else {
            clearInterval(this._rocketFireTimeout);
            this._rocketFireTimeout = undefined;
        }
    }

    startWranglerAttacking(): void {
        this.doWranglerAttack = true;
        this.specificData.state = TFSentryState.Attacking;
    }

    stopWranglerAttacking(): void {
        this.doWranglerAttack = false;
        if (!this.doWranglerAttackAlt) this.specificData.state = TFSentryState.Idle;
    }

    startWranglerAttackingAlt(): void {
        this.doWranglerAttackAlt = true;
        this.specificData.state = TFSentryState.Attacking;
    }

    stopWranglerAttackingAlt(): void {
        this.doWranglerAttackAlt = false;
        if (!this.doWranglerAttack) this.specificData.state = TFSentryState.Idle;
    }

    protected override _startLevelChange(): void {
        this.owner.dirty.tfHudDirty = true;
        this.specificData.state = TFSentryState.Idle;
        this.specificData.aimPoint = undefined;
        this._attacking = false;

        this.doWranglerAttack = false;
        this.doWranglerAttackAlt = false;
        if (this.redeployData === undefined) {
            this.ammo = this.levelData.capacity;
            this.rockets = this.levelData.rockets?.capacity ?? 0;
        }

        clearInterval(this._autofireTimeout);
        this._autofireTimeout = undefined;

        clearInterval(this._rocketFireTimeout);
        this._rocketFireTimeout = undefined;

        this._lastFire = -1;
        this._lastRocketFire = -1;
        this._aimPoint = undefined;
        this._target = undefined;
    }

    protected override _endLevelChange(): void {
        super._endLevelChange();
        const beDisabled = this._wranglerRebootTimer !== undefined || this.disabled;
        if (beDisabled) {
            this.specificData.state = TFSentryState.Disabled;
        } else {
            this.specificData.state = TFSentryState.Idle;
            this.doBeep = this.redeployData === undefined || this.redeployData.level === this.level;
        }
    }

    override doInitialConstruct(): void {
        if (this.redeployData !== undefined) {
            this.constructing = false;
            if (this.isWrangled) {
                this.endWrangle();
            }
            this.activeWranglerShield = false;
            this.wrangleAfterConstruction(false);

            this.specificData.angle = 0;
            this.specificData.aimPoint = undefined;
        }

        super.doInitialConstruct();

        this._aimPoint = undefined;
        this._target = undefined;
        this.doWranglerAttack = false;
        this.doWranglerAttackAlt = false;
    }

    clearAnims(): void {
        this._animationsToPlay.length = 0;
    }

    override interact(): void {
        super.interact();

        this.specificData.state = TFSentryState.Idle;
        this.specificData.aimPoint = undefined;
        this._attacking = false;

        this.doWranglerAttack = false;
        this.doWranglerAttackAlt = false;

        clearInterval(this._autofireTimeout);
        this._autofireTimeout = undefined;

        clearInterval(this._rocketFireTimeout);
        this._rocketFireTimeout = undefined;
    }

    override update(): void {
        super.update();

        if (
            this.dead
            || this.specificData.state === TFSentryState.Disabled
            || this.disabled
            || this.upgrading
        ) return;

        // if someone can come up with a smarter thing
        // to make it not always dirty, feel free to do so
        this.setPartialDirty();

        if (this.activeWranglerShield) {
            this._doWranglerUpdate();
            return;
        }

        const targets: Array<readonly [Player | TFBuilding, number]> = [];

        candidateLoop:
        for (const cand of this.game.grid.intersectsHitbox(this._detectionHitbox, this.layer)) {
            if (
                !(cand.isPlayer || cand.isTFBuilding)
                || cand.dead
                || areFriendlyPlayers(this.owner, cand.isPlayer ? cand : cand.owner)
            ) continue;

            const sqDist = Geometry.distanceSquared(cand.position, this.position);
            if (sqDist > this._sqDetection) continue;

            // remove any targets which we don't have line-of-sight to

            // check all the objects between us and the target
            if (
                this.game.grid.testOnLine(this.position, cand.position, object => (
                    // remove the target from the list if the object in question…
                    !object.dead                                                           // isn't dead
                    && object.hitbox !== undefined                                         // has a hitbox
                    && (                                                                   // is one of the following:
                        (object.isObstacle && !object.definition.isStair)                  // a non-stair obstacle
                        || object.isBuilding                                               // a building
                        || (
                            object.isTFBuilding                                            // a tf building
                            && areFriendlyPlayers(this.owner, object.owner)                // which is friendly
                            && object !== this                                             // but not us
                        )
                        || false
                    )
                    && adjacentOrEqualLayer(this.layer, object.layer)                      // is on an adjacent or equal layer
                    && !object.definition.noCollisions                                     // has collisions
                    && object.hitbox.intersectsLine(this.position, cand.position) !== null // and blocks our line-of-sight
                ))
            ) {
                continue candidateLoop;
            }

            targets.push([cand, sqDist]);
        }

        targets.sort(([candA, distA], [candB, distB]) => {
            // prioritize players over everything
            if (candA.isPlayer && !candB.isPlayer) return -Infinity;
            if (!candA.isPlayer && candB.isPlayer) return Infinity;

            // if both players, prioritize non-disconnected player
            if (candA.isPlayer && candB.isPlayer) {
                if (candA.disconnected && !candB.disconnected) return Infinity;
                if (!candA.disconnected && candB.disconnected) return -Infinity;
            }

            // if both buildings, prioritize sentries
            if (candA.isTFBuilding && candB.isTFBuilding) {
                if (
                    candA.tag === TFBuildingType.Sentry
                    && candB.tag !== TFBuildingType.Sentry
                ) return -Infinity;
                if (
                    candA.tag !== TFBuildingType.Sentry
                    && candB.tag === TFBuildingType.Sentry
                ) return Infinity;
            }

            // same type -> sort by distance
            return distA - distB;
        });

        let lostTarget = false;
        if (targets.length === 0) {
            lostTarget = this._target !== undefined;
            if (lostTarget) {
                this._targetLastSeen = this.game.now;
                this._transitioningToIdle = true;
                this._reachedAngleTarget = false;
            }

            this.specificData.state = TFSentryState.Idle;
            this._target = undefined;
            this._aimPoint = undefined;
            this.setPartialDirty();
        } else {
            if (this.specificData.state === TFSentryState.Idle) {
                this.specificData.state = TFSentryState.Targeting;
            }
            this._target = targets[0];
        }

        DEBUG:
        if (this.specificData.state === TFSentryState.Attacking && this._aimPoint === undefined) {
            Logger.warn("Sentry set to Attacking state with no aim point");
            this.specificData.state = TFSentryState.Targeting;
        }

        DEBUG:
        if (this.specificData.state === TFSentryState.Targeting && this._target === undefined) {
            Logger.warn("Sentry set to Targeting state with no target");
            this.specificData.state = TFSentryState.Idle;
        }

        switch (this.specificData.state) {
            case TFSentryState.Idle: {
                const doLinger = lostTarget || (this.game.now - (this._targetLastSeen ?? -Infinity) <= TFSentryConstants.lingerTime);

                const baseIdle = Numeric.min(this.maxTurnSpeed, 2 * TFSentryConstants.scanArc / TFSentryConstants.scanTime);
                if (!doLinger) {
                    if (this._transitioningToIdle) {
                        this._angleTarget = Math.sign(this.specificData.angle) * TFSentryConstants.scanArc;
                        this._transitioningToIdle = this.specificData.angle !== this._angleTarget;
                        this._currentAngularSpeed = Numeric.min(this.maxTurnSpeed, 2 * baseIdle);
                    } else {
                        this._currentAngularSpeed = baseIdle;
                        if (this._reachedAngleTarget) {
                            this.doBeep = true;
                            if (this._angleTarget === TFSentryConstants.scanArc) {
                                this._angleTarget = -TFSentryConstants.scanArc;
                            } else {
                                this._angleTarget = TFSentryConstants.scanArc;
                            }
                        }
                    }
                }
                break;
            }
            case TFSentryState.Targeting:
            case TFSentryState.Attacking: {
                this._currentAngularSpeed = this.maxTurnSpeed;

                // there are a few inaccuracies here (discrepancy between sentry rotation and axis of fire)
                // but they're only noticeable when you're right up next to sentry, and at that point, it
                // doesn't matter cause you're right up next to the sentry (i.e. barrels are probably literally
                // inside you so who cares)

                // fixing it introduces a circular constraint
                // (aiming angle -> target distance -> projectile spawn point -> aiming angle)

                // validated above
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                const [obj, sqDist] = this._target!;
                const targetCenter = obj.position;

                // buildings don't move, so don't shot-lead them
                const target = obj.isTFBuilding
                    ? targetCenter
                    : Vec.addInPlace(
                        Vec.scale(
                            obj.velocity,
                            Math.sqrt(sqDist) / tfSentryBullet.speed
                        ),
                        targetCenter
                    );

                this._angleTarget = Math.atan2(target.y - this.position.y, target.x - this.position.x) - this.rotation;

                this._aimPoint = target;

                // where are we aiming right now? if it's close enough
                // to the target, fire; otherwise don't
                //
                // more specifically, consider the circle of our detection radius, and
                // draw two radii, one towards the target and another towards where
                // we're currently aiming.
                // now draw a chord between the end of those two radii
                // if that chord's length is short enough, then fire
                this.specificData.state = TFSentryConstants.detectionRadius * Math.SQRT2 * Math.sqrt(
                    1 - Math.cos(Angle.minimize(this._angleTarget, this.specificData.angle))
                ) <= 10
                    ? TFSentryState.Attacking
                    : TFSentryState.Targeting;

                this.setPartialDirty();
                break;
            }
        }

        this._reachedAngleTarget = this.specificData.angle === this._angleTarget;
        if (!this._reachedAngleTarget) {
            const maxDisplacement = this._currentAngularSpeed * this.game.dt;
            const diff = Angle.minimize(this.specificData.angle, this._angleTarget);

            if (Math.abs(diff) <= maxDisplacement) {
                this.specificData.angle = this._angleTarget;
            } else {
                this.specificData.angle += Math.sign(diff) * maxDisplacement;
            }
            this.setPartialDirty();
        }

        if (this.specificData.state === TFSentryState.Attacking) {
            this._startAttack();
        } else if (this._attacking) {
            this._attacking = false;
        }
    }

    override damage(params: DamageParams): void {
        if (this.activeWranglerShield) (params as Mutable<DamageParams>).amount *= TFSentryConstants.wranglerDamageMod;
        super.damage(params);
    }

    protected _attacking = false;

    protected _startAttack(wrangled = false): void {
        if (this._attacking) return;
        this._attacking = true;

        this._startBulletAttack(wrangled);

        if (this.levelData.rockets !== undefined) {
            this._startRocketAttack(wrangled);
        }
    }

    protected _autofireTimeout?: NodeJS.Timeout;

    protected _startBulletAttack(wrangled = false): void {
        if (this.game.now - this._lastFire <= this.levelData.fireDelay * (wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1)) return;

        this._doBulletAttack(wrangled);
    }

    protected _doBulletAttack(wrangled = false): void {
        if (this.specificData.state !== TFSentryState.Attacking || this._aimPoint === undefined) return;
        const fireDelay = this.levelData.fireDelay * (wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1);

        const _aimPoint = this._aimPoint;

        this._lastFire = this.game.now;
        let outOfAmmo = false;
        if (this.ammo-- <= 0) {
            this.ammo = 0;
            outOfAmmo = true;
        }

        this._animationsToPlay.push(
            outOfAmmo
                ? this._useAlt
                    ? TFSentryAnimation.DryFiringAlt
                    : TFSentryAnimation.DryFiring
                : this._useAlt
                    ? TFSentryAnimation.FiringAlt
                    : TFSentryAnimation.Firing
        );

        const spawnLocation = Vec.clone(this.levelData.spawnLocation);

        if (this._useAlt) {
            spawnLocation.y *= -1;
        }

        if (this.levelData.alternateBarrels) {
            this._useAlt = !this._useAlt;
        }

        const origin = Vec.add(
            this.position,
            Vec.rotate(
                spawnLocation,
                this.rotation + this.specificData.angle
            )
        );

        if (!outOfAmmo) {
            this.game.addBullet(
                this,
                this,
                {
                    idString: (wrangled ? this.wrangledBulletDef : this.bulletDef).idString,
                    position: origin,
                    rotation: Math.atan2(_aimPoint.y - origin.y, _aimPoint.x - origin.x) + HALF_PI + (wrangled ? Angle.degreesToRadians(randomFloat(-1, 1)) : 0),
                    layer: this.layer,
                    tfTeam: this.tfTeam,
                    tfAttributes: {
                        tfMiniCrit: this.owner.statusFx.hasItem(StatusFXIds.TFMiniCritBoosted),
                        tfCrit: false
                    }
                }
            );
        }
        this.setPartialDirty();

        this.owner.dirty.tfHudDirty = true;
        this.game.pluginManager.emit("tf_sentry_did_bullet_fire", this);
        clearTimeout(this._autofireTimeout);
        this._autofireTimeout = setTimeout(() => this._doBulletAttack(wrangled), fireDelay);
    }

    _rocketFireTimeout?: NodeJS.Timeout;

    /**
     * Caller's responsibility to verity that `this.levelData.rockets !== undefined`
     */
    protected _startRocketAttack(wrangled = false): void {
        // precondition
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const rocketFireDelay = this.levelData.rockets!.fireDelay * (wrangled ? TFSentryConstants.wranglerRocketFireSpeedMult : 1);
        if (this.game.now - this._lastRocketFire <= rocketFireDelay) return;

        this._doRocketAttack(wrangled);
    }

    /**
     * Caller's responsibility to verity that `this._aimPoint !== undefined`,
     * that `this.specificData.state === TFSentryState.Attacking`, and that `this.levelData.rockets !== undefined`
     */
    protected _doRocketAttack(wrangled = false): void {
        if (this.specificData.state !== TFSentryState.Attacking || this._aimPoint === undefined) return;

        const _aimPoint = this._aimPoint;

        // precondition
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const rockets = this.levelData.rockets!;

        const rocketFireDelay = rockets.fireDelay * (wrangled ? TFSentryConstants.wranglerRocketFireSpeedMult : 1);

        let outOfRockets = false;
        if (this.rockets-- <= 0) {
            this.rockets = 0;
            outOfRockets = true;
        }
        this._lastRocketFire = this.game.now;

        this._animationsToPlay.push(
            outOfRockets
                ? TFSentryAnimation.DryRocketFire
                : TFSentryAnimation.RocketFire
        );

        const spawnLocation = rockets.location;
        const fireAngle = Math.atan2(_aimPoint.y - this.position.y, _aimPoint.x - this.position.x) + HALF_PI;

        if (!outOfRockets) {
            const origin = Vec.add(
                this.position,
                Vec.rotate(
                    { x: spawnLocation.x, y: spawnLocation.y },
                    this.rotation + this.specificData.angle
                )
            );

            this.game.addBullet(
                this,
                this,
                {
                    idString: (wrangled ? this.wrangledRocketDef : this.rocketDef).idString,
                    position: origin,
                    rangeOverride: wrangled
                        ? Geometry.distance(
                            origin,
                            Vec.add(
                                this.owner.position,
                                Vec.fromPolar(this.owner.rotation, this.owner.distanceToMouse)
                            )
                        )
                        : undefined,
                    rotation: fireAngle,
                    layer: this.layer,
                    tfTeam: this.tfTeam,
                    tfAttributes: {
                        tfMiniCrit: this.owner.statusFx.hasItem(StatusFXIds.TFMiniCritBoosted),
                        tfCrit: false
                    }
                }
            );
        }

        this.setPartialDirty();

        this.owner.dirty.tfHudDirty = true;
        this.game.pluginManager.emit("tf_sentry_did_rocket_fire", this);
        clearTimeout(this._rocketFireTimeout);
        this._rocketFireTimeout = setTimeout(() => this._doRocketAttack(wrangled), rocketFireDelay);
    }

    override die(params?: Omit<DamageParams, "amount"> & { readonly dropped?: boolean }): void {
        super.die(params);
        this._aimPoint = undefined;
        this._angleTarget = 0;
        this._animationsToPlay.length = 0;
        this._target = undefined;
        this._targetLastSeen = undefined;

        this._wranglerRebootTimer?.kill();
        this._wranglerRebootTimer = undefined;

        clearInterval(this._autofireTimeout);
        this._autofireTimeout = undefined;

        clearInterval(this._rocketFireTimeout);
        this._rocketFireTimeout = undefined;
    }

    override getSpecificData(): TFBuildingSvData[TFBuildingType.Sentry] {
        return {
            state: TFSentryState.Idle,
            angle: 0
        };
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.Sentry] {
        return {
            state: this.specificData.state,
            isMini: false,
            angle: this.specificData.angle,
            activeWranglerShield: this.activeWranglerShield,
            isWrangled: this.isWrangled,
            aimPoint: this._aimPoint,
            targetId: this.specificData.state === TFSentryState.Targeting
                ? this._target?.[0].id
                : undefined,
            angleTarget: this._angleTarget,
            doBeep: this.doBeep,
            ammo: Numeric.clamp(this.ammo / this.levelData.capacity, 0, 1),
            rockets: this.levelData.rockets === undefined ? undefined : Numeric.clamp(this.rockets / this.levelData.rockets.capacity, 0, 1),
            kills: this.kills,
            animations: this._animationsToPlay.length !== 0 ? this._animationsToPlay : undefined
        };
    }
}

class TFMiniSentry extends TFSentry {
    override readonly isMini = true;

    constructor(
        definition: TFBuildingDefinitionSpecific<TFBuildingType.Sentry>,
        game: Game,
        owner: Player,
        position: Vector,
        rotation: number,
        level?: number,
        layer?: number
    ) {
        super(definition, game, owner, position, rotation, level, layer);
        // @ts-expect-error init code
        this.maxTurnSpeed *= 1.35;
        this.startHealth = 50;
        this.level = 0;
        this.health = level === undefined ? this.startHealth : this.levelData.maxHealth;

        // asserted pre-call
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        this._levelData = definition.mini!;

        this.hitbox = this.levelData.hitbox.transform(position);

        // @ts-expect-error init code
        this.bulletDef = tfMiniSentryBullet;
        // @ts-expect-error init code
        this.wrangledBulletDef = tfMiniSentryBulletWrangled;
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.Sentry] {
        return {
            ...super.getSerializationSpecificData(),
            isMini: true
        };
    }
}

interface TargetChangeLog {
    readonly target: Player
    added: boolean
}

class TFDispenserChangelogManager {
    readonly batchLimit = 11;

    readonly queue = new Queue<TargetChangeLog>();
    readonly map = new Map<Player, TargetChangeLog>();

    add(player: Player): void { this.set(player, true); }
    remove(player: Player): void { this.set(player, false); }

    clear(): void {
        while (this.queue.has()) {
            this.queue.dequeue();
        }

        this.map.clear();
    }

    set(player: Player, value: boolean): void {
        let record = this.map.get(player);
        if (record === undefined) {
            this.map.set(
                player,
                record = { target: player, added: value }
            );
            this.queue.enqueue(record);
        } else {
            record.added = value;
        }
    }

    take(): {
        readonly logs: TargetChangeLog[]
        readonly additions: number
        readonly removals: number
    } {
        const arr: TargetChangeLog[] = [];
        let additions = 0;
        let removals = 0;

        while (arr.length < this.batchLimit && this.queue.has()) {
            const record = this.queue.dequeue();
            this.map.delete(record.target);

            arr.push(record);

            // increment the correct counter, but if
            // we hit one of the thresholds, bail out
            // instantly
            if (record.added) {
                if (++additions >= 0b111) break;
            } else {
                if (++removals >= 0b111) break;
            }
        }

        return {
            logs: arr,
            additions,
            removals
        };
    }
}

class TFDispenser extends TFBuilding<TFBuildingType.Dispenser> {
    override readonly fullAllocBytes = 40;
    override readonly partialAllocBytes = 32;

    protected _detectionHitbox = new CircleHitbox(TFDispenserConstants.dispenserRange, this.position);
    protected readonly _sqDetection = TFDispenserConstants.dispenserRange ** 2;

    protected readonly targetStartTimes = new Map<Player, number>();

    override get position(): Vector { return this._position; }
    override set position(position: Vector) {
        if (this._position === position) return;

        super.position = position;
        this._detectionHitbox = new CircleHitbox(TFDispenserConstants.dispenserRange, this.position);
    }

    protected _orientation: Orientation = 0;
    get orientation(): Orientation { return this._orientation; }
    set orientation(value: Orientation) {
        if (this._orientation === value) return;

        this._orientation = value;

        if (this._levelData === undefined) return;
        this._adjustHitboxForOrientation();
    }

    override get rotation(): number { return this._rotation; }
    override set rotation(rotation: number) {
        const orientation = Math.round(Numeric.absMod(rotation, τ) / HALF_PI) as Orientation;
        rotation = Angle.orientationToRotation(orientation);
        this._rotation = rotation;

        this.orientation = orientation;
    }

    targets: Player[] = [];

    /*
        we have 32 bytes allocated, and there is an ~10 byte overhead from writing other stuff
        this means we hav 22 bytes left for ids, enough for 11 players. naively, we might think
        to send the entire list of targets to the client, but 11 can be surprisingly
        restrictive (and passing this limit also destroys the whole server instantly)
        we thus have two choices:

        a) send a list of additions and removals (basically a diff)
        b) send at most 11 players now, and send up to 11 excess players next tick (basically, batching)

        option a is probably more space efficient, since people don't tend to arrive at dispensers
        in large waves… but they could. additionally, if a player is added to a dispenser's target
        list, that change is only broadcasted once

        option b is fool-proof, given enough time; however, every partial serialization would
        invoke this procedure, and we also have to manage the backlog

        thus, we need a hybrid: send a batched diff.
        for this, we use a queue to keep track of changes. when a target is added or removed, that's
        an entry we add to the queue (we also check to see it doesn't conflict with existing entries)

        when it's time to serialize, we take the first 11 entries and send them
    */
    readonly changeManager = new TFDispenserChangelogManager();

    lastDispenserUpdate = this.game.now;
    nextDiscreteProp = 0; // ammo & metal
    metalRegenInterval = 0;

    constructor(
        definition: TFBuildingDefinitionSpecific<TFBuildingType.Dispenser>,
        game: Game,
        owner: Player,
        position: Vector,
        rotation: number,
        level?: number,
        layer?: number
    ) {
        super(
            definition,
            game,
            owner,
            position,
            rotation,
            level,
            layer
        );

        this.rotation = rotation;
    }

    protected _adjustHitboxForOrientation(): void {
        // odd orientation = 90°-like rotation
        // no need to adjust for 0° and 180°, and 270° is equivalent to 90°
        // for the purposes of adjusting the hitbox
        if ((this._orientation & 1) !== 0) {
            const prototype = this.levelData.hitbox;
            const width = prototype.max.x - prototype.min.x;
            const height = prototype.max.y - prototype.min.y;

            this.hitbox = RectangleHitbox.fromRect(height, width, this.position);
            this.game.grid.updateObject(this);
            // swapping the width and height <=> rotating by 90°
        }
    }

    override doInitialConstruct(): void {
        if (this.redeployData !== undefined) {
            this.clearTargets();
        }
        super.doInitialConstruct();
    }

    clearTargets(): void {
        for (const target of this.targets) {
            this.changeManager.remove(target);
        }

        this.targets.length = 0;
        this.targetStartTimes.clear();
    }

    protected override _onFinishedBuild(): void {
        super._onFinishedBuild();

        this.lastDispenserUpdate = this.game.now;
        this.nextDiscreteProp = this.game.now;
        this.metalRegenInterval = 0;
        this.owner.tfNextMetalRegen = Infinity;
    }

    protected override _startLevelChange(): void {
        this.owner.dirty.tfHudDirty = true;
        this.clearTargets();

        this.lastDispenserUpdate = -1;
        this.nextDiscreteProp = Infinity;
        this.metalRegenInterval = 0;

        this._adjustHitboxForOrientation();
    }

    protected override _endLevelChange(): void {
        super._endLevelChange();
        this.lastDispenserUpdate = this.game.now;
        this.nextDiscreteProp = this.game.now;
        this.metalRegenInterval = 0;
    }

    override disable(reenableIn?: number): void {
        super.disable(reenableIn);

        this.clearTargets();
        this.specificData.enabled = false;
        this.setPartialDirty();
    }

    override enable(): void {
        super.enable();

        this.clearTargets();
        this.specificData.enabled = true;
        this.lastDispenserUpdate = this.game.now;
        this.setPartialDirty();
    }

    override update(): void {
        super.update();
        if (
            !this.specificData.enabled
            || this.dead
            || this.upgrading
        ) return;

        const now = this.game.now;
        const _dt = now - this.lastDispenserUpdate;
        const dt = _dt / 1000;

        const targets = [
            ...this.game.grid.intersectsHitbox(this._detectionHitbox, this.layer)
        ].filter(
            // keep only friendly players which are in-range and not in gas
            (
                cand => cand.isPlayer
                    && !cand.dead
                    && areFriendlyPlayers(this.owner, cand)
                    && Geometry.distanceSquared(cand.position, this.position) <= this._sqDetection
            ) as (cand: GameObject) => cand is Player
        ).filter(cand => {
            // do a second filtration to remove any targets which we don't have line-of-sight to

            // check all the objects between us and the target
            // now for each of those objects…
            for (const object of this.game.grid.intersectsLine(this.position, cand.position)) {
                if (                        // …remove the target from the list if the object in question…
                    !object.dead                                                           // isn't dead
                    && object.hitbox !== undefined                                         // has a hitbox
                    && (                                                                   // is one of the following:
                        (object.isObstacle && !object.definition.isStair)                  // a non-stair obstacle
                        || object.isBuilding                                               // a building
                        || (
                            object.isTFBuilding                                            // a tf building
                            && !areFriendlyPlayers(this.owner, object.owner)               // which isn't friendly
                        )
                    )
                    && adjacentOrEqualLayer(this.layer, object.layer)                      // is on an adjacent or equal layer
                    && !object.definition.noCollisions                                     // has collisions
                    && object.hitbox.intersectsLine(this.position, cand.position) !== null // and blocks our line-of-sight
                ) return false;
            }

            return true;
        });

        const hasTargets = targets.length !== 0;

        this.metalRegenInterval += _dt;
        const doDiscreteTick = this.nextDiscreteProp <= this.game.now;
        const doMetalRegen = this.metalRegenInterval >= TFDispenserConstants.metalRegenInterval;

        // this makes it so that if no one is near the dispenser, it will "buffer" its dispensing
        // of ammo/metal, such that as soon as someone walks in range, they'll get the ammo & metal
        // if this wasn't here, then getting ammo/metal from a dispenser quickly would depend on you
        // just happening to be aligned with its timer, which is frustrating and counter-intuitive
        if (doDiscreteTick && hasTargets) {
            this.nextDiscreteProp = this.game.now + TFDispenserConstants.discretePropInterval;
        }

        if (doMetalRegen) {
            this.metalRegenInterval %= TFDispenserConstants.metalRegenInterval;
        }

        let targetsChanged = this.targets.length !== targets.length;

        const { hpRegen, adrenRegen, metalRegen, ammoRegen } = this.levelData;
        const toRemove = new Set(this.targetStartTimes.keys());

        const gas = this.game.gas;
        for (const target of targets) {
            if (this.targetStartTimes.has(target)) {
                toRemove.delete(target);
            } else {
                this.changeManager.add(target);
                this.targetStartTimes.set(target, now);
            }

            if (!gas.isInGas(target.position) && !target.downed) {
                // hp & adren (continuous)
                let toRegen = dt * hpRegen;
                if (target.statusFx.hasItem(StatusFXIds.TFOnFire)) {
                    toRegen *= 1 - this.levelData.fireRegenDecrease;

                    const extinguishTimeout = 1e3;
                    // consistently assigned above
                    /* eslint-disable @typescript-eslint/no-non-null-assertion */
                    if (
                        now - Numeric.max(
                            this.targetStartTimes.get(target)!,
                            target.statusFx.effectStartTimes.get(StatusFXIds.TFOnFire)!
                        ) > extinguishTimeout
                    ) {
                        /* eslint-enable @typescript-eslint/no-non-null-assertion */
                        target.removeAfterburn();
                        target.dirty.statusFx = true;
                        target.setPartialDirty();
                    }
                }

                target.health += toRegen;
                target.adrenaline += dt * adrenRegen;
            }

            const inventory = target.inventory;
            const maxCapacity = inventory.backpack.maxCapacity;

            if (doDiscreteTick) {
                // metal
                const oldCount = target.tfMetal;
                if (!Number.isNaN(oldCount) && Number.isFinite(oldCount)) {
                    const toRegen = Numeric.min(metalRegen * target.tfIncomingMetalPenalty, this.specificData.metal);
                    target.tfMetal = Numeric.min(oldCount + toRegen, TFConstants.maxMetal);
                    const diff = target.tfMetal - oldCount;
                    this.specificData.metal -= diff;
                    if (diff !== 0) {
                        this.setPartialDirty();
                        this.owner.dirty.tfHudDirty = true;
                    }
                }

                // ammo
                const ammoTargets = inventory
                    .weapons
                    .map(
                        item => item?.isGun
                            ? item.definition.ammoType
                            : undefined
                    )
                    .filter(i => i !== undefined);

                target.dirty.items = true;
                for (const ammoTarget of ammoTargets) {
                    const max = maxCapacity[ammoTarget];
                    if (max === undefined) continue;

                    inventory.items.setItem(
                        ammoTarget,
                        Numeric.min(
                            inventory.items.getItem(ammoTarget) + Math.ceil(max * ammoRegen),
                            max
                        )
                    );
                }
            }
        }

        if (doMetalRegen) {
            // metal regen
            if (this.specificData.metal < TFDispenserConstants.metalMaxCapacity) {
                const newCount = this.specificData.metal + this.levelData.metalRegen;
                this.specificData.metal = Numeric.min(newCount, TFDispenserConstants.metalMaxCapacity);
                this.owner.dirty.tfHudDirty = true;
                this.setPartialDirty();
            }
        }

        this.targets.length = 0;
        this.targets = targets;
        targetsChanged ||= toRemove.size !== 0;

        if (targetsChanged) {
            this.setPartialDirty();
        }

        for (const rm of toRemove) {
            this.changeManager.remove(rm);
            this.targetStartTimes.delete(rm);
        }

        this.lastDispenserUpdate = now;
    }

    override getSpecificData(): TFBuildingSvData[TFBuildingType.Dispenser] {
        return {
            enabled: true,
            metal: TFDispenserConstants.initialMetalOnBuild
        };
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.Dispenser] {
        const logs = this.changeManager.take();

        return {
            enabled: this.specificData.enabled,
            metal: this.specificData.metal,
            additions: logs.additions,
            removals: logs.removals,
            ids: logs.logs.map(v => v.target.id)
        };
    }

    override die(params?: Omit<DamageParams, "amount"> & { readonly dropped?: boolean }): void {
        super.die(params);
        this.clearTargets();
        this.owner.tfNextMetalRegen = this.game.now + TFConstants.metalRegenInterval;
    }

    override get data(): FullData<ObjectCategory.TFBuilding> {
        const base = super.data;

        return {
            ...base,
            full: {
                ...base.full,
                rotation: this.orientation
            }
        };
    }
}
