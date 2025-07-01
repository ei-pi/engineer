import { Logger } from "@common/utils/logging";
import type { Vector } from "@common/utils/vector";
import type { GameObject } from "../../objects/gameObject";
import type { Loot } from "../../objects/loot";
import type { Player } from "../../objects/player";
import { ActionResult, ActionResultType, type Behavior, EventDesiredResult, EventResultPriorityType } from "./behavior";
import type { AbstractBot } from "./bot";
import { type ContextualQuery, isContextQuery, QueryResult } from "./contextQuery";
import type { KnownEntity } from "./knownEntity";
import { BotEventResponder } from "./util/eventResponder";

/* eslint-disable @typescript-eslint/prefer-return-this-type */
// why is eslint trigger-happy about this rule

export abstract class Action<Actor> extends BotEventResponder implements ContextualQuery {
    [isContextQuery] = true;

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
                    Logger.error("Error: Attempted CHANGE_TO to an undefined Action");
                    return this;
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

                // suspend the action we just covered up
                topAction = topAction.invokeOnSuspend(me, behavior, newAction);

                if (newAction === undefined) {
                    Logger.error("Error: Attempted SUSPEND_FOR to an undefined Action");
                    return this;
                }

                const startResult = newAction.invokeOnStart(me, behavior, topAction, topAction);

                return newAction?.applyResult(me, behavior, startResult);
            }
            // resume an action we had previously interrupted
            case ActionResultType.Done: {
                const resumedAction = this._buriedUnderMe;

                this.invokeOnEnd(me, behavior, resumedAction);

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

    isHindrance(me: AbstractBot, blocker: GameObject): QueryResult {
        return QueryResult.Undefined;
    }

    selectTargetPoint(me: AbstractBot, target: GameObject): Vector {
        return target.position;
    }

    isPositionAllowed(me: AbstractBot, pos: Vector): QueryResult {
        return QueryResult.Undefined;
    }

    selectMoreDangerousThreat(me: AbstractBot, subject: Player, threat1: KnownEntity, threat2: KnownEntity): KnownEntity | undefined {
        return threat1;
    }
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
