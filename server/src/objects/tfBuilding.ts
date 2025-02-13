import { ObjectCategory } from "@common/constants";
import { TFBuildings, TFBuildingType, TFTeleporterConstants, TFTeleporterState, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData } from "@common/definitions/tfBuildings";
import { type Hitbox } from "@common/utils/hitbox";
import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import type { Rest, Timeout } from "@common/utils/misc";
import type { FullData } from "@common/utils/objectsSerializations";
import { idxOfTeam, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../game";
import { BaseGameObject, type DamageParams } from "./gameObject";
import type { Player } from "./player";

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
}

export abstract class TFBuilding<Type extends TFBuildingType = TFBuildingType> extends BaseGameObject.derive(ObjectCategory.TFBuilding) {
    override readonly fullAllocBytes = 16;
    override readonly partialAllocBytes = 16;
    override readonly damageable = true;
    collidable = true;

    override readonly type = ObjectCategory.TFBuilding;

    override readonly hitbox: Hitbox;

    specificData: TFBuildingSvData[Type];

    health: number;
    readonly tfTeam: TFTeamObj;

    private _level!: number;
    get level(): number { return this._level; }
    set level(level: number) {
        this._level = level;
        this._levelData = this.definition.levels[level];
        if (this.levelData === undefined) {
            throw new RangeError(`Level ${level} '${this.definition.idString}' doesn't exist`);
        }
    }

    private _levelData!: TFBuildingLevelData<Type>;
    get levelData(): TFBuildingLevelData<Type> { return this._levelData; }

    static create<Type extends TFBuildingType = TFBuildingType>(
        type: Type,
        ...args: Rest<ConstructorParameters<typeof TFBuilding<Type>>>
    ): TFBuilding<Type> {
        const def = TFBuildings.reify(type);
        switch (type) {
            case TFBuildingType.TeleEntrance: {
                // @ts-expect-error silly
                return new TFTeleporterEntrance(def, ...args);
            }
            case TFBuildingType.TeleExit: {
                // @ts-expect-error silly
                return new TFTeleporterExit(def, ...args);
            }
        }
        throw new Error("Shouldn't get here!");
    }

    constructor(
        readonly definition: TFBuildingDefinitionSpecific<Type>,
        readonly game: Game,
        readonly owner: Player,
        level: number,
        position: Vector,
        layer?: number
    ) {
        super(game, position);

        this.layer = layer ?? 0;
        this.level = level;

        this.tfTeam = this.owner.tfTeam;
        this.rotation = 0;

        this.hitbox = this.levelData.hitbox.transform(position);
        this.health = this.levelData.maxHealth;

        this.specificData = this.getSpecificData();
    }

    abstract getSpecificData(): TFBuildingSvData[Type];

    update(): void { /* noop */ }

    damage(params: DamageParams): void {
        if (
            this.game.pluginManager.emit("tf_building_will_damage", {
                tfBuilding: this,
                ...params
            }) !== undefined
        ) {
            return;
        }

        if ((this.health -= params.amount) < 0) {
            this.die();
        }
        this.setPartialDirty();

        this.game.pluginManager.emit("tf_building_did_damage", {
            tfBuilding: this,
            ...params
        });
    }

    die(): void {
        this.health = 0;
        this.dead = true;
        this.collidable = false;
        this.owner.buildings.delete(this.definition.idString);
        this.setDirty();
    }

    protected abstract getSerializationSpecificData(): TFBuildingDataMap[Type];

    get data(): FullData<ObjectCategory.TFBuilding> {
        const serializationData = this.getSerializationSpecificData();
        return {
            definition: this.definition,
            health: this.health / this.levelData.maxHealth,
            dead: this.dead,
            level: this.level,
            specificData: serializationData,
            full: {
                position: this.position,
                rotation: this.rotation,
                layer: this.layer,
                tfTeamIdx: idxOfTeam(this.tfTeam)
            }
        };
    }
}

abstract class TFTeleporter<
    TeleType extends TFBuildingType.TeleEntrance | TFBuildingType.TeleExit = TFBuildingType.TeleEntrance | TFBuildingType.TeleExit
> extends TFBuilding<TeleType> {
    override readonly collidable = false;

    constructor(
        definition: TFBuildingDefinitionSpecific<TeleType>,
        game: Game,
        owner: Player,
        level: number,
        position: Vector,
        layer?: number
    ) {
        super(definition, game, owner, level, position, layer);

        const other = this.owner.buildings.get(
            this.definition.idString === TFBuildingType.TeleEntrance
                ? TFBuildingType.TeleExit
                : TFBuildingType.TeleEntrance
        ) as TFTeleporterEntrance;

        if (other !== undefined) {
            other.specificData.other = this as unknown as TFTeleporterExit;
            this.specificData.other = other;

            if (this.level !== other.level) {
                Logger.warn(`Mismatched teleporter levels (${this.level} and ${other.level}). Taking highest level.`);
                this.level = other.level = Numeric.max(this.level, other.level);
            }

            this.setState(TFTeleporterState.Activating);
            this.markAsActiveIn(TFTeleporterConstants.activationTime);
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

        const other = this.specificData.other;
        if (other?.dead !== false) return;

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

    override die(): void {
        super.die();

        const other = this.specificData.other;
        if (other !== undefined) {
            other.setDirty();
            other._markActiveTimeout?.kill();
            other.specificData.state = TFTeleporterState.Inactive;
            other.specificData.other = undefined;
            other.level = 0;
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
            && (
                (
                    this.game.teamMode
                        ? this.owner.teamID === player.teamID
                        : this.owner === player
                ) || (
                    this.tfTeam === player.tfTeam
                )
            )
            && this.hitbox.collidesWith(player.hitbox)
            && Vec.squaredLength(player.movementVector) <= TFTeleporterConstants.sqSpeedCap;
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.TeleEntrance] {
        return {
            state: this.specificData.state,
            otherPos: this.specificData.other?.position
        };
    }

    override update(): void {
        if (this.specificData.state !== TFTeleporterState.Active) { return; }

        if (this.specificData.teleportTarget !== undefined) {
            const [target, time] = this.specificData.teleportTarget;

            if (this._isValidTeleportTarget(target)) {
                if (this.game.now - time >= TFTeleporterConstants.standstill) {
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    const other = this.specificData.other!;

                    this.setState(TFTeleporterState.Teleporting);

                    this.game.addTimeout(
                        () => {
                            this.specificData.teleportTarget = undefined;
                            target.position = Vec.clone(other.position);
                            target.updateObjects = true;
                            target.setPartialDirty();
                            this.game.grid.updateObject(target);
                            this.setState(TFTeleporterState.Teleported);

                            this.game.addTimeout(
                                () => {
                                    this.setState(TFTeleporterState.Recharging);
                                    this.markAsActiveIn(this.levelData.rechargeTime);
                                }, TFTeleporterConstants.teleportedAnimTme
                            );
                        },
                        TFTeleporterConstants.teleportDelay
                    );
                }
                return;
            }

            this.specificData.teleportTarget = undefined;
        }

        for (const entity of this.game.grid.intersectsHitbox(this.hitbox)) {
            if (
                !entity.isPlayer
                || !this._isValidTeleportTarget(entity)
            ) continue;

            this.specificData.teleportTarget = [entity, this.game.now];
            break;
        }
    }
}

class TFTeleporterExit extends TFTeleporter<TFBuildingType.TeleExit> {
    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.TeleExit] {
        return {
            state: this.specificData.state,
            hasOther: this.specificData.other !== undefined
        };
    }

    override update(): void { /* noop */ };
}
