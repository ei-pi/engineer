import { Logger } from "@common/utils/logging";
import type { Vector } from "@common/utils/vector";
import type { InventoryItem } from "../../inventory/inventory";
import type { NavArea } from "../../navigation/navArea";
import type { MoveToFailureReason, Path } from "../../navigation/path/path";
import type { GameObject } from "../../objects/gameObject";
import type { Loot } from "../../objects/loot";
import type { Player } from "../../objects/player";
import { ActionResult, ActionResultType, type Behavior, EventDesiredResult, EventResultPriorityType } from "./behavior";
import type { AbstractBot } from "./bot";
import { type ContextualQuery, isContextQuery, QueryResult } from "./contextQuery";
import { BotEventPropagator, type EventPropagator, type PlayerDamageEvent, type PlayerDeathEvent } from "./interfaces/botEventPropagator";
import type { GameplayEntity, KnownEntity } from "./knownEntity";
import { ASSERT } from "../../navigation/debug";

const nbDebugBehavior = false;

/* eslint-disable @typescript-eslint/prefer-return-this-type */
// why is eslint trigger-happy about this rule

export abstract class Action<Actor> extends BotEventPropagator implements ContextualQuery {
    [isContextQuery] = true;

    override firstContainedResponder(): EventPropagator | undefined { return this.child; }
    override nextContainedResponder(current: EventPropagator): EventPropagator | undefined { return undefined; }

    abstract getName(): string;

    getFullName(): string {
        const nameStack: string[] = [];

        for (let action: Action<Actor> | undefined = this; action !== undefined; action = action?.parent) {
            nameStack.push(action.getName());
        }

        return nameStack.reverse().join("/");
    }

    /**
     * The {@link Behavior} this action is a part of
     */
    behavior?: Behavior<Actor>;

    /**
     * The {@link Action} that contains us
     */
    parent?: Action<Actor>;
    /**
     * The ACTIVE {@link Action} we contain, top of the stack. Use {@linkcode buriedUnderMe},
     * {@linkcode coveringMe} on the child to traverse to other suspended children
     */
    child?: Action<Actor>;

    /**
     * The {@link Action} just "under" us in the stack that we will resume to when we finish
     */
    protected _buriedUnderMe: Action<Actor> | undefined;
    get buriedUnderMe(): Action<Actor> | undefined { return this._buriedUnderMe; }

    /**
     * The {@link Action} just "above" us in the stack that will resume to us when it finishes
     */
    _coveringMe: Action<Actor> | undefined;
    get coveringMe(): Action<Actor> | undefined { return this._coveringMe; }

    /**
     * Set by event handlers
     */
    protected _eventResult: EventDesiredResult<Actor> = this.tryContinue(EventResultPriorityType.None);

    /**
     * Only valid after {@link onStart()}
     */
    _actor: Actor | undefined;
    get actor(): Actor | undefined { return this._actor; }

    isStarted = false;
    isSuspended = false;

    constructor() {
        super();

        this._actor = undefined;
        this._buriedUnderMe = undefined;
        this._coveringMe = undefined;
    }

    isNamed(name: string): boolean {
        return this.getName() === name;
    }

    isOutOfScope(): boolean {
        for (let under = this.buriedUnderMe; under !== undefined; under = under.buriedUnderMe) {
            if (
                under._eventResult.type === ActionResultType.ChangeTo
                || under._eventResult.type === ActionResultType.Done
            ) return true;
        }

        return false;
    }

    applyResult(me: Actor, behavior: Behavior<Actor>, result: ActionResult<Actor>): Action<Actor> | undefined {
        const newAction = result.action;

        switch (result.type) {
            // change to a new action
            case ActionResultType.ChangeTo: {
                if (newAction === undefined) {
                    Logger.error("Error: Attempted ChangeTo to an undefined Action");
                    return this;
                }

                if (nbDebugBehavior) {
                    Logger.log(
                        `ChangeTo: ${this.getName()} -> ${newAction.getName()}${result.reason !== undefined ? ` (${result.reason})` : ""}`
                    );
                }

                // we're done, start the new action
                this.invokeOnEnd(me, behavior, newAction);

                const startResult = newAction.invokeOnStart(me, behavior, this, this._buriedUnderMe);

                // discard ourselves
                if (this !== newAction) {
                    behavior.removeAction(this);
                }

                // apply result of starting new action
                return newAction.applyResult(me, behavior, startResult);
            }
            // suspend ourselves for the new action, covering it in the stack
            case ActionResultType.SuspendFor: {
                // interrupting Action always goes on the TOP of the stack - find it
                let topAction: Action<Actor> | undefined = this;
                while (topAction._coveringMe !== undefined) {
                    topAction = topAction._coveringMe;
                }

                if (newAction === undefined) {
                    Logger.error("Error: Attempted SuspendFor to an undefined Action");
                    return this;
                }

                if (nbDebugBehavior) {
                    Logger.log(
                        `SuspendFor: ${this.getName()} made ${topAction.getName()} stop for ${newAction.getName()}${result.reason !== undefined ? ` (${result.reason})` : ""}`
                    );
                }

                // suspend the action we just covered up
                topAction = topAction.invokeOnSuspend(me, behavior, newAction);

                const startResult = newAction.invokeOnStart(me, behavior, topAction, topAction);

                return newAction?.applyResult(me, behavior, startResult);
            }
            // resume an action we had previously interrupted
            case ActionResultType.Done: {
                const resumedAction = this._buriedUnderMe;

                this.invokeOnEnd(me, behavior, resumedAction);

                if (nbDebugBehavior) {
                    Logger.log(
                        `Done: ${this.getName()} finished, continuing ${resumedAction?.getName()}${result.reason !== undefined ? ` (${result.reason})` : ""}`
                    );
                }

                if (resumedAction === undefined) {
                    behavior.removeAction(this);
                    return;
                }

                const resumeResult = resumedAction.invokeOnResume(me, behavior, this);
                behavior.removeAction(this);

                return resumedAction.applyResult(me, behavior, resumeResult);
            }
            case ActionResultType.Continue:
            case ActionResultType.Sustain:
            default: {
                // continue as normal
                return this;
            }
        }
    }

    /**
     * Try to start the Action. Result is immediately processed,
     * which can cause an immediate transition, another {@linkcode onStart()}, etc.
     * An Action can count on each {@linkcode onStart()} being followed (eventually) with an {@linkcode onEnd()}.
     */
    onStart(me: Actor, priorAction?: Action<Actor>): ActionResult<Actor> { return this.Continue(); }

    onSuspend(me: Actor, interruptingAction?: Action<Actor>): ActionResult<Actor> { return this.Continue(); }
    onResume(me: Actor, interruptingAction?: Action<Actor>): ActionResult<Actor> { return this.Continue(); }

    /**
     * Invoked when the action is ended for any reason
     */
    onEnd(me: Actor, nextAction?: Action<Actor>): void { /* does nothing by default */ }

    Continue(): ActionResult<Actor> {
        return new ActionResult(ActionResultType.Continue);
    }

    ChangeTo(action?: Action<Actor>, reason?: string): ActionResult<Actor> {
        return new ActionResult(ActionResultType.ChangeTo, action, reason);
    }

    SuspendFor(action?: Action<Actor>, reason?: string): ActionResult<Actor> {
        // clear any pending transitions requested by events, or this SuspendFor will
        // immediately be out of scope
        this._eventResult = this.tryContinue(EventResultPriorityType.None);

        return new ActionResult(ActionResultType.SuspendFor, action, reason);
    }

    Done(reason?: string): ActionResult<Actor> {
        return new ActionResult(ActionResultType.Done, undefined, reason);
    }

    tryContinue(priority: EventResultPriorityType = EventResultPriorityType.Try): EventDesiredResult<Actor> {
        return new EventDesiredResult(ActionResultType.Continue, undefined, priority);
    }

    tryChangeTo(action: Action<Actor>, priority: EventResultPriorityType = EventResultPriorityType.Try, reason?: string): EventDesiredResult<Actor> {
        return new EventDesiredResult(ActionResultType.ChangeTo, action, priority, reason);
    }

    trySuspendFor(action: Action<Actor>, priority: EventResultPriorityType = EventResultPriorityType.Try, reason?: string): EventDesiredResult<Actor> {
        return new EventDesiredResult(ActionResultType.SuspendFor, action, priority, reason);
    }

    tryDone(priority: EventResultPriorityType = EventResultPriorityType.Try, reason?: string): EventDesiredResult<Actor> {
        return new EventDesiredResult(ActionResultType.Done, undefined, priority, reason);
    }

    tryToSustain(priority: EventResultPriorityType = EventResultPriorityType.Try, reason?: string): EventDesiredResult<Actor> {
        return new EventDesiredResult(ActionResultType.Sustain, undefined, priority, reason);
    }

    /**
     * Create and return an {@link Action} to start as sub-action within this {@link Action} when it starts
     */
    initialContainedAction(me: Actor): Action<Actor> | undefined { return; }

    /**
     * Do the work of the Action. It is possible for {@linkcode update} to not be
     * called between a given {@linkcode onStart}/{@linkcode onEnd} pair due to immediate transitions.
     */
    update(me: Actor, interval: number): ActionResult<Actor> { return this.Continue(); }

    // #region ContextualQuery forwards
    shouldPickUp(me: AbstractBot, item: Loot): QueryResult {
        return QueryResult.Undefined;
    }

    shouldHurry(me: AbstractBot): QueryResult {
        return QueryResult.Undefined;
    }

    shouldRetreat(me: AbstractBot): QueryResult {
        return QueryResult.Undefined;
    }

    shouldAttack(me: AbstractBot, them: KnownEntity): QueryResult {
        return QueryResult.Undefined;
    }

    isHindrance(me: AbstractBot, blocker?: GameObject): QueryResult {
        return QueryResult.Undefined;
    }

    selectTargetPoint(me: AbstractBot, target: GameObject): Vector {
        return target.position;
    }

    isPositionAllowed(me: AbstractBot, pos: Vector): QueryResult {
        return QueryResult.Undefined;
    }

    selectMoreDangerousThreat(me: AbstractBot, subject: Player, threat1: KnownEntity, threat2: KnownEntity): KnownEntity | undefined {
        return undefined;
    }
    // #endregion

    // #region Transition events

    // these methods not only invoke the given event, they also (possibly) cause
    // a state transition. cool, that means making a billion proxies!!!! (later)
    // oh my fucking god
    /* eslint-disable @stylistic/no-multi-spaces */

    invokeMoveToSuccess(me: Actor, path: Path):                              EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeMoveToFailure(me: Actor, path: Path, reason: MoveToFailureReason): EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeStuck(me: Actor):                                                  EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeUnStuck(me: Actor):                                                EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeIgnite(me: Actor):                                                 EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeInjured(me: Actor, info: PlayerDamageEvent):                       EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeKilled(me: Actor, info: PlayerDeathEvent):                         EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeOtherKilled(me: Actor, victim: Player, info: PlayerDeathEvent):    EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeSight(me: Actor, subject: GameplayEntity):                         EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeLostSight(me: Actor, subject: GameplayEntity):                     EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeWeaponFired(me: Actor, whoFired: Player, weapon: InventoryItem):   EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeNavAreaChanged(me: Actor, newArea?: NavArea, oldArea?: NavArea):   EventDesiredResult<Actor> { return this.tryContinue(); }
    invokePickUp(me: Actor, item: Loot):                                     EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeDrop(me: Actor, item: Loot):                                       EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeCommandAttack(me: Actor, victim: GameplayEntity):                  EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeCommandApproach(me: Actor, pos: Vector, range?: number):           EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeCommandRetreat(me: Actor, threat: GameplayEntity, range?: number): EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeCommandPause(me: Actor, duration?: number):                        EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeCommandResume(me: Actor):                                          EventDesiredResult<Actor> { return this.tryContinue(); }
    invokeCommandString(me: Actor, command: string):                         EventDesiredResult<Actor> { return this.tryContinue(); }

    /* eslint-enable @stylistic/no-multi-spaces */

    // #endregion

    /*
        The methods below do the bookkeeping of each event, propagate the activity through the hierarchy,
        and invoke the virtual event for each.
    */
    invokeOnStart(me: Actor, behavior: Behavior<Actor>, priorAction?: Action<Actor>, buriedUnderMeAction?: Action<Actor>): ActionResult<Actor> {
        this.isStarted = true;
        this._actor = me;
        this.behavior = behavior;

        // maintain parent/child relationship during transitions
        if (priorAction !== undefined) {
            this.parent = priorAction.parent;
        }

        if (this.parent !== undefined) {
            // child pointer of an Action always points to the ACTIVE child
            // parent pointers are set when child Actions are instantiated
            this.parent.child = this;
        }

        // update stack pointers
        this._buriedUnderMe = buriedUnderMeAction;
        if (buriedUnderMeAction !== undefined) {
            buriedUnderMeAction._coveringMe = this;
        }

        // we are always on top of the stack. if our priorAction was buried, it cleared
        // everything covering it when it ended (which happens before we start)
        this._coveringMe = undefined;

        this.child = this.initialContainedAction(me);
        if (this.child) {
            this.child.parent = this;
            this.child = this.child.applyResult(me, behavior, this.ChangeTo(this.child, "Starting child action"));
        }

        return this.onStart(me, priorAction);
    }

    invokeUpdate(me: Actor, behavior: Behavior<Actor>, interval: number): ActionResult<Actor> {
        // prevent any pending events from triggering an out-of-scope action
        if (this.isOutOfScope()) {
            return this.Done("Out of scope");
        }

        if (!this.isStarted) {
            return this.ChangeTo(this, "Starting action");
        }

        const eventResult = this.processPendingEvents();

        if (!eventResult.isContinue()) {
            return eventResult;
        }

        // update children first since they have the most specific behavior
        if (this.child !== undefined) {
            this.child = this.child.applyResult(me, behavior, this.child.invokeUpdate(me, behavior, interval));
        }

        return this.update(me, interval);
    }

    invokeOnEnd(me: Actor, behavior: Behavior<Actor>, nextAction?: Action<Actor>): void {
        if (!this.isStarted) {
            return;
        }

        this.isStarted = false;

        // tell children to exit, but don't disturb the list
        let child = this.child;
        let next: Action<Actor> | undefined;

        for (; child !== undefined; child = next) {
            next = child._buriedUnderMe;
            child.invokeOnEnd(me, behavior, nextAction);
        }

        this.onEnd(me, nextAction);

        this._coveringMe?.invokeOnEnd(me, behavior, nextAction);
    }

    invokeOnSuspend(me: Actor, behavior: Behavior<Actor>, interruptingAction?: Action<Actor>): Action<Actor> | undefined {
        if (this.child !== undefined) {
            this.child = this.child.invokeOnSuspend(me, behavior, interruptingAction);
        }

        this.isSuspended = true;
        const result = this.onSuspend(me, interruptingAction);

        if (result.isDone()) {
            // replace ourselves instead of suspending
            this.invokeOnEnd(me, behavior);

            const buried = this.buriedUnderMe;
            behavior.removeAction(this);
            return buried;
        }

        return this;
    }

    invokeOnResume(me: Actor, behavior: Behavior<Actor>, interruptingAction?: Action<Actor>): ActionResult<Actor> {
        if (!this.isSuspended // not suspended to start with
            || this._eventResult.isRequestingChange() // not actually being resumed, change pending from prior event
        ) {
            return this.Continue();
        }

        this.isSuspended = false;
        this._coveringMe = undefined;

        if (this.parent !== undefined) {
            // back on top
            this.parent.child = this;
        }

        if (this.child !== undefined) {
            this.child = this.child.applyResult(me, behavior, this.child.invokeOnResume(me, behavior, interruptingAction));
        }

        return this.onResume(me, interruptingAction);
    }

    processPendingEvents(): ActionResult<Actor> {
        if (this._eventResult.isRequestingChange()) {
            const result = new ActionResult(
                this._eventResult.type,
                this._eventResult.action,
                this._eventResult.reason
            );
            this._eventResult = this.tryContinue(EventResultPriorityType.None);
            return result;
        }

        let under = this.buriedUnderMe;
        while (under !== undefined) {
            if (under._eventResult.type === ActionResultType.SuspendFor) {
                const result = new ActionResult(
                    ActionResultType.SuspendFor,
                    under._eventResult.action,
                    under._eventResult.reason
                );
                under._eventResult = under.tryContinue(EventResultPriorityType.None);
                return result;
            }

            under = under.buriedUnderMe;
        }

        return this.Continue();
    }

    protected storePendingEventResult(result: EventDesiredResult<Actor>, eventName: string): void {
        if (result.isContinue()) return;

        if (result.priority >= this._eventResult.priority) {
            this._eventResult.action?.destroy();
            this._eventResult = result;
        } else {
            result.action?.destroy();
        }
    }

    destroy(): void {
        if (this.parent?.child === this) {
            this.parent.child = this._buriedUnderMe;
        }

        let child: Action<Actor> | undefined;
        let next: Action<Actor> | undefined;

        for (child = this.child; child !== undefined; child = next) {
            next = child._buriedUnderMe;
            child.destroy();
        }

        if (this._buriedUnderMe !== undefined) {
            // we're going away, so my buried sibling is now on top
            this._buriedUnderMe._coveringMe = undefined;
        }

        // recursion will delete any actions stacked above us
        this._coveringMe?.destroy();

        // delete pending action result
        this._eventResult.action?.destroy();
    }
}

// get names of event functions
type EventNames = {
    [K in keyof EventPropagator]: K extends `on${string}`
        // variance says hello
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? EventPropagator[K] extends (...args: any[]) => any
            ? K
            : never
        : never
}[keyof EventPropagator];

type TransitionNames = {
    [K in keyof Required<Action<unknown>>]: K extends `invoke${string}`
        // variance says hello
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? Action<unknown>[K] extends (me: any, ...args: any[]) => any
            ? K
            : never
        : never
}[keyof Action<unknown>];

const makeEventDelegator = <K extends EventNames>(eventName: K) => {
    // holy fuck :3
    const transitionName = eventName.replace("on", "invoke") as TransitionNames;

    ASSERT(transitionName in Action.prototype && typeof Action.prototype[transitionName] === "function");

    return function<Actor>(this: Action<Actor>, ...args: Parameters<Action<Actor>[K]>): void {
        if (!this.isStarted) return;
        ASSERT(this._actor !== undefined);

        let action: Action<Actor> | undefined = this;
        let result: EventDesiredResult<Actor>;

        do {
            result = (
                action[transitionName] as (me: Actor, ...args: Parameters<Action<Actor>[K]>) => EventDesiredResult<Actor>
            )(this._actor, ...args);
            if (!result.isContinue()) break;

            action = action._buriedUnderMe;
        } while (action !== undefined);

        if (action !== undefined) {
            action.storePendingEventResult(result, eventName);
        }

        // @ts-expect-error abcdefg
        this[eventName](...args);
    };
};

// it's time to game
Action.prototype.onMoveToSuccess = makeEventDelegator("onMoveToSuccess");
Action.prototype.onMoveToFailure = makeEventDelegator("onMoveToFailure");
Action.prototype.onStuck = makeEventDelegator("onStuck");
Action.prototype.onUnStuck = makeEventDelegator("onUnStuck");
Action.prototype.onIgnite = makeEventDelegator("onIgnite");
Action.prototype.onInjured = makeEventDelegator("onInjured");
Action.prototype.onKilled = makeEventDelegator("onKilled");
Action.prototype.onOtherKilled = makeEventDelegator("onOtherKilled");
Action.prototype.onSight = makeEventDelegator("onSight");
Action.prototype.onLostSight = makeEventDelegator("onLostSight");
Action.prototype.onWeaponFired = makeEventDelegator("onWeaponFired");
Action.prototype.onNavAreaChanged = makeEventDelegator("onNavAreaChanged");
Action.prototype.onPickUp = makeEventDelegator("onPickUp");
Action.prototype.onDrop = makeEventDelegator("onDrop");
Action.prototype.onCommandAttack = makeEventDelegator("onCommandAttack");
Action.prototype.onCommandApproach = makeEventDelegator("onCommandApproach");
Action.prototype.onCommandRetreat = makeEventDelegator("onCommandRetreat");
Action.prototype.onCommandPause = makeEventDelegator("onCommandPause");
Action.prototype.onCommandResume = makeEventDelegator("onCommandResume");
Action.prototype.onCommandString = makeEventDelegator("onCommandString");
