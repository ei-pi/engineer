import { Geometry } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../../objects/gameObject";
import type { Loot } from "../../objects/loot";
import type { Player } from "../../objects/player";
import type { Action } from "../action";
import { Behavior } from "../behavior";
import { type PlayerBot } from "../bot";
import { BotComponent } from "../botInterface";
import { Defenses, isContextQuery, QueryResult, type ContextualQuery, type DefenseResult } from "../contextQuery";
import type { GameplayEntity, KnownEntity } from "../knownEntity";
import { dynamicCast } from "../util/misc";
import type { EventPropagator } from "./botEventPropagator";

/**
 * The interface for intentional thinking
 *
 * This is meant as a container for one or more behaviors.
 *
 * When a given query (`shouldPickUp`, `shouldHurry`, etc), each behavior is asked for their
 * opinion until one of them returns a definite answer. Within those behaviors, yet another
 * poll is started, this time amongst that Behavior's children (deepest-first). That way, more
 * specific Behaviors can provide responses if they wish, or they can delegate to more the
 * general ones above them.
 */
export class BotIntention extends BotComponent implements ContextualQuery {
    [isContextQuery] = true;

    override reset(): void { super.reset(); }

    override update(): void { /* does nothing */ }

    shouldPickUp(me: PlayerBot, item: Loot): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.shouldPickUp(me, item);
            if (res !== undefined && res !== QueryResult.Undefined) {
                return res;
            }
        }

        return QueryResult.Undefined;
    }

    shouldHurry(me: PlayerBot): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.shouldHurry(me);
            if (res !== undefined && res !== QueryResult.Undefined) {
                return res;
            }
        }

        return QueryResult.Undefined;
    }

    shouldBeDefensive(me: PlayerBot): DefenseResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.shouldBeDefensive(me);
            if (res !== undefined && res.defend !== QueryResult.Undefined) {
                if (res.defend === QueryResult.Yes && res.retreat === QueryResult.Undefined) {
                    res.retreat = this.shouldRetreat(me);
                }

                return res;
            }
        }

        return Defenses.noOpinion();
    }

    shouldRetreat(me: PlayerBot): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.shouldRetreat(me);
            if (res !== undefined && res !== QueryResult.Undefined) {
                return res;
            }
        }

        return QueryResult.Undefined;
    }

    shouldAttack(me: PlayerBot, them: KnownEntity): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.shouldAttack(me, them);
            if (res !== undefined && res !== QueryResult.Undefined) {
                return res;
            }
        }

        return QueryResult.Undefined;
    }

    isHindrance(me: PlayerBot, blocker?: GameObject): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.isHindrance(me, blocker);
            if (res !== undefined && res !== QueryResult.Undefined) {
                return res;
            }
        }

        return QueryResult.Undefined;
    }

    selectTargetPoint(me: PlayerBot, target: GameplayEntity): Vector {
        let sub = this.firstContainedResponder();
        const origin = Vec.create(0, 0);

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.selectTargetPoint(me, target);
            if (res !== undefined && !Vec.equals(res, origin)) {
                return res;
            }
        }

        // no answer, try and guess
        return target.position;
    }

    isPositionAllowed(me: PlayerBot, pos: Vector): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.isPositionAllowed(me, pos);
            if (res !== undefined && res !== QueryResult.Undefined) {
                return res;
            }
        }

        return QueryResult.Undefined;
    }

    selectMoreDangerousThreat(
        me: PlayerBot,
        subject: Player,
        threat1?: KnownEntity,
        threat2?: KnownEntity
    ): KnownEntity | undefined {
        if (threat1?.isObsolete() !== false) {
            // threat1 either doesn't exist, or is obsolete
            // if threat2 is also obsolete/non-existant, well
            // we just return nothing

            if (threat2?.isObsolete() === false) {
                return threat2;
            }

            return;
        } else if (threat2?.isObsolete() !== false) {
            // threat2 doesn't exist/is obsolete
            // return threat1 (which exists and isn't obsolete)
            return threat1;
        }

        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            const res = dynamicCast(isContextQuery)<ContextualQuery>(sub)?.selectMoreDangerousThreat(me, subject, threat1, threat2);
            if (res !== undefined) {
                return res;
            }
        }

        // no specific decision; just pick the closest one
        const range1 = Geometry.distanceSquared(subject.position, threat1.lastKnownPosition);
        const range2 = Geometry.distanceSquared(subject.position, threat2.lastKnownPosition);

        if (range1 < range2) {
            return threat1;
        }
        return threat2;
    }

    override destroy(): void { super.destroy(); }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function createIntentionInterface<Actor extends PlayerBot>(initialAction: new (actor: Actor) => Action<Actor>) {
    return class __derived extends BotIntention {
        protected _behavior: Behavior<Actor>;

        constructor(bot: Actor) {
            super(bot);

            this._behavior = new Behavior(new initialAction(bot), "Default behavior");
        }

        override firstContainedResponder(): EventPropagator | undefined { return this._behavior; }
        override nextContainedResponder(current: EventPropagator): EventPropagator | undefined { return undefined; }

        override reset(): void {
            const actor = this._behavior.actor;
            this._behavior.destroy();
            this._behavior = new Behavior(new initialAction(actor), "Default behavior");
        }

        override update(): void {
            this._behavior.update(this.getUpdateInterval());
        }

        override destroy(): void {
            this._behavior.destroy();
        }
    };
}
