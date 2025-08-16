import type { TraceFilterFn } from "./gameHelpers";
import type { CommonObjectMapping } from "./gameObject";
import { isArray } from "./misc";
import type { GameObject } from "./objectPool";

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
export const tfBlockPlayers = <Mapping extends CommonObjectMapping>(
    ignore?: GameObject | readonly GameObject[],
    allowBreakables = false
): TraceFilterFn<Mapping> => {
    let isNot: (e: GameObject) => boolean;
    switch (true) {
        case ignore === undefined: isNot = () => true; break;
        case isArray(ignore): isNot = e => !ignore.includes(e); break;
        default: isNot = e => e !== ignore;
    }

    return e =>
        isNot(e)
        && (e.isObstacle || e.isBuilding || e.isTFBuilding || false)
        && e.hitbox !== undefined
        && !e.definition.noCollisions
        && (
            !e.isObstacle || (
                !e.definition.isStair
                && (
                    !allowBreakables
                    || e.definition.indestructible
                    || e.definition.impenetrable
                    || false
                )
                && (
                    !e.dead
                    || (
                        e.definition.isWindow
                        && !e.definition.noCollisionAfterDestroyed
                    )
                    || false
                )
            )
        );
};

/**
 * Trace filter that matches things that can block bullets
 * @param ignore Optionally specify an entity to specifically ignore
 * @param allowBreakables If `true`, breakable obstacles are _ignored_ by the filter.
 *                        Defaults to false.
 * @param ignorePlayers   If `true`, players are ignored by the filter. Defaults to `false`
 * @returns Trace filter
 */
export const tfBlockBullets = <Mapping extends CommonObjectMapping>(
    ignore?: GameObject | readonly GameObject[],
    allowBreakables = false,
    ignorePlayers = false
): TraceFilterFn<Mapping> => {
    let isNot: (e: GameObject) => boolean;
    switch (true) {
        case ignore === undefined: isNot = () => true; break;
        case isArray(ignore): isNot = e => !ignore.includes(e); break;
        default: isNot = e => e !== ignore;
    }
    return e =>
        isNot(e)
        && (e.isObstacle || e.isBuilding || e.isTFBuilding || (!ignorePlayers && e.isPlayer) || e.isProjectile || false)
        && (!(e.isObstacle || e.isBuilding) || !(e.definition.noCollisions || e.definition.noBulletCollision))
        && (!allowBreakables || !e.isObstacle || e.definition.indestructible || false)
        && (e.damageable || false)
        && !e.dead;
};
