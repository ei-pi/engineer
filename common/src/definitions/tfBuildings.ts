import type { Layer } from "../constants";
import { GameConstants, ZIndexes } from "../constants";
import { CircleHitbox, type Hitbox } from "../utils/hitbox";
import { Angle } from "../utils/math";
import { DefinitionType, ObjectDefinitions } from "../utils/objectDefinitions";
import type { Vector } from "../utils/vector";
import { Vec } from "../utils/vector";
import type { BulletDefinition } from "./bullets";

export const enum TFBuildingType {
    TeleEntrance = "tf_tele_entrance",
    TeleExit = "tf_tele_exit",
    Sentry = "tf_sentry"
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

export const enum TFSentryState {
    Idle,
    Targeting,
    Attacking,
    Disabled
}

export const enum TFSentryAnimation {
    Firing,
    FiringAlt,
    DryFiring,
    DryFiringAlt,
    RocketFire,
    DryRocketFire
}

export const TFSentryConstants = {
    /**
     * When idling, how long (in ms) does is take the sentry to go from
     * one end of its idle rotation to the other end
     */
    scanTime: 2000,
    /**
     * The maximum deviation from 0° the sentry will turn to while idling & scanning
     */
    scanArc: Angle.degreesToRadians(45),
    /**
     * After losing a target, the sentry will remain pointed in that direction for this
     * many milliseconds
     */
    lingerTime: 800,
    /**
     * The maximum rotational speed (in radians per millisecond) that the
     * sentry can spin (relevant when snapping to a target)
     */
    maxTurnSpeed: Angle.degreesToRadians(270) / 1e3,
    /**
     * The maximum distance (in game units) at which a sentry can target players automatically
     */
    detectionRadius: 1100 / 49 * 4.5,

    // wrangler stuff
    /**
     * Fire delay is multiplied by this constant when firing under the effects of the Wrangler
     */
    wranglerFireSpeedMult: 0.5,
    /**
     * Fire delay for rockets is multiplied by this constant when firing under the effects of the Wrangler
     */
    wranglerRocketFireSpeedMult: 2.25 / 3.06,
    /**
     * After the Wrangler is stowed (either by switching to another weapon, dropping the Wrangler, or dying),
     * for how long is the sentry disabled?
     */
    wranglerDisableTime: 3e3,
    /**
     * Multiplies both incoming damage and repairs
     */
    wranglerDamageMod: 1 / 3,
    /**
     * Bonus to the Widowmaker for attacking the same target as your sentry gun
     */
    widowmakerDamageBonus: 1.1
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
    [TFBuildingType.Sentry]: {
        state: TFSentryState
        angle: number
        wrangled: boolean
        animations?: TFSentryAnimation[]
        aimPoint?: Vector
        angleTarget: number
    }
}

export interface TFBuildingDefMap {
    [TFBuildingType.TeleEntrance]: {
        readonly rechargeTime: number
    }
    [TFBuildingType.TeleExit]: object
    [TFBuildingType.Sentry]: {
        readonly fireDelay: number
        readonly spawnLocation: Vector
        readonly alternateBarrels: boolean
        readonly capacity: number
        readonly rockets?: {
            readonly location: Vector
            readonly fireDelay: number
            readonly capacity: number
        }
        readonly laserSpot: Vector
    }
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
        readonly killfeedFrame?: string
    } & TFBuildingDefMap[Type]>
    readonly noCollisions?: boolean
    readonly noBulletCollision?: boolean
    readonly zIndex?: ZIndexes
};

export type TFBuildingLevelData<Type extends TFBuildingType> = TFBuildingDefinitionSpecific<Type>["levels"][number];

type TFDefinitions = Omit<ObjectDefinitions<TFBuildingDefinition>, "fromString" | "fromStringSafe"> & {
    fromString<Type extends TFBuildingType, Spec extends TFBuildingDefinitionSpecific<Type> = TFBuildingDefinitionSpecific<Type>>(
        idString: Type
    ): Spec

    fromStringSafe<Type extends TFBuildingType, Spec extends TFBuildingDefinitionSpecific<Type> = TFBuildingDefinitionSpecific<Type>>(
        idString: Type
    ): Spec | undefined
};

export const TFBuildings: TFDefinitions = new ObjectDefinitions<TFBuildingDefinition>([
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
        noCollisions: true,
        zIndex: ZIndexes.ObstaclesLayer1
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
        noCollisions: true,
        zIndex: ZIndexes.ObstaclesLayer1
    },
    {
        idString: TFBuildingType.Sentry,
        name: "Sentry",
        defType: DefinitionType.TFBuilding,
        levels: [
            {
                hitbox: new CircleHitbox(5),
                maxHealth: 150,
                fireDelay: 200,
                spawnLocation: Vec.create(4.8, -0.5),
                alternateBarrels: false,
                capacity: 150,
                laserSpot: Vec.create(3.0185, 1.2)
            },
            {
                hitbox: new CircleHitbox(6),
                maxHealth: 180,
                fireDelay: 100,
                spawnLocation: Vec.create(8.25, -3.638),
                alternateBarrels: true,
                capacity: 200,
                laserSpot: Vec.create(-2.2, -1.03)
            },
            {
                hitbox: new CircleHitbox(6.5),
                maxHealth: 216,
                fireDelay: 100,
                spawnLocation: Vec.create(8.25, -3.638),
                alternateBarrels: true,
                capacity: 200,
                rockets: {
                    location: Vec.create(-1.3355, -0.935),
                    fireDelay: 3060,
                    capacity: 20
                },
                laserSpot: Vec.create(-0.747, 3.05)
            }
        ],
        noCollisions: false,
        zIndex: ZIndexes.ObstaclesLayer1
    }
]);

export const tfSentryBullet: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_bullet`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 16,
    obstacleMultiplier: 1,
    speed: 0.45,
    range: TFSentryConstants.detectionRadius,
    tfTeamSensitive: {
        color: {
            saturation: 50,
            lightness: 80
        },
        saturatedColor: {
            saturation: 100,
            lightness: 80
        }
    }
};

export const tfSentryBulletWrangled: BulletDefinition = {
    ...tfSentryBullet,
    idString: `${tfSentryBullet.idString}_wrangled`,
    speed: 0.35,
    range: TFSentryConstants.detectionRadius * 2
};

export const tfSentryRocket: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_rocket`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 20,
    obstacleMultiplier: 1,
    speed: 0.1,
    range: 150,
    onHitExplosion: "tf_sentry_rocket_explosion",
    explodeOnImpact: true,
    tracer: {
        image: "tf_sentry_rocket"
    },
    followTrail: {
        offset: Vec.create(-5.5, 0),
        jitter: 0.5,
        lifetime: 500,
        alpha: {
            start: 0.7,
            end: 0
        },
        tint: 0x606060
    }
};

export const tfSentryRocketWrangled: BulletDefinition = {
    ...tfSentryRocket,
    idString: `${tfSentryRocket.idString}_wrangled`,
    range: GameConstants.player.maxMouseDist,
    allowRangeOverride: true
};

export const tfShortCircuitNrgBall: BulletDefinition = {
    idString: "tf_short_circuit_nrg_ball",
    name: "Short Circuit",
    defType: DefinitionType.Bullet,
    damage: 15,
    obstacleMultiplier: 1,
    speed: 0.1,
    range: 150,
    noReflect: true,
    tracer: {
        image: "short_circuit_nrg_ball"
    },
    onHitExplosion: "tf_sc_nrg_ball_explosion",
    tfTeamSensitive: "static"
};
