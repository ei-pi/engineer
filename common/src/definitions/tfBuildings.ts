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
     * The time it takes for a teleporter to recharge
     * after teleporting someone
     */
    rechargeTime: 3000,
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

export type TFBuildingNetData<Type extends TFBuildingType> = {
    readonly definition: TFBuildingDefinition & { readonly idString: Type }
    readonly health: number
    readonly dead: boolean
    readonly specificData: TFBuildingDataMap[Type]
    readonly full?: {
        readonly position: Vector
        readonly rotation: number
        readonly layer: Layer
        readonly tfTeamIdx: number
    }
};

export interface TFBuildingDefinition {
    readonly idString: TFBuildingType
    readonly name: string
    readonly defType: DefinitionType.TFBuilding
    readonly hitbox: Hitbox
    readonly maxHealth: number
    readonly noCollisions?: boolean
    readonly noBulletCollision?: boolean
}

export const TFBuildings = new ObjectDefinitions<TFBuildingDefinition>([
    {
        idString: TFBuildingType.TeleEntrance,
        name: "Teleporter Entrance",
        defType: DefinitionType.TFBuilding,
        hitbox: new CircleHitbox(4),
        maxHealth: 150,
        noCollisions: true
    },
    {
        idString: TFBuildingType.TeleExit,
        name: "Teleporter Exit",
        defType: DefinitionType.TFBuilding,
        hitbox: new CircleHitbox(4),
        maxHealth: 150,
        noCollisions: true
    }
]);
