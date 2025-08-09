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
     * Is it time to retreat?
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
