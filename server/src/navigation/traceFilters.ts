import type { TraceFilterFn } from "@common/utils/gameHelpers";
import type { GameObject, ObjectMapping } from "../objects/gameObject";
import { isArray } from "@common/utils/misc";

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
    ignore?: GameObject | readonly GameObject[],
    allowBreakables = false
): TraceFilterFn<ObjectMapping> => {
    let isNot: (e: GameObject) => boolean;
    switch (true) {
        case ignore === undefined: isNot = () => true; break;
        case isArray(ignore): isNot = e => !ignore.includes(e); break;
        default: isNot = e => e !== ignore;
    }

    return e =>
        isNot(e)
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
};

/**
 * Trace filter that matches things that can block bullets
 * @param ignore Optionally specify an entity to specifically ignore
 * @param allowBreakables If `true`, breakable obstacles are _ignored_ by the filter.
 *                        Defaults to false.
 * @returns Trace filter
 */
export const tfBlockBullets = (
    ignore?: GameObject | readonly GameObject[],
    allowBreakables = false
): TraceFilterFn<ObjectMapping> => {
    let isNot: (e: GameObject) => boolean;
    switch (true) {
        case ignore === undefined: isNot = () => true; break;
        case isArray(ignore): isNot = e => !ignore.includes(e); break;
        default: isNot = e => e !== ignore;
    }
    return e =>
        isNot(e)
        && (e.isObstacle || e.isBuilding || e.isPlayer || e.isProjectile || false)
        && (!(e.isObstacle || e.isBuilding) || !e.definition.noBulletCollision)
        && (!allowBreakables || !e.isObstacle || !e.definition.indestructible)
        && e.damageable
        && !e.dead;
};
