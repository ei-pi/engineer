import { Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import type { NavArea } from "@nav/navArea";
import { getSurroundingAreas } from "@nav/pathfind";
import type { PlayerBot } from "../bot";
import type { GameplayEntity } from "../knownEntity";

/**
 * Because this language doesn't support multiple inheritance, and interfaces have no
 * identifiable bearings at runtime, we use this symbol as a tag and safety measure,
 * both at runtime and compile time. Basically, for a given interface `Foobar`:
 * 1. Define & export a constant symbol with a name of your choice (preferably related to your interface).
 *   This is the *tag*.
 * 2. If your class *directly implements* `Foobar`, then add this symbol
 * as an a field (as per the interface), and give it any value you want.
 * 3. If you want to test if an object implements `Foobar`, test for this
 * symbol's presence with `in`. If it's there, then you can use `as ContextualQuery` and continue on
 *
 * @example
 * ```ts
 * // 1. define the symbol
 * export const isFoobar: unique symbol = Symbol("foobar");
 * // now the interface
 * export interface Foo {
 *  [isFoobar]: unknown
 *  // anyone using our interface must attach this tag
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
