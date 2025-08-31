/**
 * Assert that a given condition holds. *This is a debug tool* and is stripped in production builds.
 * To do this, calls to this function should be labelled with `DEBUG` for esbuild to reliably drop them.
 *
 * Usage:
 * ```ts
 * function divide(a: number, b: number): number {
 *     DEBUG: ASSERT(b !== 0);
 *     return a / b;
 * }
 * ```
 *
 * @param cond The condition to uphold
 * @param message Either a string or {@link Error} instance to be thrown if `cond` is false
 *
 * @note Even though esbuild can perform dead-code elimination, it tends to not completely
 * drop these calls, instead retaining any property accesses/expressions, whose values get ignored.
 *
 * ```ts
 * const obj = {
 *   prop: 3
 * };
 *
 * ASSERT(obj.prop === 1 || obj.prop === 3, `obj.prop is ${obj.prop}`);
 * console.log(obj);
 *
 * // might get reduced to
 * let r={ prop: 0 };
 * r.prop===1 || r.prop, `${r.prop}`, console.log(r);
 * ```
 *
 * The property accesses in the assertion's condition, as well as part of the template string used for the error message,
 * are all retained in some form.
 *
 * This is technically correct, since these property accesses could be getters with side-effects: however,
 * we really want the whole thing to be stripped (and if your code depends on these side-effects, you should
 * probably… change that)
 *
 * Thus, labelling the call with `DEBUG:` ensures that esbuild drops the call itself, and everything in its arguments
 */
export function ASSERT(cond: false, message?: string | Error): never;
export function ASSERT(cond: boolean, message?: string | Error): asserts cond;
export function ASSERT(cond: boolean, message?: string | Error): asserts cond {
    DEBUG: if (!cond) {
        throw message instanceof Error ? message : new Error(message);
    }
}

/**
 * Log a message to the console, but only *in debug*; these calls are
 * stripped from production. Calls to this function should be labelled with
 * `DEBUG` for esbuild to reliably drop them
 *
 * Usage:
 * ```ts
 * function pow(a: number, b: number): number {
 *     if (b === 0) {
 *         DEBUG: LOG("0 exponent shortcut");
 *         return 1;
 *     }
 *
 *     return a ** b;
 * }
 * ```
 * @param messages Values to log
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function LOG(...messages: any[]): void {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    DEBUG: console.log(...messages);
}
