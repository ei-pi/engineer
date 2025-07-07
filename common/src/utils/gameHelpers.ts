import { Layer, Layers, type ObjectCategory } from "../constants";
import type { MeleeDefinition } from "../definitions/items/melees";
import type { ObstacleDefinition } from "../definitions/obstacles";
import type { Orientation } from "../typings";
import type { CommonGameObject, CommonObjectMapping } from "./gameObject";
import type { Grid } from "./grid";
import { CircleHitbox, RectangleHitbox, type Hitbox } from "./hitbox";
import { adjacentOrEquivLayer, equivalentLayers } from "./layer";
import { Geometry, Numeric } from "./math";
import { areFriendlyPlayers } from "./tfTeam";
import { Vec, type Vector } from "./vector";

export function calculateDoorHitboxes<
    U extends (ObstacleDefinition & { readonly isDoor: true })["operationStyle"]
>(
    definition: ObstacleDefinition & { readonly isDoor: true, readonly operationStyle?: U },
    position: Vector,
    rotation: Orientation
): U extends "slide"
        ? { readonly openHitbox: RectangleHitbox }
        : { readonly openHitbox: RectangleHitbox, readonly openAltHitbox: RectangleHitbox } {
    if (!(definition.hitbox instanceof RectangleHitbox) || !definition.isDoor) {
        throw new Error("Unable to calculate hitboxes for door: Not a door or hitbox is non-rectangular");
    }

    type Swivel = typeof definition & { readonly operationStyle: "swivel" };
    type Slide = typeof definition & { readonly operationStyle: "slide" };
    type Return = U extends "slide"
        ? { readonly openHitbox: RectangleHitbox }
        : { readonly openHitbox: RectangleHitbox, readonly openAltHitbox: RectangleHitbox };

    switch (definition.operationStyle) {
        case "slide": {
            const openHitbox = Geometry.transformRectangle(
                Vec.addAdjust(
                    position,
                    Vec.create(
                        (definition.hitbox.min.x - definition.hitbox.max.x) * ((definition as Slide).slideFactor ?? 1),
                        0
                    ),
                    rotation
                ),
                definition.hitbox.min,
                definition.hitbox.max,
                1,
                rotation
            );

            return {
                openHitbox: new RectangleHitbox(openHitbox.min, openHitbox.max)
            } as Return;
        }
        case "swivel":
        default: {
            const openRectangle = Geometry.transformRectangle(
                Vec.addAdjust(position, Vec.add((definition as Swivel).hingeOffset, Vec.create(-(definition as Swivel).hingeOffset.y, (definition as Swivel).hingeOffset.x)), rotation),
                definition.hitbox.min,
                definition.hitbox.max,
                1,
                Numeric.absMod(rotation + 1, 4) as Orientation
            );
            const openAltRectangle = Geometry.transformRectangle(
                Vec.addAdjust(position, Vec.add((definition as Swivel).hingeOffset, Vec.create((definition as Swivel).hingeOffset.y, -(definition as Swivel).hingeOffset.x)), rotation),
                definition.hitbox.min,
                definition.hitbox.max,
                1,
                Numeric.absMod(rotation - 1, 4) as Orientation
            );

            return {
                openHitbox: new RectangleHitbox(openRectangle.min, openRectangle.max),
                openAltHitbox: new RectangleHitbox(openAltRectangle.min, openAltRectangle.max)
            } as Return;
        }
    }
}

/**
* Resolves the interaction between a given game object or bullet and this stair by determining what layer the object should move to
* Two things are assumed and are prerequisite:
* - This `Obstacle` instance is indeed one corresponding to a stair (such that `this.definition.isStair`)
* - The given game object or bullet's hitbox overlaps this obstacle's (such that `gameObject.hitbox.collidesWith(this.hitbox)`)
*
* @returns the layer on which the game object should be placed after the interaction has been resolved
*/
export function resolveStairInteraction(
    definition: ObstacleDefinition,
    obstacleOrientation: Orientation,
    obstacleHitbox: RectangleHitbox,
    obstacleLayer: number,
    targetPosition: Vector
): number {
    if (!definition.isStair) {
        console.error("Tried to handle a stair interaction as a non-stair obstacle");
        return obstacleLayer;
    }

    const { activeEdges: { high: highDef, low: lowDef } } = definition;
    const [high, low] = [
        Numeric.absMod(highDef - obstacleOrientation, 4),
        Numeric.absMod(lowDef - obstacleOrientation, 4)
    ];

    /*
       reminder for the numbering system used:
            0
         ┌─────┐
       3 │     │ 1
         └─────┘
            2

       checking to see if high and low are opposites is thus
       as simple as checking to see if the absolute difference
       between them is 2 (and checking for adjacency requires
       a check for an absolute difference of 1)

       having them be opposite is really cool cuz it's the most
       intuitive case.

       if they're opposite, then we can basically project the
       object's position onto an axis that runs between the two
       sides, and do a bounds check. for example, let's say that
       low = 3 and high = 1; we therefore have a staircase going
       from, let's say, layer 0 on the left up to layer 2 on the
       right.

       to know what layer to place an object on, we just consider
       where it is in relation to sides 3 and 1; if it's left of
       3, we put it on layer 0; right of 1 and it's on layer 2;
       in between is on layer 1.

       layer 0│  1  │layer 2
       ←──────│←───→│──────→
              ┌─────┐
              │     │
              └─────┘
   */

    const { min, max } = obstacleHitbox;

    let newLayer = obstacleLayer;

    if (Math.abs(high - low) === 2) {
        // the odd-numbered sides lie on the horizontal
        const prop = high % 2 !== 0 ? "x" : "y";
        // where the "low" side is
        const minIsLow = low === 0 || low === 3;
        const objComponent = targetPosition[prop];

        if (objComponent <= min[prop]) {
            newLayer += minIsLow ? -1 : 1;
        } else if (objComponent >= max[prop]) {
            newLayer += minIsLow ? 1 : -1;
        }

        return newLayer;
    }

    /*
        Otherwise, they're adjacent, which is slightly harder to
        reason about. We'll divide the world into a few sections,
        and assign a layer consequently, as visualized below.
        For the diagram, assume that low = 0 and that high = 1.

                     ╱
                    ╱
        layer 0    ╱
            ┌─────┐
            │     │
            │  1  │
            │     │
            └─────┘   layer 2
           ╱
          ╱
         ╱

        in theory, only two sides of the stair would be accessible,
        and the other two would be clipped off with walls, but it's
        not too much expensive to extend our diagram and computations,
        so we do it.
    */

    const objIsLeft = targetPosition.x <= min.x;
    const objIsRight = targetPosition.x >= max.x;
    const objIsAbove = targetPosition.y <= min.y;
    const objIsBelow = targetPosition.y >= max.y;

    const intersectX = !objIsLeft && !objIsRight;
    const intersectY = !objIsAbove && !objIsBelow;

    if (intersectX && intersectY) {
        // if it's inside the stair, then the high/low isn't relevant: we match the stair's layer
        return obstacleLayer;
    }

    // otherwise we gotta figure out a) which way the line cuts b) what region the game object is in

    /*
        bl/tr
        high === 0 && low === 1
        high === 1 && low === 0
        high === 2 && low === 3
        high === 3 && low === 2

        br/tl
        high === 0 && low === 3
        high === 1 && low === 2
        high === 2 && low === 1
        high === 3 && low === 0

        as can be seen here, all the pairs that yield a bottom-right/top-left
        diagonal have the sum of high and low equal to 3.
    */
    const isBottomRightToTopLeft = high + low === 3;
    const ratio = (max.y - min.y) / (max.x - min.x);

    if (isBottomRightToTopLeft) {
        const topRightIsHigh = high < 2;
        if (
            objIsRight // trivial rhs check
            || (objIsAbove && !objIsLeft) // above the box (and neither to its left nor its right)
            || ratio * (targetPosition.x - max.x) > (targetPosition.y - max.y) // on the right of the diagonal
        ) {
            newLayer += topRightIsHigh ? 1 : -1;
        } else {
            newLayer += topRightIsHigh ? -1 : 1;
        }
    } else {
        const topLeftIsHigh = high === 0 || high === 3;
        if (
            objIsLeft // trivial lhs check
            || (objIsAbove && !objIsRight) // above the box (and neither to its left nor its right)
            || ratio * (targetPosition.x - max.x) > (targetPosition.y - min.y) // on the left of the diagonal
        ) {
            newLayer += topLeftIsHigh ? 1 : -1;
        } else {
            newLayer += topLeftIsHigh ? -1 : 1;
        }
    }

    return newLayer;
}

export interface RaycastResponse<T extends CommonGameObject> {
    object: T
    normal: Vector
    position: Vector
    distance: number
}

type Solid = CommonObjectMapping[ObjectCategory.Obstacle | ObjectCategory.Building | ObjectCategory.TFBuilding];
export function raycastSolids<T extends CommonGameObject>(
    objects: Iterable<T>,
    start: Vector,
    end: Vector,
    filterFn: (object: T & Solid) => boolean
): RaycastResponse<T & Solid> | null {
    let res: RaycastResponse<Solid> | null = null;

    for (const object of objects) {
        if (!(object.isObstacle || object.isBuilding || object.isTFBuilding)) continue;
        if (!object.hitbox) continue;
        if (object.dead) continue;
        if (!filterFn(object as T & Solid)) continue;

        const rayRes = object.hitbox.intersectsLine(start, end);
        if (!rayRes) continue;

        const dist = Geometry.distanceSquared(start, rayRes.point);
        if (res === null || res.distance > dist) {
            res = {
                object: object,
                position: rayRes.point,
                normal: rayRes.normal,
                distance: dist
            };
        }
    }

    if (res) {
        res.distance = Math.sqrt(res.distance);
    }
    return res;
}

export type WithHitbox<Mapping extends CommonObjectMapping> = Mapping[ObjectCategory] & { hitbox: Hitbox };

/**
 * Performs a raycast
 * @param game            The {@link Game} instance in which the segment exists
 * @param start           The start of the segment
 * @param end             The end of the segment
 * @param filter          A function that returns `true` if a given entity should be considered and `false` if it should be ignored.
 *                        As a convenience, you are also allowed to pass a `GameObject` or `ObjectCategory`. If you give it a `GameObject`,
 *                        the trace will *ignore* that object; however, if you give it an `ObjectCategory`, *only* objects of that category
 *                        will match. Objects passed to this function will have a hitbox, and will have already passed the layer check
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function traceLine<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    end: Vector,
    filter?: Mapping[ObjectCategory] | ObjectCategory | ((ent: WithHitbox<Mapping>) => boolean),
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): RaycastResponse<Mapping[ObjectCategory]> | null {
    switch (typeof filter) {
        case "function": { break; }
        case "undefined": { filter = () => true; break; }
        case "number": {
            const onlyCat = filter;
            filter = o => o.type === onlyCat;
            break;
        }
        case "object": {
            const excludeEnt = filter;
            filter = o => o !== (excludeEnt as unknown as WithHitbox<Mapping>);
            break;
        }
    }

    const objects = grid.intersectsLine(start, end);

    let res: RaycastResponse<Mapping[ObjectCategory]> | null = null;

    for (const object of objects) {
        if (object.hitbox === undefined) continue;
        if (!equivalentLayers(layer, object.layer, collisionPolicy)) continue;
        if (!filter(object as unknown as WithHitbox<Mapping>)) continue;

        const rayRes = object.hitbox.intersectsLine(start, end);
        if (!rayRes) continue;

        const dist = Geometry.distanceSquared(start, rayRes.point);
        if (res === null || res.distance > dist) {
            res = {
                object: object,
                position: rayRes.point,
                normal: rayRes.normal,
                distance: dist
            };
        }
    }

    if (res !== null) {
        res.distance = Math.sqrt(res.distance);
    }
    return res;
}

/**
 * Variant of {@link traceLine} that you should use if you only care
 * about _if_ a line hits something and not _where_ it does. In other
 * words, if you find yourself writing `traceLine(…) === null`, use this
 * function instead
 * @param game            The {@link Game} instance in which the segment exists
 * @param start           The start of the segment
 * @param end             The end of the segment
 * @param filter          A function that returns `true` if a given entity should be considered and `false` if it should be ignored.
 *                        As a convenience, you are also allowed to pass a `GameObject` or `ObjectCategory`. If you give it a `GameObject`,
 *                        the trace will *ignore* that object; however, if you give it an `ObjectCategory`, *only* objects of that category
 *                        will match. Objects passed to this function will have a hitbox, and will have already passed the layer check
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function doesHitLine<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    end: Vector,
    filter?: Mapping[ObjectCategory] | ObjectCategory | ((ent: WithHitbox<Mapping>) => boolean),
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): boolean {
    switch (typeof filter) {
        case "function": { break; }
        case "undefined": { filter = () => true; break; }
        case "number": {
            const onlyCat = filter;
            filter = o => o.type === onlyCat;
            break;
        }
        case "object": {
            const excludeEnt = filter;
            filter = o => o !== (excludeEnt as unknown as WithHitbox<Mapping>);
            break;
        }
    }

    const objects = grid.intersectsLine(start, end);

    for (const object of objects) {
        if (object.hitbox === undefined) continue;
        if (!equivalentLayers(layer, object.layer, collisionPolicy)) continue;
        if (!filter(object as unknown as WithHitbox<Mapping>)) continue;

        const rayRes = object.hitbox.intersectsLine(start, end);
        if (!rayRes) continue;

        return true;
    }
    return false;
}

export function getMeleeHitbox(player: CommonObjectMapping[ObjectCategory.Player], definition: MeleeDefinition): CircleHitbox {
    const position = Vec.add(
        player.position,
        Vec.scale(Vec.rotate(definition.offset, player.rotation), player.sizeMod)
    );
    return new CircleHitbox(definition.radius * player.sizeMod, position);
}

type MeleeObject<Mapping extends CommonObjectMapping> = (
    Mapping[ObjectCategory.Player] |
    Mapping[ObjectCategory.Obstacle] |
    Mapping[ObjectCategory.Building] |
    Mapping[ObjectCategory.Projectile] |
    Mapping[ObjectCategory.TFBuilding]
) & { hitbox: Hitbox };

interface MeleeTarget<
    T extends MeleeObject<CommonObjectMapping>
> {
    object: T
    position: Vector
    direction: Vector
    distance: number
}

export function getMeleeTargets<
    Mapping extends CommonObjectMapping
>(
    hitbox: CircleHitbox,
    definition: MeleeDefinition,
    player: CommonObjectMapping[ObjectCategory.Player],
    teamMode: boolean,
    objects: Iterable<CommonGameObject>,
    debugRenderer?: { addLine: (a: Vector, b: Vector, color: number, alpha?: number) => void }
): Array<MeleeTarget<MeleeObject<Mapping>>> {
    const targets: Array<MeleeTarget<MeleeObject<Mapping>>> = [];

    const raycastLength = Geometry.distance(player.position, hitbox.position) + hitbox.radius;

    for (const object of objects) {
        if (!(object.isPlayer || object.isObstacle || object.isBuilding || object.isTFBuilding || object.isProjectile)) continue;
        if (object.dead || !object.damageable) continue;
        if (object === player) continue;
        if (object.isObstacle && (object.definition.isStair || object.definition.noMeleeCollision)) continue;
        if (object.isProjectile && !object.definition.c4) continue;
        if (!adjacentOrEquivLayer(object, player.layer)) continue;
        if (object.hitbox === undefined) continue;

        const intersection = hitbox.getIntersection(object.hitbox);
        if (!intersection) continue;

        const hitPosition = Vec.add(
            hitbox.position,
            Vec.scale(intersection.dir, hitbox.radius - intersection.pen)
        );

        const direction = Vec.normalize(Vec.sub(hitPosition, player.position));
        const raycastEnd = Vec.add(player.position, Vec.scale(direction, raycastLength));

        debugRenderer?.addLine(player.position, raycastEnd, 0x0000ff);

        let raycast: { position: Vector, distance: number, normal: Vector } | null = null;

        const obstacleRaycast = raycastSolids(
            objects,
            player.position,
            raycastEnd,
            object => {
                if (!adjacentOrEquivLayer(object, player.layer)) return false;
                // ignore obstacles the player cant collide with for the raycasting only
                // so eg bushes wont prevent hitting stuff inside them
                if (object.isObstacle && (
                    object.definition.noCollisions
                    || object.definition.isStair
                    || object.definition.noMeleeCollision
                )) return false;

                return true;
            }
        );

        raycast = obstacleRaycast;

        if (obstacleRaycast) {
            debugRenderer?.addLine(player.position, obstacleRaycast.position, 0xff0000);
            // for players we must check if the obstacle raycast distance is lower than the player raycast distance
            // to check if its behind a wall
            if (object.isPlayer) {
                const playerRaycast = object.hitbox.intersectsLine(player.position, raycastEnd);
                if (!playerRaycast) continue;

                debugRenderer?.addLine(player.position, playerRaycast.point, 0xffff00);

                const toPlayerDist = Geometry.distance(playerRaycast.point, player.position);

                raycast = {
                    distance: toPlayerDist,
                    normal: playerRaycast.normal,
                    position: playerRaycast.point
                };

                // arbitrary 0.05 to fix a rare case where you can't hit players that are perfectly
                // touching a wall because the distance between the player raycast and wall raycast is really similar
                if (toPlayerDist - 0.05 > obstacleRaycast.distance) continue;

                // otherwise just check if the obstacle we are hitting is the raycasted obstacle
            } else if (obstacleRaycast.object !== object) {
                continue;
            }
        }
        const finalHitPosition = raycast?.position ?? hitPosition;

        targets.push({
            object: object as MeleeObject<Mapping>,
            // prefer the raycast position and direction since its more accurate
            position: finalHitPosition,
            direction: raycast?.normal ?? Vec.invert(intersection.dir),
            distance: raycast?.distance ?? Geometry.distance(player.position, finalHitPosition)
        });
    }

    targets.sort((a, b) => {
        // give teammates a lower priority
        if (teamMode) {
            if (a.object.isPlayer && a.object.teamID === player.teamID) return Infinity;
            if (b.object.isPlayer && b.object.teamID === player.teamID) return -Infinity;
        }

        if (a.object.isPlayer && areFriendlyPlayers(a.object, player)) return Infinity;
        if (b.object.isPlayer && areFriendlyPlayers(b.object, player)) return -Infinity;

        // sort by closest to player
        return a.distance - b.distance;
    });

    return targets.splice(0, definition.maxTargets ?? 1);
}
