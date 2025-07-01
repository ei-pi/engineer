import type { Game } from "../../../game";

/**
 * Class for counting down a short interval of time, which can be started, reset, and queried.
 * This timer works by measuring elapsed time with respect to some 'origin' time, or 'epoch'.
 *
 * Timers can either be in the 'valid' or 'invalid' state. Upon creation, it starts in the 'invalid'
 * state. The {@link start} and {@link reset} methods transition it to the 'valid' state, whereas the
 * {@link invalidate} method transitions it to the invalid state.
 *
 * A 'valid' timer is simply one that is counting down towards something; it has a 'start time' and
 * a 'duration'. In contrast, an 'invalid' timer has no origin nor duration, and is thus not
 * counting towards anything.
 *
 * The other methods do not change the timer's state
 */
export class CountdownTimer {
    private timestamp: number;
    private duration: number;

    /**
     * Creates a new `CountdownTimer` object in the 'invalid' state. You must
     * call `.start` when you intend to start counting down time
     */
    constructor(private readonly game: Game) {
        this.timestamp = -1;
        this.duration = 0;
    }

    /**
     * Resets this timer to make it start counting from the current time, maintaining
     * the currently-configured duration. In other words, sets this timer's epoch to
     * be the current time. The countdown timer should already be running
     */
    reset(): void { this.timestamp = this.now() + this.duration; }

    /**
     * Starts this countdown timer and configures it for the given duration
     *
     * @param duration The duration to use, in milliseconds
     */
    start(duration: number): void {
        this.timestamp = this.now() + duration;
        this.duration = duration;
    }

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
     * Whether this countdown timer has elapsed. Calling this method on an invalid timer
     * is meaningless
     */
    isElapsed(): boolean {
        return this.now() > this.timestamp;
    }

    /**
     * Returns how much time, *in milliseconds*, has elapsed since this timer's epoch. Note
     * that calling this method on a timer in the 'invalid' state is inherently nonsense,
     * and thus, no guarantees are made for this method's return value.
     */
    getElapsedTime(): number {
        return this.now() - this.timestamp + this.duration;
    }

    /**
     * Returns the countdown duration, in milliseconds
     */
    getCountdownDuration(): number {
        return this.duration;
    }

    private now(): number {
        return this.game.now;
    }
}
