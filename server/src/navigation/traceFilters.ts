import type { TraceFilterFn } from "@common/utils/gameHelpers";
import type { GameObject, ObjectMapping } from "../objects/gameObject";

/*
    Higher-order functions for creating trace filters
*/

/**
 * Trace filter that matches things that can block players
 * @param ignore Optionally specify an entity to specifically ignore
 * @param allowBreakables If `true`, breakable obstacles are _ignored_ by the filter.
 *                        Defaults to false.
 * @returns Trace filter
 */
export const tfBlockPlayers = (
    ignore?: GameObject,
    allowBreakables = false
): TraceFilterFn<ObjectMapping> => (
    e: GameObject
): boolean =>
    e !== ignore
    && (e.isObstacle || e.isBuilding || false)
    && e.hitbox !== undefined
    && e.collidable
    && (
        !e.isObstacle || (
            !e.definition.isStair
            && (
                !allowBreakables || (
                    !e.definition.indestructible
                    && !e.definition.impenetrable
                )
            )
        )
    );

/**
 * Trace filter that matches things that can block bullets
 * @param ignore Optionally specify an entity to specifically ignore
 * @param allowBreakables If `true`, breakable obstacles are _ignored_ by the filter.
 *                        Defaults to false.
 * @returns Trace filter
 */
export const tfBlockBullets = (
    ignore?: GameObject,
    allowBreakables = false
): TraceFilterFn<ObjectMapping> => (
    e: GameObject
): boolean =>
    e !== ignore
    && (e.isObstacle || e.isBuilding || e.isPlayer || e.isProjectile || false)
    && (!(e.isObstacle || e.isBuilding) || !e.definition.noBulletCollision)
    && (!allowBreakables || !e.isObstacle || !e.definition.indestructible)
    && e.damageable
    && !e.dead;
