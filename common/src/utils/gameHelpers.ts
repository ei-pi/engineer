import { NavDirType, addDirectionVector } from "../../../server/src/navigation/direction";
import { ASSERT } from "../../../server/src/utils/debug";
import { Layer, Layers, type ObjectCategory } from "../constants";
import type { MeleeDefinition } from "../definitions/items/melees";
import type { ObstacleDefinition } from "../definitions/obstacles";
import type { Orientation } from "../typings";
import type { CommonGameObject, CommonObjectMapping } from "./gameObject";
import type { Grid } from "./grid";
import { CircleHitbox, PolygonHitbox, RectangleHitbox, type Hitbox } from "./hitbox";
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
            const def = definition as Swivel;
            const openRectangle = Geometry.transformRectangle(
                Vec.addAdjust(
                    position,
                    Vec.addInPlace(Vec.create(-def.hingeOffset.y, def.hingeOffset.x), def.hingeOffset),
                    rotation
                ),
                definition.hitbox.min,
                definition.hitbox.max,
                1,
                Numeric.absMod(rotation + 1, 4) as Orientation
            );
            const openAltRectangle = Geometry.transformRectangle(
                Vec.addAdjust(
                    position,
                    Vec.addInPlace(Vec.create(def.hingeOffset.y, -def.hingeOffset.x), def.hingeOffset),
                    rotation
                ),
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
 * The trace functions accept a 'filter' argument to filter out objects from the trace. Regardless of the
 * filter used, only objects with a hitbox and on an equivalent layer are considered. This type allows for
 * further refinement of the types of objects a trace should consider.
 *
 * In its most basic form, a trace filter is a function that returns `true` if a given entity should be considered
 * and `false` if it should be ignored.
 *
 * As a convenience, you are also allowed to pass a `GameObject` or `ObjectCategory`. If you give it a `GameObject`,
 * the trace will *ignore* that object; however, if you give it an `ObjectCategory`, *only* objects of that category
 * will match
 */
export type TraceFilter<Mapping extends CommonObjectMapping> = Mapping[ObjectCategory] | ObjectCategory | TraceFilterFn<Mapping>;

/**
 * Function type representing a filtration function used by the family of trace functions
 */
export type TraceFilterFn<Mapping extends CommonObjectMapping> = ((ent: WithHitbox<Mapping>) => boolean);

/**
 * The family of trace functions allow you to pass non-function filters as a convenience. This utility function
 * is used internally to convert those non-function filters to proper trace filters
 *
 * @param filter The possibly non-function filter
 * @returns A trace filter. If `filter` is already a function, it's returned as-is
 */
export function toTraceFilterFn<Mapping extends CommonObjectMapping>(
    filter: Mapping[ObjectCategory] | ObjectCategory | TraceFilterFn<Mapping> | undefined
): TraceFilterFn<Mapping> {
    switch (typeof filter) {
        case "function": { return filter; }
        case "undefined": { return () => true; }
        case "number": {
            const onlyCat = filter;
            return o => o.type === onlyCat;
        }
        case "object": {
            if (filter.hitbox === undefined) {
                // optimization: only entities with hitboxes are ever passed to the trace filter
                return () => true;
            }

            const excludeEnt = filter as unknown as WithHitbox<Mapping>;
            return o => o !== excludeEnt;
        }
    }
}

// TODO try harmonizing the valve-style "trace" api with the previous api's (raycastSolids and the two melee functions)

/**
 * Performs a raycast
 * @param grid            The {@link Grid} instance against which to query objects
 * @param start           The start of the segment
 * @param end             The end of the segment
 * @param filter          Trace filter
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function traceLine<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    end: Vector,
    filter?: TraceFilter<Mapping>,
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): RaycastResponse<WithHitbox<Mapping>> | null {
    filter = toTraceFilterFn(filter);

    const objects = grid.intersectsLine(start, end);

    let res: RaycastResponse<WithHitbox<Mapping>> | null = null;

    for (const object of objects) {
        if (object.hitbox === undefined) continue;
        if (!equivalentLayers(layer, object.layer, collisionPolicy)) continue;
        if (!filter(object as unknown as WithHitbox<Mapping>)) continue;

        const rayRes = object.hitbox.intersectsLine(start, end);
        if (!rayRes) continue;

        const dist = Geometry.distanceSquared(start, rayRes.point);
        if (res === null || res.distance > dist) {
            res = {
                object: object as unknown as WithHitbox<Mapping>,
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
 * @param grid            The {@link Grid} instance against which to query objects
 * @param start           The start of the segment
 * @param end             The end of the segment
 * @param filter          Trace filter
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function doesHitLine<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    end: Vector,
    filter?: TraceFilter<Mapping>,
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): boolean {
    filter = toTraceFilterFn(filter);

    const objects = grid.intersectsLine(start, end);

    for (const object of objects) {
        if (object.hitbox === undefined) continue;
        if (!equivalentLayers(layer, object.layer, collisionPolicy)) continue;
        if (!filter(object as unknown as WithHitbox<Mapping>)) continue;

        const rayRes = object.hitbox.intersectsLine(start, end);
        if (rayRes !== null) return true;
    }
    return false;
}

/**
 * Sweeps a rectangle in a certain direction
 * @param grid            The {@link Grid} instance against which to query objects
 * @param start           The start of the sweep path
 * @param dir             The direction to sweep in
 * @param len             For how long to sweep
 * @param min             The minimums of the box
 * @param max             The maximums of the box
 * @param filter          Trace filter
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function traceRectOrtho<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    dir: NavDirType,
    len: number,
    min: Vector,
    max: Vector,
    filter?: TraceFilter<Mapping>,
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): RaycastResponse<WithHitbox<Mapping>> | null {
    filter = toTraceFilterFn(filter);

    DEBUG: ASSERT(len > 0 && Number.isFinite(len), `Invalid length ${len}`);
    DEBUG: ASSERT(dir !== NavDirType.NumDirections, "Invalid direction 'NavDirType.NumDirections'");

    min = Vec.add(min, start);
    max = Vec.add(max, start);

    const end = Vec.clone(start);
    addDirectionVector(end, dir, len);

    switch (dir) {
        case NavDirType.North:
        case NavDirType.West: {
            addDirectionVector(min, dir, len);
            break;
        }
        case NavDirType.East:
        case NavDirType.South: {
            addDirectionVector(max, dir, len);
            break;
        }
    }

    const rect = new RectangleHitbox(min, max);
    const objects = grid.intersectsHitbox(rect);

    let res: RaycastResponse<WithHitbox<Mapping>> | null = null;

    for (const object of objects) {
        if (object.hitbox === undefined) continue;
        if (!equivalentLayers(layer, object.layer, collisionPolicy)) continue;
        if (!filter(object as unknown as WithHitbox<Mapping>)) continue;

        const rayRes = object.hitbox.intersectsLine(start, end);
        if (!rayRes) continue;

        const dist = Geometry.distanceSquared(start, rayRes.point);
        if (res === null || res.distance > dist) {
            res = {
                object: object as unknown as WithHitbox<Mapping>,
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
 * Given a sweep path and the extremums of the rectangle to sweep along said path,
 * determine the overall area swept. For cardinal directions (example, a path that
 * only goes up, or only goes left), the sweep area is just a larger rectangle; in
 * general though, the sweep area is an irregular hexagon
 * @param start Start of the sweep path
 * @param end   End of the sweep path
 * @param min   Minimums of the rectangle
 * @param max   Maximums of the rectangle
 */
export function determineSweepArea(
    start: Vector,
    end: Vector,
    min: Vector,
    max: Vector
): RectangleHitbox | PolygonHitbox {
    const diff = Vec.sub(end, start);

    const sgnX = Math.sign(diff.x) as -1 | 0 | 1;
    const sgnY = Math.sign(diff.y) as -1 | 0 | 1;

    switch (sgnX) {
        case -1: {
            switch (sgnY) {
                case 1: {
                    return new PolygonHitbox([
                        Vec.add(min, start),
                        Vec.create(max.x + start.x, min.y + start.y),
                        Vec.add(max, start),
                        Vec.add(max, end),
                        Vec.create(min.x + end.x, max.y + end.y),
                        Vec.add(min, end)
                    ]);
                }
                case 0: {
                    return new RectangleHitbox(Vec.add(min, end), Vec.add(max, start));
                }
                case -1: {
                    return new PolygonHitbox([
                        Vec.add(min, end),
                        Vec.create(max.x + end.x, min.y + end.y),
                        Vec.create(max.x + start.x, min.y + start.y),
                        Vec.add(max, start),
                        Vec.create(min.x + start.x, max.y + start.y),
                        Vec.create(min.x + end.x, max.y + end.y)
                    ]);
                }
            }
        }
        // you goddamn moron
        // eslint-disable-next-line no-fallthrough
        case 0: {
            switch (sgnY) {
                case 1: {
                    return new RectangleHitbox(Vec.add(min, start), Vec.add(max, end));
                }
                case 0: {
                    return new RectangleHitbox(Vec.add(min, start), Vec.add(max, start));
                }
                case -1: {
                    return new RectangleHitbox(Vec.add(min, end), Vec.add(max, start));
                }
            }
        }
        // eslint-disable-next-line no-fallthrough
        case 1: {
            switch (sgnY) {
                case 1: {
                    return new PolygonHitbox([
                        Vec.add(min, start),
                        Vec.create(max.x + start.x, min.y + start.y),
                        Vec.create(max.x + end.x, min.y + end.y),
                        Vec.add(max, end),
                        Vec.create(min.x + end.x, max.y + end.y),
                        Vec.create(min.x + start.x, max.y + start.y)
                    ]);
                }
                case 0: {
                    return new RectangleHitbox(Vec.add(min, start), Vec.add(max, end));
                }
                case -1: {
                    return new PolygonHitbox([
                        Vec.create(min.x + start.x, max.y + start.y),
                        Vec.add(min, start),
                        Vec.add(min, end),
                        Vec.create(max.x + end.x, min.y + end.y),
                        Vec.add(max, end),
                        Vec.add(max, start)
                    ]);
                }
            }
        }
    }
}

/**
 * Sweeps a rectangle along a given path
 * @param grid            The {@link Grid} instance against which to query objects
 * @param start           The start of the sweep path
 * @param end             The end of the sweep path
 * @param min             The minimums of the box
 * @param max             The maximums of the box
 * @param filter          Trace filter
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function traceRect<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    end: Vector,
    min: Vector,
    max: Vector,
    filter?: TraceFilter<Mapping>,
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): RaycastResponse<Mapping[ObjectCategory]> | null {
    filter = toTraceFilterFn(filter);
    const sweepArea = determineSweepArea(start, end, min, max);

    let res: RaycastResponse<Mapping[ObjectCategory]> | null = null;
    for (const object of grid.intersectsHitbox(sweepArea)) {
        if (
            object.hitbox === undefined
            || !equivalentLayers(layer, object.layer, collisionPolicy)
            || !filter(object as unknown as WithHitbox<Mapping>)
            || !object.hitbox.collidesWith(sweepArea)
        ) continue;

        const int = sweepArea.getIntersection(object.hitbox);
        if (int === null) continue;

        const position = Vec.sub(
            object.position,
            Vec.scale(int.dir, int.pen)
        );

        if (res === null || res.distance > int.pen) {
            res = {
                position,
                normal: int.dir,
                object,
                distance: int.pen
            };
        }
    }

    return res;
}

/**
 * Variant of {@link traceRect} that you should use if you only care
 * about _if_ a line hits something and not _where_ it does. In other
 * words, if you find yourself writing `traceRect(…) === null`, use this
 * function instead
 * @param grid            The {@link Grid} instance against which to query objects
 * @param start           The start of the segment
 * @param end             The end of the segment
 * @param filter          Trace filter
 * @param layer           Game layer on which the segment exists. Defaults to {@link Layer.Ground}
 * @param collisionPolicy Specifies with which layers the segment should collide
 */
export function doesHitSweptRect<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    end: Vector,
    min: Vector,
    max: Vector,
    filter?: TraceFilter<Mapping>,
    layer: number = Layer.Ground,
    collisionPolicy: Layers = Layers.Equal
): boolean {
    filter = toTraceFilterFn(filter);
    const sweepArea = determineSweepArea(start, end, min, max);

    for (const object of grid.intersectsHitbox(sweepArea)) {
        if (
            object.hitbox !== undefined
            && equivalentLayers(layer, object.layer, collisionPolicy)
            && filter(object as unknown as WithHitbox<Mapping>)
            && object.hitbox.collidesWith(sweepArea)
        ) return true;
    }

    return false;
}

export function getMeleeHitbox(player: CommonObjectMapping[ObjectCategory.Player], definition: MeleeDefinition): CircleHitbox {
    const position = Vec.addInPlace(
        Vec.scaleInPlace(Vec.rotate(definition.offset, player.rotation), player.sizeMod),
        player.position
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
        if (intersection === null) continue;

        const hitPosition = Vec.addInPlace(
            Vec.scale(intersection.dir, hitbox.radius - intersection.pen),
            hitbox.position
        );

        const direction = Vec.normalize(Vec.sub(hitPosition, player.position));
        const raycastEnd = Vec.addInPlace(Vec.scale(direction, raycastLength), player.position);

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
