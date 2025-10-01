import { PlayerActions } from "@common/constants";
import { HealType, type HealingItemDefinition } from "@common/definitions/items/healingItems";
import { PerkIds } from "@common/definitions/items/perks";
import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import type { PlayerAction } from "../../../inventory/action";
import type { GunItem } from "../../../inventory/gunItem";
import type { Player } from "../../../objects/player";
import { ASSERT } from "../../../utils/debug";
import type { PlayerBot } from "../../bot";
import { nb_debug_downtime } from "../../debugControl";
import { CountdownTimer } from "../../util/countdownTimer";
import { AdrenHandler, type DowntimeActionHandle, type HandlePool, HandleState, HealHandler, ReloadHandler, ReviveHandler } from "./handlePool";

/*
    so the player action api doesn't provide a mechanism for checking that it's done (or for checking its state at all, really)
    meaning that you can't do like, 'if (player.action.done)' or 'if (player.action.cancelled)'
    so this system was built around monitoring the desired effects of those actions (e.g. we consider a healing action 'done'
    if we notice an increase in player health)

    that's actually fine though, since it allows us to account for external factors (e.g. for the aforementioned healing
    action, maybe the player is healed by a crossbow; the "effect-based" monitoring will detect this and appropriately mark
    itself as 'done', since we did end up getting the desired effect)
*/

/*
    the downtime system functions as follows: we classify "downtime actions" (aka things you'd wanna do if you have nothing
    else to do) into three categories. 'heal' for restoring health, 'adren' for restoring adren, and 'reload' for reloading
    guns. however we can only do one of them at a time; thus the manager gives out a "handle" to a recipient. this 'handle'
    is an abstract representation of the action in question, in that you can start it, stop it, check if it's cancelled,
    suspend it, resume it, check if it's done, etc.

    because these actions can only occur one at a time (can't reload while taking a soda, for example), it's also important
    to be able to manage these 'handles', and their priority. when the manager "gives out a handle", this is referred to as
    "dispatching"; the manager raises an error if there's ever an attempt to dispatch more than one handle at a time.
    when a handle is no longer needed, the client 'invalidates' it, thus signalling to the manager that it is done with it.

    it should also be made clear that the downtime management system here is concerned with "what to do with downtime", but
    not with "what is downtime"; that responsibility belongs to the bot's action tree. retaking the example of adrenaline,
    the aforementioned "adrenaline manager" is in charge of providing the answer to the question "if the bot could use an
    adrenaline item right now, which one—if any—should it use?". however, it is not in charge of answering "should the bot
    use an adrenaline item right now?". that would be the jurisdiction of th bot's action tree. for example, if a bot is
    chasing an opponent and their current action is BotAttack, then it's up to BotAttack to figure out "hm, i have time
    to spare. let me consult the downtime manager to see what i can do right now". if a bot is hiding behind cover, the
    HoldPosition action might say "the threat i was hiding from is now retreating. before giving chase, let me make sure
    i'm fit to fight by making sure i'm properly healed."

    getting into more implementation details, each of the three action types has its own 'manager', whose responsibility is
    to figure out what actions of that type might be relevant right now. for example, the 'adren manager' is responsible for
    figuring out what adrenaline item the bot should use.

    there's also (for now) a difference between an "action" and a "handle". in this context, an "action" is an abstract
    representation of something a bot could do, usually accompanied by related information (how long will it take? how
    efficient is it? etc). a "handle" is sort of like an "instance" of the action, in that it provides mechanisms for
    executing and monitoring the execution of an aforementioned action.

    dispatching a handle transfers ownership of it to the receiver, meaning it's their responsibility to destroy it
*/

export const enum DowntimeActionType {
    Heal,
    Adren,
    Reload,
    Revive
}

interface DtaSpecificMap {
    [DowntimeActionType.Heal]: { item: HealingItemDefinition, qty: number, waste: number }
    [DowntimeActionType.Adren]: { item: HealingItemDefinition, qty: number, waste: number }
    [DowntimeActionType.Reload]: { item: GunItem, ammo: number, restored: number, loadedPerT: number }
    [DowntimeActionType.Revive]: { target: Player }
};

export type DowntimeActionForType<T extends DowntimeActionType> =
    DowntimeActionType extends T
        ? { [U in DowntimeActionType]: DtaSpecificMap[U] & { readonly type: U, time: number } }[T]
        : DtaSpecificMap[T] & { readonly type: T, time: number };

export type DowntimeAction = DowntimeActionForType<DowntimeActionType>;

/**
 * Manages actions a bot wishes to partake in during "downtime"
 */
export class DowntimeManager {
    readonly actor: PlayerBot;

    protected readonly updateCountdown: CountdownTimer;
    updateRate: number;

    readonly healHandler: HandlePool<DowntimeActionType.Heal>;
    readonly adrenHandler: HandlePool<DowntimeActionType.Adren>;
    readonly reloadHandler: HandlePool<DowntimeActionType.Reload>;
    readonly reviveHandler: HandlePool<DowntimeActionType.Revive>;

    /**
     * The currently-dispatched handle, if any
     */
    currentHandle: DowntimeActionHandle | undefined;

    constructor(
        actor: PlayerBot,
        {
            updateRate,
            healHandler,
            adrenHandler,
            reloadHandler,
            reviveHandler
        }: {
            updateRate?: number
            healHandler?: HandlePool<DowntimeActionType.Heal>
            adrenHandler?: HandlePool<DowntimeActionType.Adren>
            reloadHandler?: HandlePool<DowntimeActionType.Reload>
            reviveHandler?: HandlePool<DowntimeActionType.Revive>
        } = {}
    ) {
        this.actor = actor;
        this.updateCountdown = new CountdownTimer(actor.game);

        this.healHandler = healHandler ?? new HealHandler(actor);
        this.adrenHandler = adrenHandler ?? new AdrenHandler(actor);
        this.reloadHandler = reloadHandler ?? new ReloadHandler(actor);
        this.reviveHandler = reviveHandler ?? new ReviveHandler(actor);

        this.updateRate = updateRate ?? 0;
        this.updateCountdown.start(this.updateRate);
        this.currentHandle = undefined;
    }

    upkeep(): void {
        this.healHandler.upkeep();
        this.adrenHandler.upkeep();
        this.reloadHandler.upkeep();
        this.reviveHandler.upkeep();
    }

    lateUpkeep(): void {
        // double-check what we _want_ to be doing vs what the bot is _actually_ doing
        const currentAction = this.actor.getAction();

        if (this.currentHandle !== undefined) {
            if (this.currentHandle.valid) {
                if (
                    currentAction !== undefined
                    && !DowntimeManager.handleEqualsAction(this.currentHandle, currentAction)
                ) {
                    const oldName = this.currentHandle.getName();
                    this.invalidateDispatched(`Overridden by '${currentAction.constructor.name}'`);
                    this.currentHandle = this.handleFromAction(currentAction);
                    this.currentHandle.overrideCurrent();
                    this.currentHandle.startTime = currentAction.startTime;
                    this.currentHandle.state = HandleState.Started;

                    if (nb_debug_downtime) {
                        Logger.log(`Overriding ${oldName} with ${this.currentHandle.getName()} from actor's '${currentAction.constructor.name}'`);
                    }
                }
            } else {
                this.currentHandle = undefined;
            }
        } else {
            if (currentAction !== undefined) {
                // mismatch
                this.currentHandle = this.handleFromAction(currentAction);
                this.currentHandle.overrideCurrent();
                this.currentHandle.startTime = currentAction.startTime;
                this.currentHandle.state = HandleState.Started;

                if (nb_debug_downtime) {
                    Logger.log(`Adopting ${this.currentHandle.getName()} from actor's '${currentAction.constructor.name}'`);
                }
            }
        }
    }

    protected static handleEqualsAction(handle: DowntimeActionHandle, action: PlayerAction): boolean {
        const handleAction = handle.action;

        switch (handleAction.type) {
            case DowntimeActionType.Heal:
            case DowntimeActionType.Adren: {
                return action.type === PlayerActions.UseItem
                    && action.item === handleAction.item;
            }
            case DowntimeActionType.Reload: {
                return action.type === PlayerActions.Reload
                    && action.item === handleAction.item;
            }
            case DowntimeActionType.Revive: {
                return action.type === PlayerActions.Revive
                    && action.target === handleAction.target;
            }
        }
    }

    protected handleFromAction(action: PlayerAction): DowntimeActionHandle {
        DEBUG: ASSERT(action.type !== PlayerActions.None, "Invalid action of type 'None'");
        const actor = action.player;
        DEBUG: ASSERT(actor === this.actor, "Mismatched actors");

        switch (action.type) {
            case PlayerActions.Reload: {
                const item = action.item;
                const definition = item.definition;

                const capacity = item.currentMaxCapacity();
                const hasInfiniteAmmo = actor.hasPerk(PerkIds.InfiniteAmmo);

                const desiredLoad = Numeric.min(
                    definition.shotsPerReload !== undefined && !action.fullReload
                        ? (definition.isDual ? 2 : 1) * definition.shotsPerReload
                        : capacity,
                    capacity - item.ammo
                );

                const toLoad = hasInfiniteAmmo
                    ? desiredLoad
                    : Numeric.min(
                        actor.inventory.items.getItem(definition.ammoType),
                        desiredLoad
                    );

                return this.reloadHandler.createHandle({
                    type: DowntimeActionType.Reload,
                    item,
                    ammo: item.ammo,
                    restored: toLoad,
                    time: action.time,
                    loadedPerT: toLoad / action.time
                });
            }
            case PlayerActions.UseItem: {
                const item = action.item;
                DEBUG: ASSERT(item.healType !== HealType.Special, "cringe ahhh");

                if (item.healType === HealType.Health) {
                    return this.healHandler.createHandle({
                        type: DowntimeActionType.Heal,
                        item,
                        qty: actor.health,
                        waste: Numeric.max(0, item.restoreAmount - actor.maxHealth + actor.health),
                        time: action.time
                    });
                } else {
                    return this.adrenHandler.createHandle({
                        type: DowntimeActionType.Adren,
                        item,
                        qty: actor.adrenaline,
                        waste: Numeric.max(0, item.restoreAmount - actor.maxHealth + actor.health),
                        time: action.time
                    });
                }
            }
            case PlayerActions.Revive: {
                return this.reviveHandler.createHandle({
                    type: DowntimeActionType.Revive,
                    target: action.target,
                    time: action.time
                });
            }
        }
    }

    threatTooCloseForHandle(handle: DowntimeActionHandle, threat: Player, out?: { minFlyTime: number }): boolean {
        if (!handle.isStarted()) return false;

        const timeLeft = this.actor.game.now - handle.startTime + handle.duration;
        const flyTime = this.actor.getFlyTimeForTarget(threat);
        const timeDiff = timeLeft - flyTime;

        const fracThreshold = 0.2; // magic number
        const diffThreshold = 100; // magic number

        if (timeDiff > diffThreshold && timeDiff / timeLeft < fracThreshold) {
            if (out !== undefined) {
                out.minFlyTime = Numeric.max(flyTime + diffThreshold, timeDiff / fracThreshold);
            }
            return true;
        }

        return false;
    }

    update(): void {
        if (!this.updateCountdown.isElapsed()) return;

        this.updateCountdown.start(this.updateRate);

        this.healHandler.update();
        this.adrenHandler.update();
        this.reloadHandler.update();
        this.reviveHandler.update();
    }

    /**
     * Dispatches the handle with the highest priority, if one exists. Only call this
     * method if no dispatched handle currently exists
     */
    takeNextHandle(): DowntimeActionHandle | undefined {
        const res = this.peekNextHandle();
        res?.take();

        return res?.handle;
    }

    takeNextHandleWhere(matches: (handle: DowntimeActionHandle) => boolean): DowntimeActionHandle | undefined {
        DEBUG: ASSERT(this.currentHandle === undefined, `Handle already dispatched (${this.currentHandle?.getDebugString()})`);

        const healHandle = this.healHandler.firstAvailableHandleWhere(matches);
        const adrenHandle = this.adrenHandler.firstAvailableHandleWhere(matches);
        const reloadHandle = this.reloadHandler.firstAvailableHandleWhere(matches);
        const reviveHandle = this.reviveHandler.firstAvailableHandleWhere(matches);

        const pick = this.pickHandle(healHandle, reloadHandle, adrenHandle, reviveHandle);
        if (pick !== undefined) this.takeHandle(pick);
        return pick;
    }

    /**
     * If `handle` is `undefined`, this function does nothing
     */
    protected takeHandle<T extends DowntimeActionHandle | undefined>(handle: T): T {
        DEBUG: ASSERT(this.currentHandle === undefined, `Handle already dispatched (${this.currentHandle?.getDebugString()})`);

        if (handle !== undefined) {
            handle.onDispatched();
            this.currentHandle = handle;
        }
        return handle;
    }

    protected pickHandle(
        healHandle: DowntimeActionHandle<DowntimeActionType.Heal> | undefined,
        reloadHandle: DowntimeActionHandle<DowntimeActionType.Reload> | undefined,
        adrenHandle: DowntimeActionHandle<DowntimeActionType.Adren> | undefined,
        reviveHandle: DowntimeActionHandle<DowntimeActionType.Revive> | undefined
    ): DowntimeActionHandle | undefined {
        let handle: DowntimeActionHandle | undefined;
        if (healHandle !== undefined) {
            // health always takes priority
            handle = healHandle;
        } else {
            // otherwise it depends on whether we're in combat or not
            let firstPick: DowntimeActionHandle | undefined;
            let secondPick: DowntimeActionHandle | undefined;

            if (this.actor.isInCombat()) {
                firstPick = reloadHandle;
                secondPick = adrenHandle;
            } else {
                firstPick = adrenHandle;
                secondPick = reloadHandle;
            }

            handle = firstPick ?? secondPick ?? reviveHandle;
        }

        return handle;
    }

    /**
     * If this manager does not have a dispatched handle, dispatch the one
     * with the highest priority
     *
     * @param filter Optional filter to eliminate/pick handles
     * @returns The newly-dispatched handle. If the manager already dispatched a handle at the
     *          time of calling, `undefined` is returned
     */
    takeHandleIfNotDispatched(filter?: (handle: DowntimeActionHandle) => boolean): DowntimeActionHandle | undefined {
        if (this.currentHandle !== undefined) return;

        return filter === undefined
            ? this.takeNextHandle()
            : this.takeNextHandleWhere(filter);
    }

    /**
     * If this manager does not have a dispatched handle, dispatch and start the next handle
     * with highest priority, if one exists. If this manager does have a dispatched handle,
     * this method does nothing
     *
     * @param filter Optional filter to eliminate/pick handles
     * @returns An empty pair is returned if
     * - This manager had a dispatched handle at the time of calling
     * - There was no dispatched handle, but also no 'next' handle to take
     *
     * Otherwise, the returned pair contains the newly-dispatched handle as its first element,
     * and the result of {@link DowntimeActionHandle.start} as its second
     *
     * @example Because the returned result is always an object, it can be destructured & inspected in a type-safe manner:
     * ```ts
     *const { handle, started } = manager.startNextHandle();
     *
     * if (handle !== undefined) {
     *     // 'started' is a boolean here
     *     // this trick also works in reverse, using 'if started !== undefined'
     * }
     */
    startNextHandle(reason?: string, filter?: (handle: DowntimeActionHandle) => boolean): { handle: DowntimeActionHandle, started: boolean } | { handle?: never, started?: never } {
        if (this.currentHandle !== undefined) return {};

        const handle = filter === undefined
            ? this.takeNextHandle()
            : this.takeNextHandleWhere(filter);

        if (handle === undefined) return {};

        return { handle, started: handle.start(reason) };
    }

    /**
     * Whether this manager could potentially dispatch a handle. Does not
     * take into account whether this manager has a currently dispatched handle
     */
    canDispatchHandle(): boolean {
        return this.healHandler.firstAvailableHandle() !== undefined
            || this.adrenHandler.firstAvailableHandle() !== undefined
            || this.reloadHandler.firstAvailableHandle() !== undefined
            || this.reviveHandler.firstAvailableHandle() !== undefined;
    }

    peekNextHandle(): { handle: DowntimeActionHandle, take(): void } | undefined {
        DEBUG: ASSERT(this.currentHandle === undefined, `Handle already dispatched (${this.currentHandle?.getDebugString()})`);

        const healHandle = this.healHandler.firstAvailableHandle();
        const adrenHandle = this.adrenHandler.firstAvailableHandle();
        const reloadHandle = this.reloadHandler.firstAvailableHandle();
        const reviveHandle = this.reviveHandler.firstAvailableHandle();

        const handle = this.pickHandle(healHandle, reloadHandle, adrenHandle, reviveHandle);
        if (handle === undefined) return;

        let called = false;

        return {
            handle,
            take: () => {
                DEBUG: {
                    ASSERT(!called, "take() already called");
                    called = true;
                }

                this.takeHandle(handle);
            }
        };
    }

    /**
     * If this manager has a dispatched handle, {@link DowntimeActionHandle.cancel cancel} it if
     * it's {@link DowntimeActionHandle.isStarted started}, and call {@link DowntimeActionHandle.giveBack}
     *
     * If this manager doesn't have a dispatched handle, this method does nothing
     */
    reclaimDispatched(reason?: string): void {
        if (this.currentHandle === undefined) return;

        if (this.currentHandle.isStarted()) {
            this.currentHandle.cancel(reason ?? "Returning to pool");
        }

        this.currentHandle.giveBack();
    }

    /**
     * Invalidate the currently-dispatched handle, if it exists. If not, this method does nothing
     *
     * @returns `true` if a dispatched handle was invalidated as a result of this call. After this call,
     *          `this.currentHandle` is guaranteed to be `undefined`
     */
    invalidateDispatched(reason?: string): boolean {
        if (this.currentHandle === undefined) return false;

        this.currentHandle.invalidate(reason);
        this.currentHandle = undefined;
        return true;
    }

    /**
     * Convenience method to invalidate the dispatched handle if it exists and
     * is in the {@link ActionState.Done done} state
     *
     * @returns `false` if the dispatched handle was not in the done state.
     *          `true` if there was no dispatched handle, or if the handle was in
     *          the done state (and thus invalidated). If this method returns `true`,
     *          `this.currentHandle` is guaranteed to be `undefined`
     *
     * @example
     * ```ts
     * if (manager.invalidateIfDone()) {
     *     // either there was no dispatched handle, or it was done (and invalidated by the call)
     *     // in both cases, we are now free to do this
     *     manager.takeNextHandle()?.start();
     * }
     */
    invalidateIfDone(reason?: string): boolean {
        if (this.currentHandle === undefined) return true;

        if (this.currentHandle.isDone()) {
            this.currentHandle.invalidate(reason ?? "Done");
            this.currentHandle = undefined;
            return true;
        }

        return false;
    }

    /**
     * Convenience method to invalidate the dispatched handle if it exists and
     * is terminated (as defined by {@link DowntimeActionHandle.isTerminated})
     *
     * @returns `false` if the dispatched handle was not terminated.
     *          `true` if there was no dispatched handle, or if the handle was
     *          terminated (and thus invalidated). If this method returns `true`,
     *          `this.currentHandle` is guaranteed to be `undefined`
     *
     * @example
     * ```ts
     * if (manager.invalidateIfTerminated()) {
     *     // either there was no dispatched handle, or it was terminated (and invalidated by the call)
     *     // in both cases, we are now free to do this
     *     manager.takeNextHandle()?.start();
     * }
     */
    invalidateIfTerminated(reason?: string): boolean {
        if (this.currentHandle === undefined) return true;

        if (this.currentHandle.isTerminated()) {
            this.currentHandle.invalidate(reason ?? "Terminated");
            this.currentHandle = undefined;
            return true;
        }

        return false;
    }

    destroy(): void {
        // @ts-expect-error destructor
        this.actor = undefined;

        // @ts-expect-error destructor
        this.updateCountdown = undefined;

        this.healHandler.destroy();
        // @ts-expect-error destructor
        this.healHandler = undefined;

        this.adrenHandler.destroy();
        // @ts-expect-error destructor
        this.adrenHandler = undefined;

        this.reloadHandler.destroy();
        // @ts-expect-error destructor
        this.reloadHandler = undefined;

        this.reviveHandler.destroy();
        // @ts-expect-error destructor
        this.reviveHandler = undefined;

        this.currentHandle = undefined;
    }
}
