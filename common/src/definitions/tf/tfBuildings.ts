import { FlyoverPref, GameConstants, ZIndexes, type Layer } from "../../constants";
import { CircleHitbox, GroupHitbox, RectangleHitbox, type Hitbox } from "../../utils/hitbox";
import { DefinitionType, ObjectDefinitions } from "../../utils/objectDefinitions";
import { Vec, type Vector } from "../../utils/vector";
import type { BulletDefinition } from "../bullets";
import { TFBuildingType, TFSentryConstants, type TFSentryAnimation, type TFSentryState, type TFTeleporterState } from "./tfConstants";

export interface TFBuildingDataMap {
    [TFBuildingType.TeleEntrance]: {
        state: TFTeleporterState
        otherPos?: Vector
        teleportCount: number
    }
    [TFBuildingType.TeleExit]: {
        state: TFTeleporterState
        hasOther: boolean
    }
    [TFBuildingType.Sentry]: {
        state: TFSentryState
        isMini: boolean
        angle: number
        activeWranglerShield: boolean
        isWrangled: boolean
        animations?: TFSentryAnimation[]
        aimPoint?: Vector
        targetId?: number
        ammo: number // decimal
        rockets?: number // decimal
        kills: number
        angleTarget: number
        doBeep: boolean
    }
    [TFBuildingType.Dispenser]: {
        enabled: boolean
        metal: number
        additions: number // 4 bits
        removals: number // 3 bits
        ids: number[]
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
        readonly rrHitbox: Hitbox
    }
    [TFBuildingType.Dispenser]: {
        readonly hitbox: RectangleHitbox   // override
        readonly hpRegen: number           // hp/s
        readonly adrenRegen: number        // adren/s
        readonly ammoRegen: number         // fraction/s
        readonly grenadeRegen: number      // fraction/s
        readonly metalRegen: number        // metal/regen interval
        readonly fireRegenDecrease: number // fraction
    }
}

export type TFBuildingNetData<Type extends TFBuildingType> = {
    readonly definition: TFBuildingDefinitionSpecific<Type>
    readonly health: number
    readonly dead: boolean
    // max: 63
    readonly level: number
    readonly upgradeAnimProgress?: number // decimal
    readonly upgradeTarget?: number // for redeploying buildings; what level are we going towards?
    readonly specificData: TFBuildingDataMap[Type]
    readonly full?: {
        readonly position: Vector
        readonly rotation: number
        readonly layer: Layer
        readonly tfTeamIdx: number
        readonly ownerId: number
        // the id of the squad/duo, not the tfteam
        readonly teamId: number
    }
};

export type TFBuildingDefinition = TFBuildingDefinitionSpecific<TFBuildingType>;

export type TFBuildingLevelDef<Type extends TFBuildingType> = {
    readonly hitbox: Hitbox
    readonly maxHealth: number
    readonly altKillfeedFrame?: string
    readonly killfeedFrame?: string
    readonly upgradeCost: number
    // cost to upgrade from prev. to this level
    // for level 0, this is the construction cost
} & TFBuildingDefMap[Type];

export type TFBuildingDefinitionSpecific<Type extends TFBuildingType> = {
    readonly idString: Type
    readonly name: string
    readonly defType: DefinitionType.TFBuilding
    readonly constructionTime: number
    readonly clearance: CircleHitbox
    readonly levels: ReadonlyArray<TFBuildingLevelDef<Type>>
    readonly mini?: TFBuildingLevelDef<Type> & {
        readonly clearance: CircleHitbox
    }
    readonly noCollisions?: boolean
    /**
     * @default {FlyoverPref.Sometimes}
     */
    readonly allowFlyover?: FlyoverPref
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
        constructionTime: 21e3,
        clearance: new CircleHitbox(5),
        levels: [
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 150,
                rechargeTime: 10e3,
                upgradeCost: 50
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 180,
                rechargeTime: 5e3,
                upgradeCost: 200
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 216,
                rechargeTime: 3e3,
                upgradeCost: 200
            }
        ],
        noCollisions: true,
        zIndex: ZIndexes.ObstaclesLayer1
    },
    {
        idString: TFBuildingType.TeleExit,
        name: "Teleporter Exit",
        defType: DefinitionType.TFBuilding,
        constructionTime: 21e3,
        clearance: new CircleHitbox(5),
        levels: [
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 150,
                upgradeCost: 50
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 180,
                upgradeCost: 200
            },
            {
                hitbox: new CircleHitbox(4),
                maxHealth: 216,
                upgradeCost: 200
            }
        ],
        noCollisions: true,
        zIndex: ZIndexes.ObstaclesLayer1
    },
    {
        idString: TFBuildingType.Sentry,
        name: "Sentry Gun",
        defType: DefinitionType.TFBuilding,
        constructionTime: 10.5e3,
        clearance: new CircleHitbox(7),
        levels: [
            {
                hitbox: new CircleHitbox(5),
                maxHealth: 150,
                fireDelay: 200,
                spawnLocation: Vec.create(4.8, -0.5),
                alternateBarrels: false,
                capacity: 150,
                laserSpot: Vec.create(3.0185, 1.2),
                upgradeCost: 130,
                rrHitbox: new GroupHitbox(
                    new CircleHitbox(3, Vec.create(-4.6, 0)),
                    RectangleHitbox.fromRect(6.3, 4.5, Vec.create(0, 0)),
                    RectangleHitbox.fromRect(2, 1.8, Vec.create(4, -0.6))
                )
            },
            {
                hitbox: new CircleHitbox(6),
                maxHealth: 180,
                fireDelay: 100,
                spawnLocation: Vec.create(8.25, -3.638),
                alternateBarrels: true,
                capacity: 200,
                laserSpot: Vec.create(-2.2, -1.03),
                upgradeCost: 200,
                rrHitbox: new GroupHitbox(
                    new CircleHitbox(3.1, Vec.create(-5.5, 0)),
                    RectangleHitbox.fromRect(5.3, 4.6, Vec.create(-1.5, 0)),
                    RectangleHitbox.fromRect(11.9, 2.6, Vec.create(2.3, 3.6)),
                    RectangleHitbox.fromRect(11.9, 2.6, Vec.create(2.3, -3.6))
                )
            },
            {
                hitbox: new CircleHitbox(6.5),
                maxHealth: 216,
                fireDelay: 100,
                spawnLocation: Vec.create(8.25, -3.638),
                alternateBarrels: true,
                capacity: 200,
                rockets: {
                    location: Vec.create(-1.3355, 0),
                    fireDelay: 3060,
                    capacity: 20
                },
                laserSpot: Vec.create(-0.747, 3.05),
                upgradeCost: 200,
                rrHitbox: new GroupHitbox(
                    new CircleHitbox(3.1, Vec.create(-4, 0)),
                    RectangleHitbox.fromRect(5.3, 4.6, Vec.create(-1.5, 0)),
                    RectangleHitbox.fromRect(11.9, 2.6, Vec.create(2.3, 3.6)),
                    RectangleHitbox.fromRect(11.9, 2.6, Vec.create(2.3, -3.6))
                )
            }
        ],
        mini: {
            hitbox: new CircleHitbox(3.75),
            clearance: new CircleHitbox(4),
            killfeedFrame: "mini_sentry",
            maxHealth: 100,
            fireDelay: 150,
            spawnLocation: Vec.create(3.6, -0.375),
            alternateBarrels: false,
            capacity: 150,
            laserSpot: Vec.create(2.263875, 0.9),
            upgradeCost: 100,
            rrHitbox: new GroupHitbox(
                new CircleHitbox(2.25, Vec.create(-3.45, 0)),
                RectangleHitbox.fromRect(4.725, 3.375, Vec.create(0, 0)),
                RectangleHitbox.fromRect(1.5, 1.35, Vec.create(3, -0.45))
            )
        },
        noCollisions: false,
        zIndex: ZIndexes.ObstaclesLayer1
    },
    {
        idString: TFBuildingType.Dispenser,
        name: "Dispenser",
        defType: DefinitionType.TFBuilding,
        zIndex: ZIndexes.ObstaclesLayer3,
        constructionTime: 21e3,
        clearance: new CircleHitbox(4),
        allowFlyover: FlyoverPref.Never,
        levels: [
            {
                hitbox: RectangleHitbox.fromRect(7, 7),
                maxHealth: 150,
                hpRegen: 10,
                adrenRegen: 2,
                ammoRegen: 0.2,
                metalRegen: 40,
                fireRegenDecrease: 1,
                upgradeCost: 100
            },
            {
                hitbox: RectangleHitbox.fromRect(8, 7),
                maxHealth: 180,
                hpRegen: 15,
                adrenRegen: 3,
                ammoRegen: 0.3,
                metalRegen: 50,
                fireRegenDecrease: 1,
                upgradeCost: 200
            },
            {
                hitbox: RectangleHitbox.fromRect(8, 7),
                maxHealth: 216,
                hpRegen: 20,
                adrenRegen: 4,
                ammoRegen: 0.4,
                metalRegen: 60,
                fireRegenDecrease: 0.5,
                upgradeCost: 200
            }
        ]
    }
]);

export const tfSentryBullet: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_bullet`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 16,
    obstacleMultiplier: 1.25,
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

export const tfMiniSentryBullet: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_mini_bullet`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 8,
    obstacleMultiplier: 1.25,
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

export const tfMiniSentryBulletWrangled: BulletDefinition = {
    ...tfMiniSentryBullet,
    idString: `${tfMiniSentryBullet.idString}_wrangled`,
    speed: 0.35,
    range: TFSentryConstants.detectionRadius * 2
};

export const tfSentryRockets: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_rockets`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 0,
    obstacleMultiplier: 1.5,
    speed: 0.1,
    range: 150,
    onHitExplosion: "tf_sentry_rocket_explosion",
    explodeOnImpact: true,
    tracer: {
        image: {
            frames: [
                "tf_sentry_rocket_0",
                "tf_sentry_rocket_1",
                "tf_sentry_rocket_2",
                "tf_sentry_rocket_3",
                "tf_sentry_rocket_4",
                "tf_sentry_rocket_3",
                "tf_sentry_rocket_2",
                "tf_sentry_rocket_1",
                "tf_sentry_rocket_0"
            ],
            animTime: 500
        }
    },
    followTrail: {
        offset: Vec.create(-5.5, 0),
        count: 2,
        jitter: 1,
        lifetime: 500,
        alpha: {
            start: 0.7,
            end: 0
        },
        tint: 0x606060
    }
};

export const tfSentryRocketsWrangled: BulletDefinition = {
    ...tfSentryRockets,
    idString: `${tfSentryRockets.idString}_wrangled`,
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

export const cowManglerChargeShot: BulletDefinition = {
    idString: "cow_mangler_charge",
    name: "Cow Mangler 5000",
    defType: DefinitionType.Bullet,
    damage: 0,
    obstacleMultiplier: 0.2,
    tfBuildingMultiplier: 0.2,
    speed: 0.1,
    range: 200,
    onHitExplosion: "cow_mangler_charge_explosion",
    explodeOnImpact: true,
    tfTeamSensitive: {
        color: { saturation: 80, lightness: 50 },
        saturatedColor: { saturation: 100, lightness: 50 }
    },
    tracer: {
        image: {
            frames: [
                "cow_mangler_charge_trail_0",
                "cow_mangler_charge_trail_1",
                "cow_mangler_charge_trail_2",
                "cow_mangler_charge_trail_3",
                "cow_mangler_charge_trail_4",
                "cow_mangler_charge_trail_5",
                "cow_mangler_charge_trail_4",
                "cow_mangler_charge_trail_3",
                "cow_mangler_charge_trail_2",
                "cow_mangler_charge_trail_1",
                "cow_mangler_charge_trail_0"
            ],
            animTime: 500
        }
    },
    followTrail: {
        offset: Vec.create(-5, 0),
        jitter: 2,
        lifetime: 1400,
        scale: {
            start: 3,
            end: 2,
            easing: "cubicOut"
        },
        alpha: {
            start: 0.8,
            end: 0
        },
        tint: {
            saturation: 20,
            lightness: 30
        }
    }
};
