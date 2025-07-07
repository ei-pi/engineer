import type { GameObject } from "../objects/gameObject";

export const makeNavBlockFilter = (
    ignore: GameObject
) => (e: GameObject) =>
    e !== ignore
    && (e.isObstacle || e.isBuilding || false)
    && (
        !e.isObstacle || (
            !e.definition.isStair
            && !e.definition.isDoor
            && (!e.definition.isWindow || !e.definition.noCollisionAfterDestroyed)
        )
    )
    && e.collidable
    && e.hitbox !== undefined;

export const navBlockFilter = (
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
