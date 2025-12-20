import type { PlayerBot } from "@bot/bot";
import { CountdownTimer } from "@bot/util/countdownTimer";

/**
 * The delegation manager is used when an Action wishes to suspend itself for various other actions,
 * but also wants to keep track of when such changes fail, in order to prevent a loop of
 * "change to action X" <-> "action X immediately exits".
 *
 * Such loops can occur if X has preconditions that the delegating action doesn't satisfy; such preconditions
 * may not be feasible to calculate (e.g. those related to pathfinding), meaning that the only recourse left
 * is to react to X's stunted delegation—namely by not delegating to it again for a while.
 *
 * This class assumes that a given action will only ever suspend itself for a finite number of well-defined
 * action "types". By "type", we don't refer uniquely to class instance—we refer more broadly to the "manner"
 * or "reason" for which an action is delegating. For example, if we are delegating to X, it may be because of
 * reason A or reason B. If the delegation to X for reason A fails, we will block only that path.
 */
export class DelegationManager<Actor extends PlayerBot> {
    // actions which we tried delegating to, but failed
    protected _failedDelegates: CountdownTimer[] = [];

    /**
     * After failing to delegate to an action, how long (in ms) do we wait before giving it another chance?
     */
    protected readonly delegationRetryTime: number;

    private readonly actor: Actor;

    constructor(
        actor: Actor,
        options = { retryTime: 500 }
    ) {
        this.actor = actor;
        this.delegationRetryTime = options.retryTime;
    }

    addFailedDelegate(delegate: number): void {
        const timer = new CountdownTimer(this.actor.game);
        timer.start(this.delegationRetryTime);
        this._failedDelegates[delegate] = timer;
    }

    releaseExpiredFailures(): void {
        for (let i = 0; i < this._failedDelegates.length; ++i) {
            const timer = this._failedDelegates[i];
            if (timer === undefined) continue;

            if (timer.isElapsed()) {
                this._failedDelegates.splice(i, 1);
                --i;
            }
        }
    }

    delegateAvailable(delegate: number): boolean {
        const timer = this._failedDelegates[delegate];

        return timer === undefined
            || timer.isElapsed();
    }

    destroy(): void {
        this._failedDelegates.length = 0;
    }
}
