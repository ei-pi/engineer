import { Layer, Layers, type ObjectCategory } from "@common/constants";
import type { RaycastResponse, WithHitbox } from "@common/utils/gameHelpers";
import type { CommonObjectMapping } from "@common/utils/gameObject";
import type { Grid } from "@common/utils/grid";
import { RectangleHitbox } from "@common/utils/hitbox";
import { equivalentLayers } from "@common/utils/layer";
import { Angle, Geometry, HALF_PI } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";
import { ASSERT } from "./debug";

/* eslint-disable @stylistic/no-multi-spaces */

/**
 * Enum representing the four cardinal directions
 */
export enum NavDirType {
    North = 0,
    East = 1,
    South = 2,
    West = 3,

    /**
     * The number of directions in this enum
     */
    NumDirections
}

export type NavDirMap<T> = Record<NavDirType, T> & T[];
export function makeNavDirMap<T>(valueFn: () => T): NavDirMap<T> {
    return Array.from({ length: NavDirType.NumDirections }, valueFn) as unknown as NavDirMap<T>;
}

/**
 * Enum representing how an entity can move from one area to another
 *
 * The first `NavDirType.NUM_DIRECTIONS` elements will match `NavDirType` 1:1—
 * thus, the first `NavTraverseType` is north, since the first `NavDirType` is north
 */
export const enum NavTraverseType {
    GoNorth = 0,
    GoEast,
    GoSouth,
    GoWest,

    NumTraverseTypes
}

/**
 * Enum representing the four off-axis cardinal directions
 */
export const enum NavCornerType {
    NorthWest = 0,
    NorthEast = 1,
    SouthEast = 2,
    SouthWest = 3,

    /**
     * The number of off-axis cardinal directions
     */
    NumCorners
}

export type NavCornerMap<T> = Record<NavCornerType, T> & T[];
export function makeNavCornerMap<T>(valueFn: () => T): NavCornerMap<T> {
    return Array.from({ length: NavCornerType.NumCorners }, valueFn) as unknown as NavCornerMap<T>;
}

/**
 * Obtain the opposite direction from a given one
 * @param dir The reference direction
 * @returns The cardinal direction opposed to `dir`
 */
export function oppositeDirection(dir: NavDirType): NavDirType {
    ASSERT(dir !== NavDirType.NumDirections);
    switch (dir) {
        case NavDirType.North: return NavDirType.South;
        case NavDirType.South: return NavDirType.North;
        case NavDirType.East:  return NavDirType.West;
        case NavDirType.West:  return NavDirType.East;
        default: break;
    }

    return NavDirType.North;
}

/**
 * Obtain the direction to the 'left' from a given one (as if an observer facing
 * the given direction were to name the direction to their left)
 * @param dir The reference direction
 * @returns The cardinal direction opposed to `dir`
 */
export function directionLeft(dir: NavDirType): NavDirType {
    ASSERT(dir !== NavDirType.NumDirections);
    switch (dir) {
        case NavDirType.North: return NavDirType.West;
        case NavDirType.South: return NavDirType.East;
        case NavDirType.East:  return NavDirType.North;
        case NavDirType.West:  return NavDirType.South;
        default: break;
    }

    return NavDirType.North;
}

/**
 * Obtain the direction to the 'right' from a given one (as if an observer facing
 * the given direction were to name the direction to their right)
 * @param dir The reference direction
 * @returns The cardinal direction opposed to `dir`
 */
export function directionRight(dir: NavDirType): NavDirType {
    ASSERT(dir !== NavDirType.NumDirections);
    switch (dir) {
        case NavDirType.North: return NavDirType.East;
        case NavDirType.South: return NavDirType.West;
        case NavDirType.East:  return NavDirType.South;
        case NavDirType.West:  return NavDirType.North;
        default: break;
    }

    return NavDirType.North;
}

/**
 * Adds a scalar amount to a vector, in the specified direction. For example, adding 2 in the
 * westward direction is equivalent to removing 2 from the vector's x component. The full
 * list of correspondance is:
 * - `NORTH` -> `-y`
 * - `EAST` -> `+x`
 * - `SOUTH` -> `+y`
 * - `WEST` -> `-x`
 * @param v      The vector to be added to
 * @param dir    The direction in which to add the scalar value
 * @param amount The scalar value to add
 */
export function addDirectionVector(v: Vector, dir: NavDirType, amount: number): void {
    ASSERT(dir !== NavDirType.NumDirections);
    ASSERT(!Number.isNaN(amount));
    switch (dir) {
        case NavDirType.North: v.y -= amount; return;
        case NavDirType.South: v.y += amount; return;
        case NavDirType.East:  v.x += amount; return;
        case NavDirType.West:  v.x -= amount; return;
        default: break;
    }
}

/**
 * Converts a cardinal direction to an angle *in degrees*. The angle convention is eastwards clockwise.
 * - `0°`: `EAST`
 * - `90°`: `SOUTH`
 * - `180°`: `WEST`
 * - `270°`: `NORTH`
 * @param dir The direction to convert to an angle
 * @returns The corresponding angle *in degrees*
 */
export function directionToAngle(dir: NavDirType): number {
    ASSERT(dir !== NavDirType.NumDirections);
    return -Angle.normalize(dir * HALF_PI);
}

/**
 * Matches an angle *in degrees* to the closest cardinal direction. The angle convention
 * is eastwards clockwise. The ranges (for an angle normalized to `[0, 360]`) are as follows:
 * - `]315, 360] ∪ [0, 45[`: `EAST`
 * - `[45, 135[`: `SOUTH`
 * - `[135, 225[`: `WEST`
 * - `[225, 315[`: `NORTH`
 * @param angle The angle to convert to a direction
 */
export function angleToDirection(angle: number): NavDirType {
    ASSERT(!Number.isNaN(angle));
    angle = Angle.normalize(angle);

    if (angle < 45 || angle > 315) { return NavDirType.East; }
    if (angle >= 45 && angle < 135) { return NavDirType.South; }
    if (angle >= 135 && angle < 225) { return NavDirType.West; }
    return NavDirType.North;
}

/**
 * Converts a direction to a 2D unit vector lying on the XY plane
 * @param dir The direction to convert
 * @returns The corresponding unit vector
 */
export function directionToVec(dir: NavDirType): Vector {
    ASSERT(dir !== NavDirType.NumDirections);
    switch (dir) {
        default: return ASSERT(false);
        case NavDirType.North: return Vec.create(0, -1);
        case NavDirType.South: return Vec.create(0, 1);
        case NavDirType.East:  return Vec.create(1, 0);
        case NavDirType.West:  return Vec.create(-1, 0);
    }
};

/**
 * Converts a 'corner' direction (NW, SW, NE, NW) to a vector that has length `√2`
 * (in other words, the absolute value of both components is 1)
 * @param dir The corner direction to convert
 */
export function cornerToVector2D(dir: NavCornerType): Vector {
    ASSERT(dir !== NavCornerType.NumCorners);
    switch (dir) {
        default: return ASSERT(false);
        case NavCornerType.NorthWest: return Vec.create(-1, -1);
        case NavCornerType.NorthEast: return Vec.create(1, -1);
        case NavCornerType.SouthEast: return Vec.create(1, 1);
        case NavCornerType.SouthWest: return Vec.create(-1, 1);
    }
}

/**
 * For a given cardinal direction, return the two off-axis cardinal directions
 * @param dir The direction
 * @returns The two off-axis directions neighboring it, in an arbitrary order
 */
export function getCornerTypesInDirection(dir: NavDirType): [first: NavCornerType, second: NavCornerType] {
    ASSERT(dir !== NavDirType.NumDirections);
    switch (dir) {
        default: return ASSERT(false);
        case NavDirType.North: return [NavCornerType.NorthWest, NavCornerType.NorthEast];
        case NavDirType.South: return [NavCornerType.SouthWest, NavCornerType.SouthEast];
        case NavDirType.East:  return [NavCornerType.NorthEast, NavCornerType.SouthEast];
        case NavDirType.West:  return [NavCornerType.NorthWest, NavCornerType.SouthWest];
    }
}

/**
 * Rounds a given value to a grid of a given size
 * @param val  The value to adjust
 * @param unit The size of the grid
 * @returns The value, rounded to the nearest multiple of `unit`
 */
export function roundToUnits(val: number, unit: number): number {
    ASSERT(!Number.isNaN(val));
    ASSERT(!Number.isNaN(unit));
    val = val + ((val < 0.0) ? -unit * 0.5 : unit * 0.5);
    return unit * (((val | 0) / (unit | 0)) | 0);
}

export function traceRect<
    Mapping extends CommonObjectMapping
>(
    grid: Grid<Mapping>,
    start: Vector,
    dir: NavDirType,
    len: number,
    min: Vector,
    max: Vector,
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

    ASSERT(len > 0 && Number.isFinite(len));
    ASSERT(dir !== NavDirType.NumDirections);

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
