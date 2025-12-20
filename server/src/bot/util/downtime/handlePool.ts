import { HealingItems, HealType, type HealingItemDefinition } from "@common/definitions/items/healingItems";
import { PerkIds } from "@common/definitions/items/perks";
import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import { deleteAndDestroy, findAndRemove, removeFrom } from "@common/utils/misc";
import { DefinitionType } from "@common/utils/objectDefinitions";
import type { GunItem } from "../../../inventory/gunItem";
import type { InventoryItem } from "../../../inventory/inventory";
import { ASSERT } from "../../../utils/debug";
import type { PlayerBot } from "../../bot";
import { nb_debug_downtime } from "../../debugControl";
import type { DowntimeActionForType } from "./downtimeManager";
import { DowntimeActionType } from "./downtimeManager";
import { Player } from "../../../objects/player";

/**
 * Manages a set of closely-related actions and their respective handles
 */
export abstract class HandlePool<T extends DowntimeActionType> {
    /**
     * Get the first available handle by order of priority, or `undefined`
     * if no such handle exists. Doesn't transfer ownership
     */
    abstract firstAvailableHandle(): DowntimeActionHandle<T> | undefined;

    /**
     * Get the first available handle satisfying a certain condition, or
     * `undefined` if no such handle exists. Doesn't transfer ownership
     * @param filter Function deciding whether to accept a handle or not
     */
    abstract firstAvailableHandleWhere(filter: (handle: DowntimeActionHandle<T>) => boolean): DowntimeActionHandle<T> | undefined;

    /**
     * How many handles are currently available
     */
    abstract availableHandleCount(): number;

    /**
     * Whether this handler has dispatched a handle or not
     */
    abstract hasDispatchedHandle(): boolean;

    constructor(
        readonly actor: PlayerBot,
        readonly type: T
    ) { }

    /**
     * Create a handle for the given action
     */
    abstract createHandle(action: DowntimeActionForType<T>): DowntimeActionHandle<T>;

    /**
     * Perform small, inexpensive updates. Called once per tick
     */
    abstract upkeep(): void;

    /**
     * Perform a full update, usually entailing re-determining the actions for this manager
     * and resolving any possible conflicts with existing ones
     */
    abstract update(): void;

    destroy(): void {
        // @ts-expect-error destructor
        this.actor = undefined;
    }
}

/**
 * As the name implies, manages a single handle, operating under
 * the pretense that only one of them can ever exist in the backlog at a time
 *
 * For example, using adrenaline items; there is never a case where the
 * backlog would contain both a 'tablets' and a 'soda' action, because
 * one would take precedence over the other
 */
abstract class SingleHandlePool<T extends DowntimeActionType> extends HandlePool<T> {
    protected handle: DowntimeActionHandle<T> | undefined;
    protected handleDispatched = false;
    // 'handleDispatched === true' implies 'handle !== undefined'

    override availableHandleCount(): number { return this.handle !== undefined && !this.handleDispatched ? 1 : 0; }
    override hasDispatchedHandle(): boolean { return this.handleDispatched; }

    override firstAvailableHandle(): DowntimeActionHandle<T> | undefined {
        return this.handleDispatched ? undefined : this.handle;
    }

    override firstAvailableHandleWhere(filter: (handle: DowntimeActionHandle<T>) => boolean): DowntimeActionHandle<T> | undefined {
        return (
            !this.handleDispatched
            && this.handle !== undefined
            && filter(this.handle)
        )
            ? this.handle
            : undefined;
    }

    override upkeep(): void {
        if (this.handle?.valid && this.handle.isStarted()) {
            this.handle.updateState();
        }
    }

    /**
     * Determine the action we should partake in right now, or `undefined`
     * if no actions are necessary
     */
    abstract getAction(): DowntimeActionForType<T> | undefined;

    override update(): void {
        const newAction = this.getAction();

        if (newAction === undefined) {
            if (this.handleDispatched) {
                const dispatched = this.handle;
                DEBUG: ASSERT(dispatched !== undefined, "Coherence issue: 'handleDispatched' is true, but 'dispatched' is undefined");

                if (!dispatched.valid) {
                    // the dispatched handle was invalidated, discard everything
                    this.handle = undefined;
                    this.handleDispatched = false;
                    return;
                }

                // we previously told someone to do 'dispatchedAction', but we're now of the opinion that nothing should be done
                // ask the handle whether it wants to continue or abort
                if (dispatched.shouldAbort()) {
                    dispatched.cancel("shouldAbort returned true");
                    dispatched.invalidate();

                    this.handle = undefined;
                    this.handleDispatched = false;
                }
            } else {
                // if we have a handle, get rid of it
                this.handle?.destroy();
                this.handle = undefined;
            }
            return;
        }

        const newHandle = this.createHandle(newAction);

        if (this.handleDispatched) {
            const dispatched = this.handle;
            // potential conflict: we want to do 'newAction', but we
            // previously told someone else to do 'dispatchedAction'
            DEBUG: ASSERT(dispatched !== undefined, "Coherence issue: 'handleDispatched' is true, but 'dispatched' is undefined");

            if (!dispatched.valid) {
                // the dispatched handle was invalidated, replace with new one
                this.handle = newHandle;
                this.handleDispatched = false;
                return;
            }

            if (dispatched.actionEquals(newAction)) {
                // they're actually the same, no conflict
                // destroy the new handle, since we don't need it
                newHandle.destroy();
                return;
            }

            // these actions aren't the same, ask
            // the dispatched action what to do
            if (dispatched.shouldYieldTo(newAction)) {
                dispatched.invalidate("shouldYieldTo returned true");
                this.handle = newHandle;
                this.handleDispatched = false;
            } else {
                newHandle.destroy();
            }
        } else {
            // old handle didn't get dispatched, discard it
            this.handle?.destroy();
            this.handle = newHandle;
        }
    }

    override destroy(): void {
        super.destroy();

        if (!this.handleDispatched) {
            this.handle?.destroy();
        }
        this.handle = undefined;
    }
}

/**
 * Manages an ordered list of handles, of which only one may be dispatched at a time. It's
 * up to the subclass to determine the criteria on which these handles are sorted
 */
abstract class ManyHandlePool<T extends DowntimeActionType> extends HandlePool<T> {
    /**
     * List of _undispatched_ handles
     */
    protected readonly handles: Array<DowntimeActionHandle<T>>;

    /**
     * The dispatched handle, if one has been dispatched
     */
    protected dispatched: DowntimeActionHandle<T> | undefined;

    protected readonly comparator: (a: DowntimeActionHandle<T>, b: DowntimeActionHandle<T>) => number;
    protected _unsorted = false;

    override availableHandleCount(): number { return this.handles.length; }
    override hasDispatchedHandle(): boolean { return this.dispatched !== undefined; }

    override firstAvailableHandle(): DowntimeActionHandle<T> | undefined {
        if (this._unsorted) {
            this._unsorted = true;
            this.handles.sort(this.comparator);
        }

        return this.handles[0];
    }

    override firstAvailableHandleWhere(filter: (handle: DowntimeActionHandle<T>) => boolean): DowntimeActionHandle<T> | undefined {
        if (this._unsorted) {
            this._unsorted = true;
            this.handles.sort(this.comparator);
        }

        return this.handles.find(filter);
    }

    constructor(actor: PlayerBot, type: T, comparator: (a: DowntimeActionHandle<T>, b: DowntimeActionHandle<T>) => number) {
        super(actor, type);
        this.handles = [];
        this.dispatched = undefined;
        this.comparator = comparator;
    }

    override upkeep(): void {
        for (const handle of this.handles) {
            if (handle.valid && handle.isStarted()) {
                handle.updateState();
            }
        }

        if (this.dispatched?.valid && this.dispatched.isStarted()) {
            this.dispatched.updateState();
        }
    }

    /**
     * Determine the backlog of actions we should partake in right now,
     * or `undefined` if no actions are necessary
     */
    abstract getActions(): Array<DowntimeActionForType<T>> | undefined;

    override update(): void {
        const newActions = this.getActions();
        this._unsorted = true;

        if (newActions === undefined || newActions.length === 0) {
            const dispatched = this.dispatched;
            // we are of the opinion that we shouldn't do anything
            if (dispatched !== undefined) {
                if (!dispatched.valid) {
                    // discard the (outdated) handle
                    this.dispatched = undefined;
                    return;
                }

                // we previously told someone to do 'dispatched', but we're now of the opinion that nothing should be done
                // ask the handle whether it wants to continue or abort
                if (dispatched.shouldAbort()) {
                    dispatched.cancel("shouldAbort returned true");
                    dispatched.invalidate();

                    this.dispatched = undefined;
                }
            } else {
                // discard the entire backlog
                deleteAndDestroy(this.handles);
            }

            return;
        }

        for (const newAction of newActions) {
            const dispatched = this.dispatched;
            const newHandle = this.createHandle(newAction);

            if (dispatched !== undefined) {
                // potential conflict: we want to do 'newAction', but have
                // previously told someone to do 'dispatched'
                if (!dispatched.valid) {
                    // replace
                    this.dispatched = undefined;
                    this.handles.push(newHandle);
                    return;
                }

                if (dispatched.actionEquals(newAction)) {
                    // same action, no conflict
                    // don't need the new handle so destroy it
                    newHandle.destroy();
                    return;
                }

                // ask the dispatched action what to do
                if (dispatched.shouldYieldTo(newAction)) {
                    dispatched.invalidate("shouldYieldTo returned true");
                    this.dispatched = undefined;
                    this.handles.push(newHandle);
                } else {
                    newHandle.destroy();
                }
            } else {
                // place newHandle in the backlog, and discard any conflicting handle which may already be there
                findAndRemove(h => h.actionEquals(newAction), this.handles)[1]?.destroy();
                this.handles.push(newHandle);
            }
        }
    }

    override destroy(): void {
        super.destroy();

        deleteAndDestroy(this.handles);
    }
}

/**
 * State that a {@link DowntimeActionHandle} can be in
 */
export const enum HandleState {
    /**
     * Initial state, not started
     */
    Idle,
    /**
     * Action has been started, waiting for result
     */
    Started,
    /**
     * Action was manually cancelled
     */
    Cancelled,
    /**
     * Action finished normally, but desired result was not attained
     */
    Failed,
    /**
     * Action finished normally
     */
    Done
}

/**
 * Convenience for more easily interpreting {@linkcode DowntimeActionHandle.retryIfStalled}'s return result
 */
export const enum DthRetryResult {
    NowStarted,
    StillStalled,
    WasntStalled
}

// usage notes/preconditions
// - doStart returning `true` is the only way a handle can pass from Idle to Started
// - resume is only called on cancelled handles
// - updateState is only called on Started handles
// - invalidate can only be called on a dispatched handle
// - resume, doStart, doCancel, and updateState are never called on invalid handles

/**
 * Handle for an action whose progress you wish to monitor. Handles are bound to an action
 * and an actor, which is to say those two things are already pre-determined and immutable
 *
 * It's the owner's job to make sure this handle doesn't outlive any of its components
 */
export abstract class DowntimeActionHandle<T extends DowntimeActionType = DowntimeActionType> {
    readonly actor: PlayerBot;
    readonly action: DowntimeActionForType<T>;
    /**
     * `=== this.action.type`
     */
    readonly type: T;

    readonly duration: number;

    /**
     * Only valid if this action is {@link HandleState.Started started} and {@link DowntimeActionHandle.valid valid}
     */
    startTime = -1;
    state = HandleState.Idle;
    valid = true;

    constructor(actor: PlayerBot, action: DowntimeActionForType<T>) {
        this.actor = actor;
        this.action = action;
        this.type = action.type;
        this.duration = action.time;
    }

    /**
     * Called when this handle is dispatched
     */
    abstract onDispatched(): void;
    /**
     * Dispatch this handle and override the pool's currently-dispatched handle (if any) with this one
     */
    abstract overrideCurrent(): void;
    /**
     * Give this handle back so that it may be re-dispatched to someone else.
     * You should have already performed any relevant cleanup, this method will only reset
     * the handle to the {@link HandleState.Idle idle} state and unmark itself as dispatched
     */
    abstract giveBack(): void;

    /**
     * Start the action. Return true if started successfully
     */
    protected abstract doStart(): boolean;

    /**
     * Assumes the action is not already started
     *
     * Returns whether the action was started successfully
     */
    start(reason?: string): boolean {
        DEBUG: ASSERT(this.valid, `Handle '${this.getName()}' invalid`);
        DEBUG: ASSERT(this.state === HandleState.Idle, `Handle '${this.getName()}' in state ${DowntimeActionHandle.stateName(this.state)}`);

        const started = this.doStart();
        if (started) {
            this.startTime = this.actor.game.now;
            this.state = HandleState.Started;

            if (nb_debug_downtime) {
                Logger.log(`${this.actor.botId}: Started dth '${this.getName()}'${reason !== undefined ? ` (${reason})` : ""}`);
            }
        }
        return started;
    }

    /**
     * Restart an action that was previously {@link HandleState.Cancelled cancelled}
     *
     * If the restart fails (indicated by returning `false`), the handle will be in the
     * {@link HandleState.idle idle} state
     */
    resume(reason?: string): boolean {
        DEBUG: ASSERT(this.valid, `Handle '${this.getName()}' invalid`);
        DEBUG: ASSERT(this.isCancelled(), `Handle '${this.getName()}' not cancelled`);

        this.state = HandleState.Idle;
        const started = this.doStart();
        if (started) {
            this.startTime = this.actor.game.now;
            this.state = HandleState.Started;

            if (nb_debug_downtime) {
                Logger.log(`${this.actor.botId}: Resumed dth '${this.getName()}'${reason !== undefined ? ` (${reason})` : ""}`);
            }
        }
        return started;
    }

    /**
     * Restart the action. Calls {@link doStart} by default
     */
    protected doRestart(): boolean { return this.doStart(); }

    /**
     * Restart an action that previously {@link HandleState.Failed failed}
     * If the restart fails (indicated by returning `false`), the handle will be in the
     * {@link HandleState.idle idle} state
     */
    restart(reason?: string): boolean {
        DEBUG: ASSERT(this.valid, "Handle invalid");
        DEBUG: ASSERT(this.isFailed(), "Handle not failed");

        this.state = HandleState.Idle;
        const started = this.doRestart();
        if (started) {
            this.startTime = this.actor.game.now;
            this.state = HandleState.Started;

            if (nb_debug_downtime) {
                Logger.log(`${this.actor.botId}: Restarted dth '${this.getName()}'${reason !== undefined ? ` (${reason})` : ""}`);
            }
        }
        return started;
    }

    /**
     * Cancel the action. Return `true` if the action
     * was underway and got cancelled, return `false` otherwise
     *
     * You may assume the action has been started using {@link doStart}
     */
    protected abstract doCancel(): boolean;

    /**
     * Manually abort the action, but doesn't invalidate the handle
     *
     * Assumes the action is {@link HandleState.Started started}.
     */
    cancel(reason?: string): void {
        DEBUG: ASSERT(this.valid, "Handle invalid");
        DEBUG: ASSERT(this.isStarted(), "Handle not started");

        this.doCancel();
        this.state = HandleState.Cancelled;

        if (nb_debug_downtime) {
            Logger.log(`${this.actor.botId}: Cancelled dth '${this.getName()}'${reason !== undefined ? ` (${reason})` : ""}`);
        }
    }

    /**
     * Inform this handle that it has become invalid. *You should probably
     * be calling {@link DowntimeManager.invalidateDispatched} instead*
     */
    invalidate(reason?: string): void {
        this.valid = false;
        this.startTime = -1;

        if (nb_debug_downtime) {
            Logger.log(`${this.actor.botId}: Invalidated dth '${this.getName()}'${reason !== undefined ? ` (${reason})` : ""}`);
        }
    }

    /**
     * Convenience method bundling calls to {@link start}, {@link resume}, and {@link restart} (with the proper checks)
     *
     * @returns The result of whichever method was called, or `undefined` if none were called (this can happen if this method
     *          is called on a handle in the Done state, for example)
     */
    retryIfStalled(reason?: string): DthRetryResult {
        DEBUG: ASSERT(this.valid, "Handle invalid");

        if (this.isIdle()) return this.start(reason ?? "Retrying") ? DthRetryResult.NowStarted : DthRetryResult.StillStalled;
        if (this.isCancelled()) return this.resume(reason ?? "Retrying") ? DthRetryResult.NowStarted : DthRetryResult.StillStalled;
        if (this.isFailed()) return this.restart(reason ?? "Retrying") ? DthRetryResult.NowStarted : DthRetryResult.StillStalled;

        DEBUG: ASSERT(
            this.isDone() || this.isStarted(),
            "Handle state is none of Idle, Cancelled, Failed, Done, or Started; did you add a new state and " +
            `forget to update retryIfStalled? (current state is '${DowntimeActionHandle.stateName(this.state)}')`
        );

        return DthRetryResult.WasntStalled;
    }

    /**
     * Poll the actor's state in order to determine whether our action has finished and/or been successful.
     *
     * Assumes the handle is {@link HandleState.Started started}
     */
    abstract updateState(): void;

    /**
     * Whether this handle should yield to a new action. `other` will
     * not have an associated handle (and will thus not have been started),
     * and no assumptions about this handle are made, other than that it has
     * been dispatched to someone
     *
     * @returns `false` to have this action prevail (discard `other`). `true` to
     *          invalidate ourselves and have `other` take precedence
     */
    abstract shouldYieldTo(other: DowntimeActionForType<T>): boolean;

    /**
     * Whether this handle should stop itself right now. Doesn't assume anything
     * about this handle, other than that it has been dispatched to someone
     */
    abstract shouldAbort(): boolean;

    /**
     * Whether this handle refers to the same action as `other`.
     * The definition of "sameness" depends on the action in question; for example,
     * for actions that concern using an item, two actions are considered "the same"
     * if they're both saying to use the same item
     */
    abstract actionEquals(other: DowntimeActionForType<T>): boolean;

    isIdle(): boolean { return this.state === HandleState.Idle; }
    isStarted(): boolean { return this.state === HandleState.Started; }
    isCancelled(): boolean { return this.state === HandleState.Cancelled; }
    isFailed(): boolean { return this.state === HandleState.Failed; }
    isDone(): boolean { return this.state === HandleState.Done; }

    /**
     * Whether this handle terminated without succeeding its action. More specifically, tests for
     * {@link HandleState.Cancelled} and {@link HandleState.Failed}
     */
    isUnsuccessful(): boolean { return this.state === HandleState.Cancelled || this.state === HandleState.Failed; }
    /**
     * Whether this handle has finished. Tests for one of {@link HandleState.Done}, {@link HandleState.Cancelled}, and {@link HandleState.Failed}
     */
    isTerminated(): boolean { return this.state === HandleState.Cancelled || this.state === HandleState.Failed || this.state === HandleState.Done; }
    /**
     * Whether this handle could be restarted using {@link retryIfStalled}
     */
    isStalled(): boolean { return this.state === HandleState.Cancelled || this.state === HandleState.Failed || this.state === HandleState.Idle; }

    abstract getName(): string;

    static stateName(state: HandleState): string {
        switch (state) {
            /* eslint-disable @stylistic/no-multi-spaces */
            case HandleState.Idle:      return "Idle";
            case HandleState.Started:   return "Started";
            case HandleState.Cancelled: return "Cancelled";
            case HandleState.Failed:    return "Failed";
            case HandleState.Done:      return "Done";
            /* eslint-enable @stylistic/no-multi-spaces */
        }

        DEBUG: ASSERT(
            false,
            "Did you add a new state and forget to update DowntimeActionHandle.stateName?"
        );
    }

    getDebugString(): string {
        return `${this.getName()} (${DowntimeActionHandle.stateName(this.state)})`;
    }

    destroy(): void {
        this.valid = false;

        // @ts-expect-error destructor
        this.action = undefined;

        // @ts-expect-error destructor
        this.actor = undefined;
    }
}

interface ItemChoice {
    item: HealingItemDefinition
    throughput: number
}

/**
 * Handler wrapping around the usage of an item which replenishes a certain quantity (e.g. adrenaline)
 */
abstract class ItemHandler<T extends DowntimeActionType.Heal | DowntimeActionType.Adren> extends SingleHandlePool<T> {
    abstract getDeficit(): number;
    abstract getQuantity(): number;

    protected abstract getCandidates(): HealingItemDefinition[];

    protected readonly _itemHandle = class extends DowntimeActionHandle<T> {
        protected _startQty = 0;
        protected _targetQty = 0;
        protected _restoredQty = 0;

        protected readonly This: ItemHandler<T>;
        constructor(
            containing: ItemHandler<T>,
            actor: PlayerBot,
            action: DowntimeActionForType<T>
        ) {
            super(actor, action);
            this.This = containing;

            this._startQty = action.qty;
            this._restoredQty = action.item.restoreAmount - action.waste;
            this._targetQty = action.qty + this._restoredQty;
        }

        override onDispatched(): void {
            DEBUG: ASSERT(!this.This.handleDispatched, "Pool already dispatched a handle");
            DEBUG: ASSERT(this.This.handle === this, `Pool's handle (${this.This.handle?.getDebugString()}) is not me (${this.getDebugString()})`);

            this.This.handleDispatched = true;
        }

        override overrideCurrent(): void {
            if (this.This.handle !== this) {
                if (this.This.handleDispatched) {
                    this.This.handle?.invalidate(`Overridden by ${this.getName()}`);
                }
                this.This.handle = this;
            }
            this.This.handleDispatched = true;
        }

        override giveBack(): void {
            DEBUG: ASSERT(this.This.handleDispatched, "Pool hasn't dispatched a handle");
            DEBUG: ASSERT(this.This.handle === this, `Pool's handle (${this.This.handle?.getDebugString()}) is not me (${this.getDebugString()})`);

            this.This.handleDispatched = false;
            this.startTime = -1;
            this.state = HandleState.Idle;
        }

        override invalidate(reason?: string): void {
            super.invalidate(reason);

            DEBUG: ASSERT(this.This.handleDispatched, "Invalidate called, but pool hasn't dispatched a handle");
            DEBUG: ASSERT(this.This.handle === this, `Pool's handle (${this.This.handle?.getDebugString()}) is not me (${this.getDebugString()})`);

            this.This.handle = undefined;
            this.This.handleDispatched = false;
        }

        protected override doStart(): boolean {
            if (this.actor.isUsingHealingItem()) return false;

            this.actor.stopAttackingHindrance();

            const { action, actor } = this;
            actor.useHealingItem(action.item);
            return actor.healingItemBeingUsed() === action.item;
        }

        protected override doCancel(): boolean {
            if (this.actor.healingItemBeingUsed() !== this.action.item) return false;
            this.actor.cancelAction();
            return true;
        }

        override updateState(): void {
            DEBUG: ASSERT(this.valid, `Handle '${this.getName()}' invalid`);
            DEBUG: ASSERT(this.isStarted(), `Handle '${this.getName()}' not started`);

            const { action, actor } = this;
            const ent = actor;

            const currentQty = this.This.getQuantity();
            if (currentQty >= this._targetQty) {
                // did reach target, consider the action as "succeeded"
                if (nb_debug_downtime) {
                    Logger.log(`Dth ${this.getName()} considering itself Done due to reaching target`);
                }
                this.state = HandleState.Done;
                return;
            }

            const item = ent.healingItemBeingUsed();
            if (item === undefined) {
                // not using an item -> check to see how much was restored
                const actuallyRestored = currentQty - this._startQty;

                if (actuallyRestored > 0.8 * this._restoredQty) {
                    // consider ourselves done if we nevertheless restored 80% of what we wanted to restore
                    if (nb_debug_downtime) {
                        Logger.log(`Dth ${this.getName()} considering itself Done due to acceptably-reached target`);
                    }

                    this.state = HandleState.Done;
                } else {
                    if (nb_debug_downtime) {
                        Logger.log(`Dth ${this.getName()} considering itself Failed due to missed target`);
                    }

                    // didn't reach target, consider the action as failed
                    this.state = HandleState.Failed;
                }

                return;
            }

            if (item !== action.item) {
                if (nb_debug_downtime) {
                    Logger.log(`Dth ${this.getName()} considering itself Cancelled due to changed item`);
                }
                // changed items -> our item got tossed out
                this.state = HandleState.Cancelled;
                return;
            }
        }

        override actionEquals(other: DowntimeActionForType<T>): boolean {
            return this.action.item === other.item;
        }

        override shouldYieldTo(other: DowntimeActionForType<T>): boolean {
            if (!this.isStarted()) return !this.isDone() && other.item.useTime < this.action.item.useTime;

            const useTime = this.action.item.useTime;
            const timeLeft = useTime - this.actor.game.now + this.startTime;

            // if the other item is faster to use (with a 10% margin to encode 'sunk cost') switch to it
            return other.item.useTime < timeLeft * 0.9;
        }

        override shouldAbort(): boolean {
            return this.isStarted()
                && (
                    !this.isDone()
                    && this.This.getQuantity() >= this._targetQty
                );
        }

        override getName(): string { return `UseItem (${this.action.item.name})`; }

        override destroy(): void {
            super.destroy();

            // @ts-expect-error destructor
            this.This = undefined;
        }
    };

    override getAction(): DowntimeActionForType<T> | undefined {
        const quantity = this.getQuantity();
        const deficit = this.getDeficit();

        if (deficit <= 0) return;

        const candidates = this.getCandidates();

        if (candidates.length === 0) return;

        let choice: ItemChoice | undefined;

        for (const item of candidates) {
            choice = this.pickBestCandidate(choice, item, quantity, deficit);
        }

        if (choice === undefined) return;
        const item = choice.item;

        const waste = Numeric.max(0, item.restoreAmount - deficit);
        const action: DowntimeActionForType<T> = {
            item,
            qty: quantity,
            waste,
            type: this.type,
            time: item.useTime * 1e3
        };

        return action;
    }

    protected relativeWasteThreshold(): number {
        return this.actor.isInCombat() ? 0.25 : 0.05;
    }

    protected pickBestCandidate(
        incumbent: ItemChoice | undefined,
        item: HealingItemDefinition,
        quantity: number,
        deficit: number
    ): ItemChoice | undefined {
        const ent = this.actor;
        const items = ent.inventory.items;
        if (!items.hasItem(item.idString)) return incumbent;

        const restoreAmount = item.restoreAmount;
        const relativeWaste = (restoreAmount - deficit) / restoreAmount;

        if (relativeWaste > this.relativeWasteThreshold()) return incumbent;
        // using this item is too wasteful
        const effectiveThroughput = Numeric.min(restoreAmount, deficit) / item.useTime;
        const incumbentThroughput = incumbent?.throughput ?? -Infinity;

        if (
            // if the effective throughputs are the same, tiebreak with use time
            effectiveThroughput === incumbentThroughput
                ? item.useTime < (incumbent?.item?.useTime ?? Infinity)
                : effectiveThroughput > incumbentThroughput
        ) {
            return {
                item,
                throughput: effectiveThroughput
            };
        }

        return incumbent;
    }

    override createHandle(action: DowntimeActionForType<T>): DowntimeActionHandle<T> {
        return new this._itemHandle(this, this.actor, action);
    }
}

export class HealHandler extends ItemHandler<DowntimeActionType.Heal> {
    constructor(actor: PlayerBot) {
        super(actor, DowntimeActionType.Heal);
    }

    protected static _healingItems: HealingItemDefinition[] | undefined;
    protected override getCandidates(): HealingItemDefinition[] {
        return HealHandler._healingItems ??= HealingItems.definitions.filter(def => def.healType === HealType.Health);
    }

    override getDeficit(): number { return this.actor.maxHealth - this.actor.health; }
    override getQuantity(): number { return this.actor.health; }

    protected pickBestCandidate(
        incumbent: ItemChoice | undefined,
        item: HealingItemDefinition,
        quantity: number,
        deficit: number
    ): ItemChoice | undefined {
        const ent = this.actor;
        const healing = Player.healingForAdren(ent.adrenaline);

        if (item.restoreAmount < healing * item.useTime) return incumbent;

        return super.pickBestCandidate(incumbent, item, quantity, deficit);
    }
}

export class AdrenHandler extends ItemHandler<DowntimeActionType.Adren> {
    constructor(actor: PlayerBot) {
        super(actor, DowntimeActionType.Adren);
    }

    protected static _healingItems: HealingItemDefinition[] | undefined;
    protected override getCandidates(): HealingItemDefinition[] {
        return AdrenHandler._healingItems ??= HealingItems.definitions.filter(def => def.healType === HealType.Adrenaline);
    }

    override getDeficit(): number { return this.actor.maxAdrenaline - this.actor.adrenaline; }
    override getQuantity(): number { return this.actor.adrenaline; }
}

export class ReloadHandler extends ManyHandlePool<DowntimeActionType.Reload> {
    constructor(actor: PlayerBot) {
        super(
            actor,
            DowntimeActionType.Reload,
            (a, b) => b.action.loadedPerT - a.action.loadedPerT
        );
    }

    override getActions(): Array<DowntimeActionForType<DowntimeActionType.Reload>> | undefined {
        const guns = this.actor.inventory.weapons.filter((
            w => w?.category === DefinitionType.Gun && w.ammoNotFull()
        ) as (w?: InventoryItem) => w is GunItem);

        if (guns.length === 0) return;

        return guns.map(gun => this.downtimeActionForGun(gun)).sort((a, b) => b.loadedPerT - a.loadedPerT);
    }

    protected downtimeActionForGun(gun: GunItem): DowntimeActionForType<DowntimeActionType.Reload> {
        const definition = gun.definition;
        const fullReload = definition.reloadFullOnEmpty && gun.ammo <= 0;
        const maxCap = gun.currentMaxCapacity();
        let loadCount: number;
        let timeTaken: number;

        if (fullReload) {
            loadCount = maxCap;
            timeTaken = definition.fullReloadTime;
        } else {
            const deficit = maxCap - gun.ammo;

            const desiredLoad = definition.shotsPerReload !== undefined
                ? Numeric.min(deficit, definition.shotsPerReload * (definition.isDual ? 2 : 1))
                : deficit;

            const ent = this.actor;
            const invItems = ent.inventory.items;

            loadCount = ent.hasPerk(PerkIds.InfiniteAmmo)
                ? desiredLoad
                : Numeric.min(
                    invItems.getItem(definition.ammoType),
                    desiredLoad
                );
            timeTaken = definition.reloadTime;
        }

        return {
            item: gun,
            loadedPerT: loadCount / timeTaken,
            ammo: gun.ammo,
            restored: loadCount,
            time: timeTaken * 1e3,
            type: DowntimeActionType.Reload
        } satisfies DowntimeActionForType<DowntimeActionType.Reload>;
    }

    protected static readonly _handle = class extends DowntimeActionHandle<DowntimeActionType.Reload> {
        protected _startQty = 0;
        protected _targetQty = 0;
        protected _restoredQty = 0;

        protected readonly This: ReloadHandler;
        constructor(
            containing: ReloadHandler,
            actor: PlayerBot,
            action: DowntimeActionForType<DowntimeActionType.Reload>
        ) {
            super(actor, action);
            this.This = containing;

            this._startQty = action.ammo;
            this._restoredQty = action.restored;
            this._targetQty = this._startQty + this._restoredQty;
        }

        override onDispatched(): void {
            DEBUG: ASSERT(this.This.dispatched === undefined, `Manager already dispatched a handle (${this.This.dispatched?.getName()})`);

            this.This.dispatched = this;
            removeFrom(this.This.handles, this);
        }

        override overrideCurrent(): void {
            if (this.This.dispatched !== this) {
                this.This.dispatched?.invalidate(`Overridden by ${this.getName()}`);
                this.This.dispatched = this;
            }
        }

        override giveBack(): void {
            DEBUG: ASSERT(this.This.dispatched !== undefined, "Manager hasn't dispatched a handle");

            this.This.dispatched = undefined;
            this.startTime = -1;
            this.state = HandleState.Idle;

            const handles = this.This.handles;
            // see if there's a handle in the backlog that conflicts with us; if so, ask it whether to yield
            const handleCount = handles.length;

            let resolved = false;
            for (let i = 0; i < handleCount; ++i) {
                const handle = handles[i];

                if (handle.actionEquals(this.action)) {
                    if (handle.shouldYieldTo(this.action)) {
                        handle.destroy();
                        handles[i] = this;
                    } else {
                        this.destroy();
                    }

                    resolved = true;
                    break;
                }
            }

            // if no one in the backlog matched us, then we can insert ourselves
            if (!resolved) handles.push(this);
        }

        override invalidate(reason?: string): void {
            super.invalidate(reason);

            DEBUG: ASSERT(this.This.dispatched === this, `Pool's handle (${this.This.dispatched?.getDebugString()}) is not me (${this.getDebugString()})`);

            this.This.dispatched = undefined;
        }

        protected override doStart(): boolean {
            const { action, actor } = this;
            const player = actor;

            if (player.isReloading()) return false;
            if (!player.inventory.weapons.includes(action.item)) return false;

            actor.stopAttackingHindrance();

            actor.switchTo(this.action.item, true);
            this.action.item.reload(/* if we want to cheat, we can put true here to skip the fire delay check lol */);
            // reloads ignore switch delay
            return player.gunBeingReloaded() === action.item;
        }

        protected override doCancel(): boolean {
            if (this.actor.gunBeingReloaded() !== this.action.item) return false;
            this.actor.cancelAction();
            return true;
        }

        override updateState(): void {
            DEBUG: ASSERT(this.valid, `Handle '${this.getName()}' invalid`);
            DEBUG: ASSERT(this.isStarted(), `Handle '${this.getName()}' not started`);

            const { action, actor } = this;
            const ent = actor;

            const currentQty = this.action.item.ammo;
            if (currentQty >= this._targetQty) {
                // did reach target, consider the action as "succeeded"
                if (nb_debug_downtime) {
                    Logger.log(`Dth ${this.getName()} considering itself Done due to reaching target`);
                }
                this.state = HandleState.Done;
                return;
            }

            const item = ent.gunBeingReloaded();
            if (item === undefined) {
                // not reloading, check to see how much we restored
                const actuallyRestored = currentQty - this._startQty;

                if (actuallyRestored > 0.8 * this._restoredQty) {
                    // consider ourselves done if we nevertheless restored 80% of what we wanted to restore
                    // for reloads, this basically never happens, but meh
                    if (nb_debug_downtime) {
                        Logger.log(`Dth ${this.getName()} considering itself Done due to acceptably-reached target`);
                    }

                    this.state = HandleState.Done;
                } else {
                    if (nb_debug_downtime) {
                        Logger.log(`Dth ${this.getName()} considering itself Failed due to missed target`);
                    }

                    // didn't reach target
                    this.state = HandleState.Failed;
                }

                return;
            }

            if (item !== action.item) {
                if (nb_debug_downtime) {
                    Logger.log(`Dth ${this.getName()} considering itself Cancelled due to changed item`);
                }
                // changed items -> our item got tossed out
                this.state = HandleState.Cancelled;
                return;
            }
        }

        override actionEquals(other: DowntimeActionForType<DowntimeActionType.Reload>): boolean {
            return this.action.item === other.item;
        }

        override shouldYieldTo(other: DowntimeActionForType<DowntimeActionType.Reload>): boolean {
            if (!this.isStarted()) return !this.isDone() && other.time < this.action.time;

            const useTime = this.action.time;
            const timeLeft = useTime - this.actor.game.now + this.startTime;

            // there are basically no scenarios where this would trigger, but nevertheless, reuse the
            // same logic as for the item ones, with a heightened 'sunk cost' of 20%
            return other.time < timeLeft * 0.8;
        }

        override shouldAbort(): boolean {
            return this.isStarted()
                && (
                    !this.isDone()
                    && this.action.item.ammo >= this._targetQty
                );
        }

        override getName(): string { return `ReloadItem (${this.action.item.definition.name})`; }

        override destroy(): void {
            super.destroy();

            // @ts-expect-error destructor
            this.This = undefined;
        }
    };

    override createHandle(action: DowntimeActionForType<DowntimeActionType.Reload>): DowntimeActionHandle<DowntimeActionType.Reload> {
        return new ReloadHandler._handle(this, this.actor, action);
    }
}

export class ReviveHandler extends ManyHandlePool<DowntimeActionType.Revive> {
    constructor(actor: PlayerBot) {
        super(
            actor, DowntimeActionType.Revive,
            // TODO
            (a, b) => a.action.target.id - b.action.target.id
        );
    }

    override getActions(): Array<DowntimeActionForType<DowntimeActionType.Revive>> | undefined {
        // const ent = this.actor;
        // TODO
        return [];
    }

    protected static readonly _handle = class extends DowntimeActionHandle<DowntimeActionType.Revive> {
        protected _startQty = 0;
        protected _targetQty = 0;
        protected _restoredQty = 0;

        protected readonly This: ReviveHandler;
        constructor(
            containing: ReviveHandler,
            actor: PlayerBot,
            action: DowntimeActionForType<DowntimeActionType.Revive>
        ) {
            super(actor, action);
            this.This = containing;
        }

        override onDispatched(): void {
            DEBUG: ASSERT(this.This.dispatched === undefined, `Manager already dispatched a handle (${this.This.dispatched?.getName()})`);

            this.This.dispatched = this;
            removeFrom(this.This.handles, this);
        }

        override overrideCurrent(): void {
            if (this.This.dispatched !== this) {
                this.This.dispatched?.invalidate(`Overridden by ${this.getName()}`);
                this.This.dispatched = this;
            }
        }

        override giveBack(): void {
            DEBUG: ASSERT(this.This.dispatched !== undefined, "Manager hasn't dispatched a handle");

            this.This.dispatched = undefined;
            this.startTime = -1;
            this.state = HandleState.Idle;

            const handles = this.This.handles;
            // see if there's a handle in the backlog that conflicts with us; if so, ask it whether to yield
            const handleCount = handles.length;

            let resolved = false;
            for (let i = 0; i < handleCount; ++i) {
                const handle = handles[i];

                if (handle.actionEquals(this.action)) {
                    if (handle.shouldYieldTo(this.action)) {
                        handle.destroy();
                        handles[i] = this;
                    } else {
                        this.destroy();
                    }

                    resolved = true;
                    break;
                }
            }

            // if no one in the backlog matched us, then we can insert ourselves
            if (!resolved) handles.push(this);
        }

        override invalidate(reason?: string): void {
            super.invalidate(reason);

            DEBUG: ASSERT(this.This.dispatched === this, `Pool's handle (${this.This.dispatched?.getDebugString()}) is not me (${this.getDebugString()})`);

            this.This.dispatched = undefined;
        }

        protected override doStart(): boolean {
            // const { action, actor } = this;
            // const player = actor;

            // TODO
            return false;
        }

        protected override doCancel(): boolean {
            // if (this.actor.gunBeingReloaded() !== this.action.item) return false;
            this.actor.cancelAction();
            return true;
        }

        override updateState(): void {
            DEBUG: ASSERT(this.valid, `Handle '${this.getName()}' invalid`);
            DEBUG: ASSERT(this.isStarted(), `Handle '${this.getName()}' not started`);

            // const { action, actor } = this;
            // const ent = actor;
            // TODO
        }

        override actionEquals(other: DowntimeActionForType<DowntimeActionType.Revive>): boolean {
            return this.action.target === other.target;
        }

        override shouldYieldTo(other: DowntimeActionForType<DowntimeActionType.Revive>): boolean {
            // TODO
            return false;
        }

        override shouldAbort(): boolean {
            // TODO
            return false;
        }

        override getName(): string { return `RevivePlayer (${this.action.target.name})`; }

        override destroy(): void {
            super.destroy();

            // @ts-expect-error destructor
            this.This = undefined;
        }
    };

    override createHandle(action: DowntimeActionForType<DowntimeActionType.Revive>): DowntimeActionHandle<DowntimeActionType.Revive> {
        return new ReviveHandler._handle(this, this.actor, action);
    }
}
