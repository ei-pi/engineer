import type { Vector } from "@common/utils/vector";
import type { GameObject } from "../objects/gameObject";
import type { Loot } from "../objects/loot";
import type { Player } from "../objects/player";
import type { PlayerBot } from "./bot";
import type { GameplayEntity, KnownEntity } from "./knownEntity";

export const enum QueryResult {
    Yes,
    No,
    Undefined
}

// retreat is a form of defense
export type DefenseResult = {
    // if we are not defending, we should not be retreating
    defend: QueryResult.No
    retreat: QueryResult.No
} | {
    // no opinion on defense -> 'retreat' can't be yes
    defend: QueryResult.Undefined
    retreat: QueryResult.Undefined | QueryResult.No
} | {
    // should defend -> 'retreat' may be 'yes', 'no', or 'no opinion'
    defend: QueryResult.Yes
    retreat: QueryResult
};

/**
 * Convenience functions for creating {@link DefenseResult}s
 */
export const Defenses = Object.freeze({
    /* eslint-disable @stylistic/key-spacing */
    /**
     * - `defend`: {@linkcode QueryResult.No}
     * - `retreat`: {@linkcode QueryResult.No}
     */
    dontDefend:    (): DefenseResult => ({ defend: QueryResult.No, retreat: QueryResult.No }),
    /**
     * - `defend`: {@linkcode QueryResult.Undefined}
     * - `retreat`: {@linkcode QueryResult.Undefined}
     */
    noOpinion:     (): DefenseResult => ({ defend: QueryResult.Undefined, retreat: QueryResult.Undefined }),
    /**
     * - `defend`: {@linkcode QueryResult.Yes}
     * - `retreat`: {@linkcode QueryResult.No}
     */
    hold:          (): DefenseResult => ({ defend: QueryResult.Yes, retreat: QueryResult.No }),
    /**
     * - `defend`: {@linkcode QueryResult.Yes}
     * - `retreat`: {@linkcode QueryResult.Undefined}
     */
    maybeRetreat:  (): DefenseResult => ({ defend: QueryResult.Yes, retreat: QueryResult.Undefined }),
    /**
     * - `defend`: {@linkcode QueryResult.Yes}
     * - `retreat`: {@linkcode QueryResult.Yes}
     */
    retreat:       (): DefenseResult => ({ defend: QueryResult.Yes, retreat: QueryResult.Yes })
    /* eslint-enable @stylistic/key-spacing */
});

export const isContextQuery: unique symbol = Symbol("ContextualQuery");

export interface ContextualQuery {
    // tag
    [isContextQuery]: unknown

    /**
     * If the desired item was available right now, should we pick it up?
     */
    shouldPickUp(me: PlayerBot, item: Loot): QueryResult
    /**
     * Are we in a hurry?
     */
    shouldHurry(me: PlayerBot): QueryResult
    /**
     * Should we be defensive, and if so, should we retreat (as opposed to holding our position)?
     */
    shouldBeDefensive(me: PlayerBot): DefenseResult
    /**
     * Should we retreat? If this is called, then a previous call to {@link shouldBeDefensive}
     * returned `Yes` for defense but `Undefined` for retreat
     *
     * This query allows actions to refine the decision to retreat or not
     */
    shouldRetreat(me: PlayerBot): QueryResult
    /**
     * Should we attack `them`?
     */
    shouldAttack(me: PlayerBot, them: KnownEntity): QueryResult
    /**
     * Return true if we should wait for `blocker` that is across our path somewhere up ahead.
     *
     * `undefined` represents "any entity". In other words, `isHindrance(bot, undefined)` asks
     * "is *anyone* hindering us?"
     */
    isHindrance(me: PlayerBot, blocker: GameObject | undefined): QueryResult
    /**
     * Given a subject, return the world space position we should aim at
     */
    selectTargetPoint(me: PlayerBot, target: GameplayEntity): Vector

    /**
     * Allow bot to approve of positions game movement tries to put it into
     */
    isPositionAllowed(me: PlayerBot, pos: Vector): QueryResult

    /**
     * Return the more dangerous of the two threats to `subject`, or `undefined` if we have no opinion
     */
    selectMoreDangerousThreat(
        me: PlayerBot,
        subject: Player,
        threat1?: KnownEntity,
        threat2?: KnownEntity
    ): KnownEntity | undefined
}
