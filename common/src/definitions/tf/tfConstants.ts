import { Angle } from "../../utils/math";

// to prevent initialization order fiascos
const hammerUnitsToSuroiUnit = 4.5 / 49;
export const hammerUnits = (n: number): number => n * hammerUnitsToSuroiUnit;

export const TFConstants = {
    /**
     * TF2 player bounding boxes are 49 hammer units wide
     * suroi players have a diameter of 4.5 units
     * This ratio allows one to convert between hammer units and suroi units
     * ({@link https://developer.valvesoftware.com/wiki/Team_Fortress_2/Mapper%27s_Reference Source})
     */
    hammerUnitsToSuroiUnit,
    /**
     * The max metal a player can hold
     */
    maxMetal: 200,
    /**
     * Time for an upgrade animation to play
     */
    upgradeAnimTime: 1.6e3,
    /**
     * Cost of firing the Short Circuit's primary fire
     */
    shortCircuitTaserCost: 5,
    /**
     * Cost of firing the Short Circuit's energy ball
     */
    shortCircuitNrgBallCost: 65,
    /**
     * A multiplier applied to damage of type {@linkcode DamageSource.TFAfterburn} when the
     * user has the Southern Hospitality *in their inventory* (and not just equipped)
     */
    southernHospitalityFireDmgMult: 1.2,
    /**
     * A number by which the upgrade & construction cost of Teleporters will be multiplied when
     * built using the Eureka Effect
     */
    eurekaEffectTeleporterCostMult: 0.5,
    /**
     * A number by which incoming metal is multiplied when using the Eureka Effect
     */
    eurekaEffectMetalPenalty: 0.8,
    /**
     * A sequence of successful hits of this length will have its last hit
     * rewarded as a crit
     */
    gunslingerComboCount: 3,
    /**
     * The maximum delay between two consecutive hits permitted for them to count
     * towards a combo
     */
    gunslingerComboCooldown: 1e3,
    /**
     * Metal cost of firing the Widowmaker
     */
    widowmakerShotCost: 30,
    /**
     * Cost of using the Rescue Ranger's long range yoinking ability
     */
    rescueRangerYoinkCost: 100,
    /**
     * Distance at which the Rescue Ranger's yoinking costs no metal
     */
    rescueRangerYoinkGraceDistance: 10,

    /**
     * Metal granted when killing a player
     */
    metalOnKill: 100,
    /**
     * Metal granted when killing a player with a non-Wrangled Sentry Gun
     */
    metalOnSentryKill: 50,
    /**
     * Metal granted when downing a player
     */
    metalOnDown: 25,
    /**
     * Metal granted when destroying an engineer building. Level 2 buildings
     * give 1.5x more, and level 3 buildings give 2x more
     */
    metalOnBuildingDestroy: 30,

    /**
     * The construction boost afforded by most wrenches when hitting a building
     */
    wrenchConstructionBoost: 1.5,
    /**
     * The construction boost afforded by the Jag when hitting a building
     */
    jagConstructionBoost: 1.8,
    /**
     * The construction boost afforded by the Eureka Effect when hitting a building
     */
    eurekaEffectConstructionBoost: 0.75,

    /**
     * Construction boost granted to mini buildings
     */
    miniBuildingBoost: 1.5,

    /**
     * Construction boost granted to redeploying Sentry Guns
     */
    redeployBoostSentry: 2,
    /**
     * Construction boost granted to redeploying buildings (except Sentry Guns)
     */
    redeployBoostOther: 3,

    /**
     * The health-to-metal ratio for normal wrench swings
     */
    hpMetalRatio: 3 / 1,
    /**
     * The maximum amount of metal that can be spent on healing in a single swing of the wrench
     */
    mmpsHp: 34,
    /**
     * The ratio for upgrade progress–to–metal
     */
    upgradeMetalRatio: 1 / 1,
    /**
     * The maximum amount of metal that can be spent on upgrading in a single swing of the wrench
     */
    mmpsUpgrade: 25,
    /**
     * The ratio for bullets replenished–to–metal
     */
    bulletMetalRatio: 1 / 1,
    /**
     * The maximum amount of metal that can be spent on replenishing Sentry Gun bullets in a single swing of the wrench
     */
    mmpsBullets: 40,
    /**
     * The ratio for rocket salvos replenished–to–metal
     */
    rocketMetalRatio: 1 / 2,
    /**
     * The maximum amount of metal that can be spent on replenishing Level 3 Sentry Gun rockets in a single swing of the wrench
     */
    mmpsRockets: 16,

    /**
     * A modifier for healing when the wrench used is the Jag
     */
    jagRepairModifier: 0.8,

    /**
     * Maximum HP that can be replenished by a single Rescue Ranger bolt
     */
    rescueRangerMaxHpPerBolt: 60,
    /**
     * The health-to-metal ratio for the Rescue Ranger's bolts
     */
    rescueRangerHpMetalRatio: 4 / 1,

    /**
     * The range at which the Crusader's Crossbow's effect is at maximum effectiveness
     */
    crusadersCrossbowMaxEffect: hammerUnits(1500),
    /**
     * The amount of health restored to friendly players at point blank range
     */
    crusadersCrossbowBaseHeal: 75,
    /**
     * The amount of health restored to friendly players at or beyond maximum efficiency range
     */
    crusadersCrossbowMaxHeal: 150,
    /**
     * The amount of damage dealt to enemy players at or beyond maximum efficiency range
     */
    crusadersCrossbowMaxDamage: 75,
    /**
     * When hitting a teammate, they will heal some amount `x` of health. As a reward, the person
     * who shot the crossbow will be healed by `x` times this number.
     */
    crusadersCrossbowHealHitMult: 0.25,
    /**
     * When being rewarded for healing, excess reward health is converted to adrenaline using this ratio
     */
    crusadersCrossbowHealthToAdren: 1.25,

    /**
     * For Dispensers and the Crusader's Crossbow _only_, reduce their healing by the player's protection
     * modifier, times this number. (e.g. 0 = don't reduce healing at all, 1 = reduce healing by the same amount
     * that damage would be reduced)
     */
    healingArmorBlock: 0.5,

    /**
     * The time it takes for building gibs to despawn
     */
    buildingGibFadeTime: 20e3,

    /**
     * Rigging for the toolbox carried when constructing
     */
    toolboxConstructionRigging: {
        fists: {
            left: {
                x: 42,
                y: -27,
                zIndex: 1
            },
            right: {
                x: 116,
                y: 29,
                zIndex: 4
            }
        },
        image: {
            angle: 0,
            zIndex: 2,
            position: { x: 79, y: 0 }
        }
    },

    /**
     * Rigging for the toolbox carried when redeploying
     */
    toolboxRedeploymentRigging: {
        fists: {
            left: {
                x: -14,
                y: -100,
                zIndex: 8
            },
            right: {
                x: 67,
                y: -20,
                zIndex: 4
            }
        },
        image: {
            angle: -82.6,
            zIndex: 7,
            position: { x: 15.81, y: -62 }
        }
    },

    /**
     * The x offset (in game units) a building is built at
     */
    placementOffset: 14,

    /**
     * Rigging for the construction PDA
     */
    buildPdaRigging: {
        fists: {
            left: {
                x: 63,
                y: -18,
                zIndex: 8
            },
            right: {
                x: 43,
                y: 31,
                zIndex: 4
            }
        },
        image: {
            angle: 0,
            zIndex: 7,
            position: { x: 75, y: 14 }
        }
    },
    /**
     * Rigging for the destruction PDA
     */
    destroyPdaRigging: {
        fists: {
            left: {
                x: 63,
                y: -18,
                zIndex: 8
            },
            right: {
                x: 43,
                y: 31,
                zIndex: 4
            }
        },
        image: {
            angle: 0,
            zIndex: 7,
            position: { x: 85, y: 14 }
        }
    },

    /**
     * The time—in milliseconds—it takes for the Cow Mangler's charge shot to
     * charge up and fire
     */
    cowManglerChargeShotTime: 2.5e3,

    /**
     * Multiplier for damage from explosive weapons (aka Cow Mangler & Grenade Launcher) onto their owner
     */
    explosiveSelfDamage: 0.8,

    /**
     * When the Eureka Effect's special teleport ability is used, an animation is played before teleporting.
     * This is the duration of that animation
     */
    eurekaEffectTeleportAnimTime: 2.1e3,

    /**
     * When a player doesn't have a Dispenser, they have a small passive metal generation so that they can
     * eventually play the video game again
     *
     * This dictates how often metal is generated
     */
    metalRegenInterval: 5e3,
    /**
     * When a player doesn't have a Dispenser, they have a small passive metal generation so that they can
     * eventually play the video game again
     *
     * This dictates how much metal is generated each interval
     */
    metalRegenAmount: 25,

    /**
     * Base damage for the Dragon's Fury projectile
     */
    dragonsFuryBaseDamage: 75,
    /**
     * Damage penalty against non-burning players
     */
    dragonsFuryNonIgnitedPenalty: 1 / 3,
    /**
     * Fire delay when hitting at least 1 enemy player
     */
    dragonsFuryHitFire: 530
};

export const enum TFBuildingType {
    TeleEntrance = "tf_tele_entrance",
    TeleExit = "tf_tele_exit",
    Sentry = "tf_sentry",
    Dispenser = "tf_dispenser"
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

export const enum TFTeleporterState {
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
    scanTime: 2e3,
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
    maxTurnSpeed: Angle.degreesToRadians(200) / 1e3,
    /**
     * The maximum distance (in game units) at which a sentry can target players automatically
     */
    detectionRadius: hammerUnits(1100),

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
    widowmakerDamageBonus: 1.1,
    /**
     * The amount of Revenge Crits granted per sentry kill to one's Frontier Justice when their Sentry Gun is destroyed.
     * Rounded down.
     */
    frontierJusticeCritsPerKill: 2.5
};

export const TFDispenserConstants = {
    /**
     * The interval for the dispenser's non-continuous properties (ammo, grenades, metal)
     */
    discretePropInterval: 1e3,
    /**
     * How often the dispenser regenerates its metal
     */
    metalRegenInterval: 5e3,
    /**
     * The range of the dispenser's area-of-effect
     */
    dispenserRange: hammerUnits(128),
    /**
     * How much metal can be held by the Dispenser
     */
    metalMaxCapacity: 400,
    /**
     * How much metal is stored in the Dispenser initially when built
     */
    initialMetalOnBuild: 25
};
