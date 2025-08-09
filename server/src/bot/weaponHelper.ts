import { FireMode, GameConstants } from "@common/constants";
import { Guns, type GunDefinition } from "@common/definitions/items/guns";
import { Angle, Numeric } from "@common/utils/math";

// this entire file is basically experimentation and is not like
// functional
// lmfao
// FUTURE IDEA:
// for weapon classification, use a sort of "vector comparison" approach
// basically, relevant weapons stats are a vector in higher-dimensional space
// then, pick a "reference" for each weapon type
// for example, the model 37 is the reference shotgun, the mosin is the reference sniper, etc
// then, you can compare an arbitrary weapon's vector to these references
// you can use cosine similarity, L0/L1 distance, etc
// from there, we can not only put weapons in bins, but also handle the idea of "hybrid" weapons

/* eslint-disable */

const playerRadius = GameConstants.player.radius;

/**
 * Broad weapon classes, meant to encapsulate how a weapon
 * is used and how it behaves ergonomically (and not so much
 * its performance)
 *
 * Notably this means disregarding damage, because if your gun
 * shoots at 1° every 900ms, it behaves like a sniper rifle
 * whether it does 2 damage or 200.
 */
export enum WeaponClass {
    /**
     * Examples: Mosin, Tango
     *
     * Characterized by
     * - Low fire rate
     * - High velocity
     * - Low spread
     */
    Sniper,
    /**
     * Examples: Model 37, M3K
     *
     * Characterized by
     * - Multiple projectiles
     * - Low fire rate
     * - Should be used for rockfighting
     */
    Shotgun,
    /**
     * Examples: MP153
     *
     * Characterized by
     * - Single projectile
     * - Low fire rate
     * - Low velocity
     * - Low spread
     */
    SlugShotgun,
    /**
     * Examples: HP18, Vepr12
     *
     * Characterized by
     * - Multiple projectiles
     * - High fire rate
     */
    AutoShotgun,
    /**
     * Examples: MG5, PK61
     *
     * Characterized by
     * - Large magazine size
     * - High fire rate
     */
    LMG,
    /**
     * Examples: AK47, ACR
     *
     * Characterized by
     * - Average magazine size (< 40)
     * - High fire rate
     * - Decent/good range
     */
    Automatic,
    /**
     * Examples: SR25, Mini 14
     *
     * Characterized by:
     * - Medium fire rate
     * - Decent/good range
     */
    DMR,
    /**
     * Examples: G19, Micro Uzi
     *
     * Characterized by
     * - Low switch delay
     * - Low range and/or low dump time
     */
    Sidearm,
    /**
     * Examples: Firework Launcher
     *
     * Characterized by
     * - Explosion on-hit
     * - Low rate of fire
     */
    SingleLauncher,
    /**
     * Examples: USAS-12 if it weren't mouse-controlled
     *
     * Characterized by
     * - Explosion on-hit
     * - Medium/high rate of fire
     */
    AutoLauncher,
    /**
     * Examples: M590M, USAS-12
     *
     * Characterized by
     * - Explosion on-hit
     * - Range is controlled by mouse
     */
    DirectedLauncher
}

function calculateHitRange(spread: number, jitter: number, radius = playerRadius): number {
    spread = Angle.degreesToRadians(spread);
    return jitter
        ? jitter > radius
            ? 0
            : Numeric.remap(
                jitter,
                0,
                radius,
                radius / Math.sin(spread / 2),
                0
            )
        // actually calculating this requires too much complicated math, and i already tried so lol
        // we'll just like, decrease it as the jitter goes up
        : radius / Math.sin(spread / 2);
}

export function doMath(def: GunDefinition, acceptableHitChance = 0.75) {
    const damagePerShot = def.ballistics.damage * (def.bulletCount ?? 1);
    const cycleTime = def.fireMode === FireMode.Burst
        ? def.fireDelay * def.burstProperties.shotsPerBurst + def.burstProperties.burstCooldown
        : def.fireDelay;
    const dumpTime = def.fireMode === FireMode.Burst
        ? (
            def.fireDelay * def.burstProperties.shotsPerBurst + def.burstProperties.burstCooldown
        ) * Math.floor(def.capacity / def.burstProperties.shotsPerBurst) + def.fireDelay * (def.capacity % def.burstProperties.shotsPerBurst)
        : def.capacity * def.fireDelay;

    const hitRangeStatic = calculateHitRange(def.shotSpread, def.jitterRadius ?? 0);
    const hitRangeMoving = calculateHitRange(def.moveSpread, def.jitterRadius ?? 0);

    const acceptableRangeStatic = acceptableHitChance === 0
        ? Infinity
        : acceptableHitChance === 1
            ? hitRangeStatic
            : calculateHitRange(def.shotSpread, def.jitterRadius ?? 0, playerRadius / acceptableHitChance)
    const acceptableRangeDynamic = acceptableHitChance === 0
        ? Infinity
        : acceptableHitChance === 1
            ? hitRangeMoving
            : calculateHitRange(def.moveSpread, def.jitterRadius ?? 0, playerRadius / acceptableHitChance)

    const dps = damagePerShot / (cycleTime / 1e3);
    const obstacleDps = dps * def.ballistics.obstacleMultiplier;

    return {
        damagePerShot,
        cycleTime,
        dumpTime,
        hitRangeStatic,
        hitRangeMoving,
        acceptableRangeStatic,
        acceptableRangeDynamic,
        dps,
        obstacleDps
    };
}

namespace Thresholds {
    export const enum FireRate {
        Low,
        Medium,
        High
    }

    export function classifyFireRate(fireDelay: number): FireRate {
        switch (true) {
            case fireDelay <= 300: return FireRate.High;
            case fireDelay >= 600: return FireRate.Low;
            default: return FireRate.Medium;
        }
    }

    export const enum Ranges {
        Melee,
        Rockfight,
        Close,
        Medium,
        Far,
        VeryFar
    }

    export function classifyRange(range: number): Ranges {
        switch (true) {
            case range <= 4: return Ranges.Melee;      // radius of a rock
            case range <= 25: return Ranges.Rockfight; //
            case range <= 70: return Ranges.Close;     // 1x scope
            case range <= 100: return Ranges.Medium;   // 2x scope
            case range <= 150: return Ranges.Far;      // bit less than 8x scope
            default: return Ranges.VeryFar;
        }
    }
}

export function determineWeaponClass(def: GunDefinition): WeaponClass {
    const fireRate = Thresholds.classifyFireRate(def.fireDelay);
    const stats = doMath(def);
    const projectiles = def.bulletCount ?? 1;

    if (projectiles > 1) {
        // probably a shotgun
        const rawRange = Thresholds.classifyRange(def.ballistics.range);
        const hitRange = Thresholds.classifyRange(stats.acceptableRangeDynamic);

        if (hitRange <= Thresholds.Ranges.Rockfight) {
            // definitely a shotgun
            if (fireRate !== Thresholds.FireRate.High) {
                return WeaponClass.Shotgun;
            } else {
                return WeaponClass.AutoShotgun;
            }
        }
    }

    return WeaponClass.Automatic;
}

console.table(Guns.definitions.map(def => [def.name, WeaponClass[determineWeaponClass(def)]]));
