import type { TraceFilterFn } from "@common/utils/gameHelpers";
import type { GameObject, ObjectMapping } from "../objects/gameObject";

/**
 * @param ignore Entity to explicitly ignore
 * @param canBreak Are we allowed to break breakable stuff? Defaults to `false`
 */
export const traverseFilter = (
    ignore: GameObject,
    canBreak = false
): TraceFilterFn<ObjectMapping> => (e: GameObject): boolean =>
    e !== ignore
    && (e.isObstacle || e.isBuilding || false)
    && (
        !e.isObstacle || (
            !e.definition.isStair
            && !e.definition.isDoor
            && (!e.definition.isWindow || !e.definition.noCollisionAfterDestroyed)
        )
    )
    && (
        !canBreak || (
            (e.isObstacle || false)
            && !e.definition.indestructible
            && !e.definition.impenetrable
            // if you want to account for a bot's melee weapon, use a different filter
        )
    )
    && e.collidable
    && e.hitbox !== undefined;

export const navBlockFilter: TraceFilterFn<ObjectMapping> = (
    e: GameObject
): boolean => (e.isObstacle || e.isBuilding || false)
    && (
        !e.isObstacle || (
            !e.definition.isStair
            && !e.definition.isDoor
            && (!e.definition.isWindow || !e.definition.noCollisionAfterDestroyed)
        )
    )
    && e.collidable
    && e.hitbox !== undefined;
