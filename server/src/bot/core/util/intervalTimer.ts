import type { Game } from "../../../game";

/**
 * Class for tracking a span of time, which can be started, reset, and queried.
 * This timer works by measuring elapsed time with respect to some 'origin' time, or 'epoch'.
 *
 * Timers can either be in the 'valid' or 'invalid' state. Upon creation, it starts in the 'invalid'
 * state. The {@link start} and {@link reset} methods transition it to the 'valid' state, whereas the
 * {@link invalidate} method transitions it to the invalid state.
 *
 * A 'valid' timer is simply one that is keeping track of something; it has a 'start time'. In
 * contrast, an 'invalid' timer has no origin and is thus not keeping track of anything.
 *
 * The other methods do not change the timer's state
 */
export class IntervalTimer {
    private timestamp: number;

    /**
     * Creates a new `IntervalTimer` object in the 'invalid' state. You must
     * call `.start` or `.reset` when you intend to start recording time
     */
    constructor(private readonly game: Game) {
        this.timestamp = -1;
    }

    /**
     * Resets this timer to make it start counting from the current time. In other words,
     * sets this timer's epoch to be the current time.
     *
     * Has the same effect as {@link start}
     */
    reset(): void { this.timestamp = this.now(); }

    /**
     * Starts this timer to make it start counting from the current time. In other words,
     * this timer's epoch, or origin, is set to the current time when this method is called.
     *
     * Has the same effect as {@link reset}
     */
    start(): void { this.timestamp = this.now(); }

    /**
     * Invalidates this timer, unsetting its epoch. Reading elapsed time from an
     * invalid timer means nothing; the returned value is bogus.
     */
    invalidate(): void { this.timestamp = -1; }

    /**
     * Whether this timer is in the valid state or not. Returns `true` if and only if
     * this timer is in the valid state.
     */
    hasStarted(): boolean { return this.timestamp > 0; }

    /**
     * Returns how much time, *in milliseconds*, has elapsed since this timer's epoch. Note
     * that calling this method on a timer in the 'invalid' state is inherently nonsense,
     * and thus, no guarantees are made for this method's return value.
     */
    getElapsedTime(): number {
        return this.now() - this.timestamp;
    }

    /**
     * Whether this timer's elapsed time is less than the specified duration. Just like {@link getElapsedTime},
     * calling this method on a timer in the 'invalid' state is undefined behavior.
     * @param duration The duration, in milliseconds, to compare against
     * @returns `true` if this timer's elapsed time is inferior to the given `duration`
     */
    isLessThan(duration: number): boolean {
        return (this.now() - this.timestamp) < duration;
    }

    /**
     * Whether this timer's elapsed time is greater than the specified duration. Just like {@link getElapsedTime},
     * calling this method on a timer in the 'invalid' state is undefined behavior.
     * @param duration The duration, in milliseconds, to compare against
     * @returns `true` if this timer's elapsed time is superior to the given `duration`
     */
    isGreaterThan(duration: number): boolean {
        return (this.now() - this.timestamp) > duration;
    }

    /**
     * Whether this timer's elapsed time is equal tp the specified duration, within a given tolerance.
     * Just like {@link getElapsedTime}, calling this method on a timer in the 'invalid' state is
     * undefined behavior.
     * @param duration  The duration, in milliseconds, to compare against
     * @param tolerance A one-sided tolerance value, in milliseconds. In other words, the tolerance is applied as
     *                  `duration ± tolerance`. Defaults to 50ms;
     * @returns `true` if this timer's elapsed time is equal to the given `duration`, plus-or-minus `tolerance`.
     *          More precisely, let `e` be this timer's elapsed time. This method returns `e ∈ [d - t, d + t]`
     */
    isEqualTo(duration: number, tolerance = 50): boolean {
        return Math.abs((this.now() - this.timestamp) - duration) < tolerance;
    }

    private now(): number {
        return this.game.now;
    }
}
