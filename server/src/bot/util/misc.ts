import { Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import type { NavArea } from "@nav/navArea";
import { getSurroundingAreas } from "@nav/pathfind";
import type { PlayerBot } from "../bot";
import type { GameplayEntity } from "../knownEntity";
import { Player } from "../../objects/player";

/**
 * Because this language doesn't support multiple inheritance, and interfaces have no
 * identifiable bearings at runtime, we use this symbol as a tag and safety measure,
 * both at runtime and compile time. Basically, for a given interface `Foobar`:
 * 1. Define & export a constant symbol with a name of your choice (preferably related to your interface).
 *   This is the *tag*.
 * 2. If your class *directly implements* `Foobar`, then add this symbol
 * as an a field (as per the interface), and give it any value you want.
 * 3. If you want to test if an object implements `Foobar`, test for this
 * symbol's presence with `in`. If it's there, then you can use `as Foobar` and continue on
 *
 * @example
 * ```ts
 * // 1. define the symbol
 * export const isFoobar: unique symbol = Symbol("foobar");
 * // now the interface
 * export interface Foo {
 *  [isFoobar]: unknown
 *  // ^^ anyone using our interface must attach this tag
 *
 *  bar(): void
 * }
 *
 * class Base {}
 *
 * class Derived1 extends Base implements Foo {
 *   // 2. this class implements the interface, so add the tag
 *   [isFoobar] = true; // any value will do
 *   bar(): void {
 *     // some logic…
 *   }
 * }
 *
 * class Derived2 extends Base {}
 *
 * // pretend we have an entire tree of classes. these classes either implement
 * // Foo directly, through their parent, or not at all
 *
 * function query(base: Base): boolean {
 *   // 3. you can either test for the symbol directly…
 *   if (isFoobar in base) {
 *     // base implements Foo, thus we can do this:
 *     const cq = base as unknown as Foo;
 *     // and use the methods we wish
 *     cq.bar();
 *   } else {
 *     // handle other non-Foo subclasses
 *   }
 *
 *   // …or call this function to make it cleaner
 *   const cq = dynamicCast(isFoobar)<Foo>(base);
 *   if (cq !== undefined) {
 *     // use Foo methods
 *     cq.bar();
 *   } else {
 *     // tag not present -> not a Foo
 *   }
 * }
 * ```
 */
export const dynamicCast = <const Sym extends symbol>(symbol: Sym) =>
    <T extends (symbol extends Sym ? object : Record<Sym, unknown>)>(value: object): T | undefined => {
        if (symbol in value) {
            return value as T;
        }
    };

export function selectClosestEntityByTravelDistance(
    me: PlayerBot,
    candidates: readonly GameplayEntity[],
    startArea: NavArea,
    travelRange: number
): GameplayEntity | undefined {
    // we basically just use this to mark a bunch of areas lol, the return result is whatever
    /* const nearbyAreas =  */getSurroundingAreas(
        startArea,
        travelRange
    );

    const navMesh = startArea.navMesh;

    let closestEntity: GameplayEntity | undefined;
    let rangeToEnt = Infinity;

    for (const cand of candidates) {
        const area = navMesh.getClosestNavArea(cand.position);

        if (area === undefined || Geometry.distanceSquared(area.center, cand.position) > 45 ** 2) {
            continue;
        }

        if (area.isMarked() && area.costSoFar < rangeToEnt) {
            closestEntity = cand;
            rangeToEnt = area.costSoFar;
        }
    }

    return closestEntity;
}

/**
 * Common biases for {@link applyError}
 */
export const Bias = Object.freeze({
    /**
     * Evenly apply an error on both sides of 100%
     * @param err The error
     * @returns `[1 - e/2, 1 + e/2]`, or `1 ± e/2`
     * @example 10% -> [100% - 10% / 2, 100% + 10% / 2] -> [95%, 105%]
     */
    even: ((err: number) => { return [1 - err / 2, 1 + err / 2]; }) satisfies BiasFn,
    /**
     * Apply all the error to above 100% (overshoot)
     * @param err The error
     * @returns `[1, 1 + e]`
     * @example 10% -> [100%, 100% + 10%] -> [100%, 110%]
     */
    over: ((err: number) => { return [1, 1 + err]; }) satisfies BiasFn,
    /**
     * Apply all the error to under 100% (undershoot)
     * @param err The error
     * @returns `[1 - e, 1]`
     * @example 10% -> [100% - 10%, 100%] -> [90%, 100%]
     */
    under: ((err: number) => { return [1 - err, 1]; }) satisfies BiasFn,
    /**
     * Generate a bias function which divides the error into `divs` equal parts,
     * dedicating `downCnt` of them to undershooting and the rest to overshooting
     * @param divs    How many divisions to split the error into
     * @param downCnt How many of the aforementioned divisions should be dedicated to undershooting
     * @returns Let `d = divs` and `c = downCnt`. This function returns
     *          a bias function with interval `[1 - e * (c / d), 1 + e * (1 - c / d)]`
     *
     * @example
     * Bias.split(1, 1);
     * // 1 division, 1 down (implies 0 up)
     * // thus, this is equal to Bias.under
     *
     * Bias.split(1, 0);
     * // 1 division, 0 down (implies 1 up)
     * // thus, this is equal to Bias.over
     *
     * Bias.split(2, 1);
     * // 2 divisions, 1 down (implies 1 up)
     * // thus, this is equal to Bias.even
     *
     * Bias.split(3, 1);
     * // 3 divisions, 1 down (implies 2 up)
     * // when applied to an error, 1/3 of the error will undershoot and the other 2/3 will overshoot
     *
     * Bias.split(3, 1)(0.12)
     * // 3 divs, 1 down; applied to 12%
     * // this means "split 12% into 3 chunks, apply 1 of them to undershoot and the other 2 to overshoot"
     * // 12% / 3 makes 4%, meaning each chunk is 4%
     * // thus we get a 4% undershooting, and 2 4% chunks overshooting
     * // or, [100% - 4%, 100% + 2 * 4%]
     * // giving [96%, 108%]
     *
     * Bias.split(6, 5)(0.42)
     * // 6 divs, 5 down; applied onto 42%, gives
     * //   [100% - 42% * (5/6), 100% + 42% * (1 - 5/6)]
     * // = [100% - 35%, 100% + 7%]
     * // = [65%, 107%]
     */
    split(divs: number, downCnt: number): BiasFn {
        const down = downCnt / divs;
        const up = 1 - down;

        return (e => [1 - e * down, 1 + e * up]) satisfies BiasFn;
    }
});

export type BiasFn = (err: number) => [lo: number, hi: number];

/**
 * Apply an error to a given value, optionally specifying an interval for that error
 * @param duration The interval of time to apply the error to
 * @param error    The relative error, specified as a decimal (e.g. `0.1` for `10%`)
 * @param bias     How to distribute `error` (ex: all on one side? evenly split between above & below?).
 *                 Refer to {@link Bias} for common distributions. If you wish to make your own, then
 *                 _make sure to return the numbers as multipliers_. (e.g. if you want to apply +10%, return `1.1` and not `0.1`)
 *
 *                Ideally, the difference between `lo` and `hi` should be `error`.
 *
 *                 Note that this function only dictates the interval for relative error: the "real" error is then uniformly
 *                 picked from this interval. For example, if your function returns [0.95, 1.2], then the error is picked
 *                 uniformly from that interval; this is distinct from making the random number generator have a differently
 *                 shaped distribution
 *
 *                 Defaults to {@link Bias.even}, which splits the given error in half and applies it equally on both sides
 * @returns The given duration, with some error applied to it according to the other two parameters
 *
 * @example
 * ```ts
 * applyError(50, 0.2, Bias.even);
 * // apply a 20% error onto 50, with the 20% being split as [-10%, 10%]
 * // that means we can get anything from 45 (= 90% of 50) to 55 (= 110% of 50)
 *
 * applyError(100, 0.1, e => [1 - e / 4, 1 + 3 * e / 4]);
 * // apply a 10% error onto 50, with the 10% being biased towards overshooting
 * // in this case, the relative error will range between [-2.5%, 7.5%], meaning
 * // the possible values range from 92.5 to 107.5
 * ```
 */
export function applyError(duration: number, error: number, bias: BiasFn = Bias.even): number {
    const [lo, hi] = bias(error);
    return randomFloat(lo, hi) * duration;
}

export interface KillInterval {
    readonly count: number
    /**
     * ms
     */
    readonly time: number
    /**
     * ms
     */
    readonly reset: number
}

// helpers for the kill interval function
const never = (): KillInterval => ({ count: Infinity, time: Infinity, reset: Infinity });
const alreadyDead = (): KillInterval => ({ count: 0, time: 0, reset: 0 });
const oneShot = (): KillInterval => ({ count: 1, time: 0, reset: Infinity });

export interface KillIntervalWeapon {
    /**
     * Damage per shot
     */
    readonly damage: number
    /**
     * Time between shots in ms
     */
    readonly fireDelay: number
}

export interface KillIntervalTarget {
    /**
     * Player or engineer building. Engineer buildings have no passive regen, and have no adrenaline
     */
    readonly isPlayer: boolean
    /**
     * The target's current *actual* (not effective) health. Will typically just be `Player#health`
     */
    readonly health: number
    /**
     * The target's current adrenaline. Will typically just be `Player#adrenaline`. Ignored if `isPlayer` is false
     */
    readonly adrenaline: number
    /**
     * The target's current protection, as a decimal
     */
    readonly protection: number
}

/**
 * Calculates the kill interval for a given weapon against a given target
 *
 * ## What's a kill interval?
 * A "kill interval" is an extension to the more common metric of "hits to kill" (or "htk").
 * Kill intervals are used in contexts where health regeneration is a factor; a kill interval not only
 * answers "how many hits to kill" but also answers "how much time until the htk increases due to regeneration".
 *
 * For instance, consider two guns, A & B, with the following stats:
 *
 * | Name  | Damage | Fire delay |
 * |:-----:|:------:|:----------:|
 * |   A   |   99   |    1000    |
 * |   B   |   50   |    1000    |
 *
 * Against a target with 100 effective health and no regeneration, both weapon have 2 htk—but it
 * should be plainly obvious that A is the superior weapon. One way (note: "one way", and not
 * "the end-all-be-all reason why", nor "a necessary and sufficient reason why") to see why is to
 * consider their kill intervals: it's pretty easy to see that any amount of regen will make B's htk
 * jump to 3. On the other hand, for A's htk to jump to 3, the target's regeneration needs to heal
 * 98 HP between the two shots. If the target's regeneration is, say, 2 hp/s, then this will occur
 * in 98/2 = 49 seconds. Since the gun takes 1 second to fire, we subtract that from the 49 to get a
 * "_reset time_" of 48 seconds. From this lens, we'd say that B's reset time is 0 (a reset time
 * obviously can't be negative).
 *
 * ## Why do we care?
 * This metric is typically only of interest for slow-firing weapons (shotguns, snipers, dmrs), and
 * is defined as an htk and a reset time (typically in seconds). This 'reset time' is a vague indication
 * of how hard it is to shrug off damage. For example, 2 htk with a reset time of 0.5 seconds is
 * effectively 3 htk, because in most scenarios, it's not very hard to delay an opponent's shot by
 * half a second; inversely, the 48 second reset time presented above is so laughably long that it
 * might as well be infinite, meaning the htk might as well be 2.
 *
 * ## Accuracy considerations
 * As reset times get longer, more and more external factors come into play which muddy the metric's
 * usefulness; the most obvious being the drain of adrenaline. Adrenaline drains over time, which
 * affects the healing rate. A truly accurate model would take this into account; however, for short
 * reset times, it's accurate enough to just use the healing rate at the time of calculation. This
 * ends up giving a reset time which is shorter than the real one; but given the general chaos of even
 * 1-on-1 combat, and human error, this is deemed acceptable. There's also the fact that for very long
 * reset times, players can simply use regular healing items, invalidating the calculated reset time.
 *
 * There's also the fact that most weapons do not fire from bottomless magazines: if an htk is larger
 * than a weapon's magazine capacity, then the weapon will obviously have to reload, meaning that the
 * target's reset time is decreased by that amount.
 *
 * ## Implementation notes
 * This function doesn't account for adrenaline drain; it uses the healing rate associated with the
 * target's current adrenaline level. Furthermore, it doesn't take the weapon's magazine capacity
 * (or current ammo count) into account. Another way of viewing it is that this functions assumes that:
 * - The target's adrenaline does not change throughout the "simulation"
 * - The shooter's weapon has an infinite ammo count (never needs to reload)
 *
 * This is in addition to the "regular" assumptions a function of this kind would make:
 * - The target receives no healing except from that from adrenaline (e.g. no healing items,
 * no engineer Dispensers, no Crusader's Crossbow, etc)
 * - The shooter's weapon is fired as fast as possible (barring "drop & load")
 *
 * Also note that the reset time is returned as a "global" amount; that is to say, if the htk
 * is 3 and the reset time is 2 seconds, then that means that the target needs to delay the 4th
 * shot for a total of 2 seconds for it not to be lethal. This is as opposed to defining the
 * reset time as "per shot" (aka "0.6 seconds per shot"). While in theory, the way the 2 seconds
 * is distributed does matter, it's not that big of a deal (and the per-shot figure can be retrieved
 * anyways). A corollary of this is that the reset time, as returned by this function, is independent
 * of the fire delay.
 *
 * @param weapon Data about the weapon to be shot
 * @param target Data about the target. For engineer buildings, this is just htkl
 */

export function calculateKillInterval(
    weapon: KillIntervalWeapon,
    target: KillIntervalTarget
): KillInterval {
    const { isPlayer: ip, health: h0, adrenaline: a0, protection: pm } = target;
    const { damage: d, fireDelay: f_ } = weapon;

    const f = f_ / 1e3;

    if (pm >= 1 || d <= 0) return never();
    if (h0 <= 0) return alreadyDead();

    const p = 1 - pm;
    const h = ip ? Player.healingForAdren(a0) : 0;

    // effective damage after taking armor into account
    const dp = d * p;
    if (dp >= h0) return oneShot();

    // target outheals the damage
    if (f * h >= dp) return never();

    // iterative method
    // there's a way to directly get all three amounts but it's sketchy and i'm stupid
    // and honestly, given how complex it is, it's probably slower
    // https://www.desmos.com/calculator/5jvxvdzrsy
    let hp = h0;
    let count = 0;
    let time = 0;

    do {
        hp -= dp;
        ++count;
        if (hp < 0) break; // dead

        hp += h * f;
    } while (hp > 0);
    time = f_ * (count - 1);

    const reset = 1e3 * -hp / h;

    return {
        count,
        time,
        reset
    } satisfies KillInterval;
}
