import type { Layer } from "../constants";
import { CircleHitbox, type Hitbox } from "../utils/hitbox";
import { DefinitionType, ObjectDefinitions } from "../utils/objectDefinitions";
import type { Vector } from "../utils/vector";

export const enum TFBuildingType {
    TeleEntrance = "tf_tele_entrance",
    TeleExit = "tf_tele_exit"
}

/*

   [ START ]
       |
       v
    Inactive - "other" built -> Activating
                                    |
   teleportDelay - Teleporting  activationTime
        |             ^             |
        v             |             v
    Recharging  player on entry - Active
        |                           ^
        |___________________________|

*/

export enum TFTeleporterState {
    Inactive,
    Active,
    Activating,
    Teleporting,
    Teleported,
    Recharging
}

export const TFTeleporterConstants = {
    /**
     * Time it takes for a teleporter to activate
     */
    activationTime: 3000,
    /**
     * Players above this speed are ineligible for teleportation
     */
    sqSpeedCap: 0.005 ** 2,
    /**
     * The duration of the teleporting animation (timer starts
     * when the player is moved). Recharge time is added onto this
     */
    teleportedAnimTme: 450,
    /**
     * The time for which someone must stand still on a teleporter
     * before the teleportation process begins
     */
    standstill: 250,
    /**
     * The time between the teleportation process starting and the
     * player being moved
     */
    teleportDelay: 250
};

export interface TFBuildingDataMap {
    [TFBuildingType.TeleEntrance]: {
        state: TFTeleporterState
        otherPos?: Vector
    }
    [TFBuildingType.TeleExit]: {
        state: TFTeleporterState
        hasOther: boolean
    }
}

export interface TFBuildingDefMap {
    [TFBuildingType.TeleEntrance]: {
        readonly rechargeTime: number
    }
    [TFBuildingType.TeleExit]: object
}

export type TFBuildingNetData<Type extends TFBuildingType> = {
    readonly definition: TFBuildingDefinitionSpecific<Type>
    readonly health: number
    readonly dead: boolean
    // max: 127
    readonly level: number
    readonly specificData: TFBuildingDataMap[Type]
    readonly full?: {
        readonly position: Vector
        readonly rotation: number
        readonly layer: Layer
        readonly tfTeamIdx: number
    }
};

export type TFBuildingDefinition = TFBuildingDefinitionSpecific<TFBuildingType>;

export type TFBuildingDefinitionSpecific<Type extends TFBuildingType> = {
    readonly idString: Type
    readonly name: string
    readonly defType: DefinitionType.TFBuilding
    readonly levels: ReadonlyArray<{
        readonly hitbox: Hitbox
        readonly maxHealth: number
    } & TFBuildingDefMap[Type]>
    readonly noCollisions?: boolean
    readonly noBulletCollision?: boolean
};

export type TFBuildingLevelData<Type extends TFBuildingType> = TFBuildingDefinitionSpecific<Type>["levels"][number];

export const TFBuildings: Omit<ObjectDefinitions<TFBuildingDefinition>, "fromString" | "fromStringSafe"> & {
    fromString<
        Type extends TFBuildingType,
        Spec extends TFBuildingDefinitionSpecific<Type> = TFBuildingDefinitionSpecific<Type>
    >(idString: Type): Spec

    fromStringSafe<
        Type extends TFBuildingType,
        Spec extends TFBuildingDefinitionSpecific<Type> = TFBuildingDefinitionSpecific<Type>
    >(idString: Type): Spec | undefined
} = new ObjectDefinitions<TFBuildingDefinition>([
    {
        idString: TFBuildingType.TeleEntrance,
        name: "Teleporter Entrance",
        defType: DefinitionType.TFBuilding,
        levels: [
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 150,
                rechargeTime: 10e3
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 180,
                rechargeTime: 5e3
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 216,
                rechargeTime: 3e3
            }
        ],
        noCollisions: true
    },
    {
        idString: TFBuildingType.TeleExit,
        name: "Teleporter Exit",
        defType: DefinitionType.TFBuilding,
        levels: [
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 150
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 180
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 216
            }
        ],
        noCollisions: true
    }
]);
