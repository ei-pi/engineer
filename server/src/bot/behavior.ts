import { deleteAndDestroy } from "@common/utils/misc";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../objects/gameObject";
import type { Loot } from "../objects/loot";
import type { Player } from "../objects/player";
import type { Action } from "./action";
import type { PlayerBot } from "./bot";
import { type ContextualQuery, type DefenseResult, isContextQuery, QueryResult } from "./contextQuery";
import { BotEventPropagator, type EventPropagator } from "./interfaces/botEventPropagator";
import type { KnownEntity } from "./knownEntity";

// const nbDebugBehavior = true;

/**
 * The possible consequences of an Action
 */
export const enum ActionResultType {
    /**
     * Continue executing this action next tick - nothing has changed
     */
    Continue,
    /**
     * Change actions next tick
     */
    ChangeTo,
    /**
     * Put the current action on hold for the new action
     */
    SuspendFor,
    /**
     * This action has finished, resume suspended action
     */
    Done,
    /**
     * For use with event handlers - a way to say "It's important to keep doing what I'm doing"
     */
    Sustain
}

export class ActionResult<Actor> extends BotEventPropagator {
    constructor(
        readonly type: ActionResultType = ActionResultType.Continue,
        readonly action?: Action<Actor>,
        readonly reason?: string
    ) {
        super();
    }

    isDone(): boolean { return this.type === ActionResultType.Done; }
    isContinue(): boolean { return this.type === ActionResultType.Continue; }
    isRequestingChange(): boolean {
        return this.type === ActionResultType.ChangeTo
            || this.type === ActionResultType.SuspendFor
            || this.type === ActionResultType.Done;
    }

    typeName(): string {
        switch (this.type) {
            case ActionResultType.Continue: return "CONTINUE";
            case ActionResultType.ChangeTo: return "CHANGE_TO";
            case ActionResultType.SuspendFor: return "SUSPEND_FOR";
            case ActionResultType.Done: return "DONE";
            case ActionResultType.Sustain: return "SUSTAIN";
        }
    }
}

/**
 * When an event is processed, it returns this DESIRED result,
 * which may or MAY NOT happen, depending on other event results
 * that occur simultaneously.
 * Do not assemble this yourself - use the {@linkcode Action.tryContinue()},
 * {@linkcode Action.tryChangeTo()}, {@linkcode Action.tryDone()},
 * {@linkcode Action.trySustain()}, and {@linkcode Action.trySuspendFor()}
 * methods.
 */
export const enum EventResultPriorityType {
    /**
     * No result
     */
    None,
    /**
     * Use this result, or toss it out, either is ok
     */
    Try,
    /**
     * Try extra-hard to use this result
     */
    Important,
    /**
     * This result must be used - emit an error if it can't be
     */
    Critical
}

export class EventDesiredResult<Actor> extends ActionResult<Actor> {
    constructor(
        type: ActionResultType = ActionResultType.Continue,
        action?: Action<Actor>,
        readonly priority: EventResultPriorityType = EventResultPriorityType.Try,
        reason?: string
    ) {
        super(type, action, reason);
    }
}

/**
 * A Behavior is the root of an Action hierarchy as well as its container/manager.
 * Instantiate a Behavior with the root Action of your behavioral system, and
 * call {@linkcode update()} to drive it.
 */
export class Behavior<Actor> extends BotEventPropagator implements ContextualQuery {
    [isContextQuery] = true;

    action: Action<Actor> | undefined;
    readonly actor: Actor;

    protected readonly deadActions: Array<Action<Actor>> = [];

    override firstContainedResponder(): EventPropagator | undefined { return this.action; }
    override nextContainedResponder(current: EventPropagator): EventPropagator | undefined { return undefined; }

    constructor(
        initialAction: Action<Actor>,
        readonly name: string
    ) {
        super();

        this.action = initialAction;
        this.actor = initialAction.actor;
    }

    reset(action?: Action<Actor>): void {
        if (this.actor !== undefined && this.action !== undefined) {
            this.action.invokeOnEnd(this);
        }

        let bottomAction: Action<Actor> | undefined;
        for (bottomAction = this.action; bottomAction?.buriedUnderMe !== undefined; bottomAction = bottomAction.buriedUnderMe);

        if (bottomAction !== undefined) {
            bottomAction.destroy();
        }

        deleteAndDestroy(this.deadActions);
        this.action = action;
    }

    isEmpty(): boolean { return this.action === undefined; }

    /**
     * Execute this behavior's logic, delegating to its internal action tree
     */
    update(interval = 0): void {
        if (this.action === undefined) return;

        this.action = this.action.applyResult(this, this.action.invokeUpdate(this, interval));
        deleteAndDestroy(this.deadActions);
    }

    /**
     * If this Behavior has not been {@linkcode update}'d in a long time,
     * call {@linkcode resume()} to let the system know its internal state may
     * be out of date.
     */
    resume(): void {
        if (this.action === undefined) return;

        this.action = this.action.applyResult(this, this.action.onResume(undefined));
    }

    /**
     * Use this method to destroy Actions used by this Behavior.
     * @param action The action to remove
     */
    removeAction(action: Action<Actor>): void {
        this.deadActions.push(action);
    }

    // #region ContextQuery
    shouldPickUp(me: PlayerBot, item: Loot): QueryResult {
        let result = QueryResult.Undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === QueryResult.Undefined) {
                    result = action.shouldPickUp(me, item);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    shouldHurry(me: PlayerBot): QueryResult {
        let result = QueryResult.Undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === QueryResult.Undefined) {
                    result = action.shouldHurry(me);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    shouldBeDefensive(me: PlayerBot): DefenseResult {
        let result: DefenseResult = { defend: QueryResult.Undefined, retreat: QueryResult.Undefined };

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result.defend === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result.defend === QueryResult.Undefined) {
                    result = action.shouldBeDefensive(me);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }

            // our action tree has decided that we need to be defensive, but isn't sure
            // on whether we should retreat; go back through the tree and ask
            if (result.defend === QueryResult.Yes && result.retreat === QueryResult.Undefined) {
                result.retreat = this.shouldRetreat(me);
            }
        }

        return result;
    }

    shouldRetreat(me: PlayerBot): QueryResult {
        let result = QueryResult.Undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === QueryResult.Undefined) {
                    result = action.shouldRetreat(me);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    shouldAttack(me: PlayerBot, them: KnownEntity): QueryResult {
        let result = QueryResult.Undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === QueryResult.Undefined) {
                    result = action.shouldAttack(me, them);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    isHindrance(me: PlayerBot, blocker?: GameObject): QueryResult {
        let result = QueryResult.Undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === QueryResult.Undefined) {
                    result = action.isHindrance(me, blocker);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    selectTargetPoint(me: PlayerBot, target: GameObject): Vector {
        const origin = Vec.create(0, 0);
        let result = origin;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && Vec.equals(result, origin)) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && Vec.equals(result, origin)) {
                    result = action.selectTargetPoint(me, target);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    isPositionAllowed(me: PlayerBot, pos: Vector): QueryResult {
        let result = QueryResult.Undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === QueryResult.Undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === QueryResult.Undefined) {
                    result = action.isPositionAllowed(me, pos);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }

    selectMoreDangerousThreat(me: PlayerBot, subject: Player, threat1: KnownEntity, threat2: KnownEntity): KnownEntity | undefined {
        let result = undefined;

        if (this.action !== undefined) {
            let action: Action<Actor> | undefined = this.action;
            for (; action.child !== undefined; action = action.child);

            while (action !== undefined && result === undefined) {
                const containing: Action<Actor> | undefined = action.parent;

                while (action !== undefined && result === undefined) {
                    result = action.selectMoreDangerousThreat(me, subject, threat1, threat2);
                    action = action.buriedUnderMe;
                }

                action = containing;
            }
        }

        return result;
    }
    // #endregion

    override destroy(): void {
        if (this.actor !== undefined && this.action !== undefined) {
            this.action.invokeOnEnd(this);
            // @ts-expect-error destructor
            this.actor = undefined;
        }

        let bottomAction: Action<Actor> | undefined;
        for (bottomAction = this.action; bottomAction?.buriedUnderMe !== undefined; bottomAction = bottomAction.buriedUnderMe);

        if (bottomAction !== undefined) {
            bottomAction.destroy();
        }

        deleteAndDestroy(this.deadActions);

        // @ts-expect-error destructor
        this.actor = undefined;
        this.action = undefined;
    }
}
