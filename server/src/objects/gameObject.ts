import type { ObjectCategory } from "@common/constants";
import { Layer } from "@common/constants";
import { Explosions } from "@common/definitions/explosions";
import type { WeaponDefinition } from "@common/definitions/loots";
import type { TFDamageConds } from "@common/definitions/statusFX";
import { TFBuildings } from "@common/definitions/tf/tfBuildings";
import { DamageSources } from "@common/packets/killPacket";
import { makeGameObjectTemplate } from "@common/utils/gameObject";
import type { Hitbox } from "@common/utils/hitbox";
import { ItemType } from "@common/utils/objectDefinitions";
import { ObjectSerializations, type FullData } from "@common/utils/objectsSerializations";
import { SuroiByteStream } from "@common/utils/suroiByteStream";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../game";
import type { GunItem } from "../inventory/gunItem";
import type { MeleeItem } from "../inventory/meleeItem";
import type { ThrowableItem } from "../inventory/throwableItem";
import type { Building } from "./building";
import type { DeathMarker } from "./deathMarker";
import type { Decal } from "./decal";
import type { Explosion } from "./explosion";
import type { Loot } from "./loot";
import type { Obstacle } from "./obstacle";
import type { Parachute } from "./parachute";
import type { Player } from "./player";
import type { Projectile } from "./projectile";
import type { SyncedParticle } from "./syncedParticle";
import type { TFBuilding } from "./tfBuilding";

export interface ObjectMapping {
    [ObjectCategory.Player]: Player
    [ObjectCategory.Obstacle]: Obstacle
    [ObjectCategory.DeathMarker]: DeathMarker
    [ObjectCategory.Loot]: Loot
    [ObjectCategory.Building]: Building
    [ObjectCategory.Decal]: Decal
    [ObjectCategory.Parachute]: Parachute
    [ObjectCategory.Projectile]: Projectile
    [ObjectCategory.SyncedParticle]: SyncedParticle
    [ObjectCategory.TFBuilding]: TFBuilding
}

export type GameObject = ObjectMapping[ObjectCategory];

export interface DamageParams {
    readonly amount: number
    readonly source?: GameObject
        | DamageSources.Gas
        | DamageSources.Airdrop
        | DamageSources.BleedOut
        | DamageSources.FinallyKilled
        | DamageSources.TFTelefrag
        | DamageSources.TFBleeding
        | DamageSources.TFAfterburn
    readonly tfTelefragger?: Player
    readonly useAltFrame?: boolean
    readonly tfAttributes?: TFDamageConds
    readonly weaponUsed?: GunItem | MeleeItem | ThrowableItem | Explosion | TFBuilding
}

export type CollidableGameObject<
    Cat extends ObjectCategory = ObjectCategory,
    HitboxType extends Hitbox = Hitbox
> = ObjectMapping[Cat] & { readonly hitbox: HitboxType };

export abstract class BaseGameObject<Cat extends ObjectCategory = ObjectCategory> extends makeGameObjectTemplate() {
    declare readonly abstract type: Cat;
    // doesn't get forwarded from makeGameObjectTemplate for some reason

    readonly abstract fullAllocBytes: number;
    readonly abstract partialAllocBytes: number;

    readonly id: number;
    readonly game: Game;

    _position: Vector;
    get position(): Vector { return this._position; }
    set position(position: Vector) { this._position = position; }

    _rotation = 0;
    get rotation(): number { return this._rotation; }
    set rotation(rotation: number) { this._rotation = rotation; }

    velocity = Vec.create(0, 0);

    damageable = false;
    dead = false;

    private _layer: Layer = Layer.Ground;
    get layer(): Layer { return this._layer; }
    set layer(value: Layer) { this._layer = value; }

    abstract hitbox?: Hitbox;

    private _fullStream?: SuroiByteStream | undefined;
    get fullStream(): SuroiByteStream { return this._fullStream ??= new SuroiByteStream(new ArrayBuffer(this.fullAllocBytes)); }

    private _partialStream?: SuroiByteStream | undefined;
    get partialStream(): SuroiByteStream { return this._partialStream ??= new SuroiByteStream(new ArrayBuffer(this.partialAllocBytes)); }

    constructor(game: Game, position: Vector) {
        super();

        this.id = game.nextObjectID;
        this.game = game;
        this._position = position;
        this.setDirty();
    }

    serializeFull(): void {
        this.serializePartial();
        const stream = this.fullStream;
        stream.index = 0;
        ObjectSerializations[this.type].serializeFull(stream, this.data);
    }

    serializePartial(): void {
        const stream = this.partialStream;
        stream.index = 0;

        stream.writeObjectId(this.id);
        stream.writeObjectType(this.type);

        ObjectSerializations[this.type].serializePartial(stream, this.data);
    }

    /**
     * Sets this object as fully dirty
     *
     * This means all the serialization data will be sent
     * to clients on the next update
     */
    setDirty(): void {
        this.game.fullDirtyObjects.add(this);
    }

    /**
     * Sets this object as partially dirty
     *
     * This means the partial data will be sent to clients
     * on the next update
     */
    setPartialDirty(): void {
        this.game.partialDirtyObjects.add(this);
    }

    abstract damage(params: DamageParams): void;

    abstract get data(): FullData<Cat>;
}

export function itemToDamageSource({ definition }: NonNullable<DamageParams["weaponUsed"]>): DamageSources {
    if (Explosions.hasString(definition.idString)) return DamageSources.Explosion;
    if (TFBuildings.hasString(definition.idString)) return DamageSources.TFBuilding;
    switch ((definition as WeaponDefinition).itemType) {
        case ItemType.Gun: return DamageSources.Gun;
        case ItemType.Melee: return DamageSources.Melee;
        case ItemType.Throwable: return DamageSources.Throwable;
    }
    throw new Error("unknown item for damage source");
}
