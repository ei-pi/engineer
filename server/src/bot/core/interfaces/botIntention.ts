import { Geometry } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../../../objects/gameObject";
import type { Loot } from "../../../objects/loot";
import type { Player } from "../../../objects/player";
import { type AbstractBot } from "../bot";
import { BotComponent } from "../botInterface";
import { isContextQuery, QueryResult, type ContextualQuery } from "../contextQuery";
import type { KnownEntity } from "../knownEntity";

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
    override reset(): void { super.reset(); }

    override update(): void { /* does nothing */ }

    shouldPickUp(me: AbstractBot, item: Loot): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).shouldPickUp(me, item);
                if (res !== QueryResult.Undefined) {
                    return res;
                }
            }
        }

        return QueryResult.Undefined;
    }

    shouldHurry(me: AbstractBot): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).shouldHurry(me);
                if (res !== QueryResult.Undefined) {
                    return res;
                }
            }
        }

        return QueryResult.Undefined;
    }

    shouldRetreat(me: AbstractBot): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).shouldRetreat(me);
                if (res !== QueryResult.Undefined) {
                    return res;
                }
            }
        }

        return QueryResult.Undefined;
    }

    shouldAttack(me: AbstractBot, them: KnownEntity): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).shouldAttack(me, them);
                if (res !== QueryResult.Undefined) {
                    return res;
                }
            }
        }

        return QueryResult.Undefined;
    }

    isHindrance(me: AbstractBot, blocker: GameObject): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).isHindrance(me, blocker);
                if (res !== QueryResult.Undefined) {
                    return res;
                }
            }
        }

        return QueryResult.Undefined;
    }

    selectTargetPoint(me: AbstractBot, target: Player): Vector {
        let sub = this.firstContainedResponder();
        const origin = Vec.create(0, 0);

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).selectTargetPoint(me, target);
                if (!Vec.equals(res, origin)) {
                    return res;
                }
            }
        }

        // no answer, try and guess
        return target.position;
    }

    isPositionAllowed(me: AbstractBot, pos: Vector): QueryResult {
        let sub = this.firstContainedResponder();

        for (; sub !== undefined; sub = this.nextContainedResponder(sub)) {
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).isPositionAllowed(me, pos);
                if (res !== QueryResult.Undefined) {
                    return res;
                }
            }
        }

        return QueryResult.Undefined;
    }

    selectMoreDangerousThreat(
        me: AbstractBot,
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
            if (isContextQuery in sub) {
                const res = (sub as unknown as ContextualQuery).selectMoreDangerousThreat(me, subject, threat1, threat2);
                if (res !== undefined) {
                    return res;
                }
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
