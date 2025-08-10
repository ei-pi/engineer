/* eslint-disable no-unused-labels */

/**
 * Assert that a given condition holds. *This is a debug tool* and is stripped in production builds.
 * To do this, calls to this function must be labelled with `DEBUG` for esbuild to reliably drop them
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
