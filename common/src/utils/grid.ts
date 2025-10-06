import type { Layer, ObjectCategory } from "../constants";
import type { Hitbox } from "../utils/hitbox";
import { adjacentOrEquivLayer } from "../utils/layer";
import { Numeric } from "../utils/math";
import { ObjectPool } from "../utils/objectPool";
import { Vec, type Vector } from "../utils/vector";
import type { CommonObjectMapping } from "./gameObject";

/**
 * A Grid to filter collision detection of game objects
 */
export class Grid<
    Mapping extends CommonObjectMapping
> {
    readonly cellSize = 32;

    //                          X     Y     Object ID
    //                        __^__ __^__     ___^__
    protected readonly _grid: Array<Array<Map<number, Mapping[ObjectCategory]> | undefined>>;

    // store the cells each game object is occupying
    // so removing the object from the grid is faster
    protected readonly _objectsCells = new Map<number, Vector[]>();

    readonly pool = new ObjectPool<Mapping>();

    private _queryId = 0;

    constructor(readonly width: number, readonly height: number) {
        this.width = Math.floor(width / this.cellSize);
        this.height = Math.floor(height / this.cellSize);

        // fill the grid X row with arrays for the Y column
        // maps are created on-demand to save memory usage
        this._grid = Array.from({ length: this.width + 1 }, () => []);
    }

    /**
     * Add an object to the grid system and pool
     * @returns `true` if the insertion was done, `false` if the object already existed
     */
    addObject(object: Mapping[ObjectCategory]): boolean {
        if (this.pool.has(object)) {
            return false;
        }
        this.pool.add(object);
        this.updateObject(object);
        return true;
    }

    /**
     * Update an object position on the grid system
     * This removes it from the grid and re-adds it
     */
    updateObject(object: Mapping[ObjectCategory]): void {
        this._removeFromGrid(object);
        const cells: Vector[] = [];

        const hasSpawnHitbox = "spawnHitbox" in object;
        const hitbox = (hasSpawnHitbox ? object.spawnHitbox as Hitbox : undefined) ?? object.hitbox;

        if (hitbox === undefined) {
            const pos = this._roundToCells(object.position);
            (this._grid[pos.x][pos.y] ??= new Map<number, Mapping[ObjectCategory]>()).set(object.id, object);
            cells.push(pos);
        } else {
            const rect = hitbox.toRectangle();

            // Get the bounds of the hitbox
            // Round it to the grid cells
            const min = this._roundToCells(rect.min);
            const max = this._roundToCells(rect.max);

            // Add it to all grid cells that it intersects
            for (
                let x = min.x, maxX = max.x;
                x <= maxX;
                x++
            ) {
                const xRow = this._grid[x];
                for (
                    let y = min.y, maxY = max.y;
                    y <= maxY;
                    y++
                ) {
                    (xRow[y] ??= new Map<number, Mapping[ObjectCategory]>()).set(object.id, object);
                    cells.push(Vec.create(x, y));
                }
            }
        }

        // Store the cells this object is occupying
        this._objectsCells.set(object.id, cells);
    }

    protected _removeFromGrid(object: Mapping[ObjectCategory]): void {
        const cells = this._objectsCells.get(object.id);
        if (cells === undefined) return;

        for (const cell of cells) {
            this._grid[cell.x][cell.y]?.delete(object.id);
        }
        this._objectsCells.delete(object.id);
    }

    /**
     * Remove an object from the grid system and object pool
     */
    removeObject(object: Mapping[ObjectCategory]): void {
        this._removeFromGrid(object);
        this.pool.delete(object);
    }

    /**
     * Get all objects near this hitbox. This transforms the hitbox into a rectangle
     * and gets all objects intersecting it after rounding it to grid cells
     *
     * @param hitbox The hitbox
     * @param layer An optional layer to filter by; if omitted, all objects intersecting the hitbox—regardless of their layer—are returned
     * @return A set with the objects near this hitbox
     */
    intersectsHitboxSet(hitbox: Hitbox, layer?: Layer): Set<Mapping[ObjectCategory]> {
        const rect = hitbox.toRectangle();

        const min = this._roundToCells(rect.min);
        const max = this._roundToCells(rect.max);

        const objects = new Set<Mapping[ObjectCategory]>();
        const includeAll = layer === undefined;

        for (
            let x = min.x, maxX = max.x;
            x <= maxX;
            x++
        ) {
            const xRow = this._grid[x];
            for (
                let y = min.y, maxY = max.y;
                y <= maxY;
                y++
            ) {
                const objectsMap = xRow[y];
                if (objectsMap === undefined) continue;

                for (const object of objectsMap.values()) {
                    // Only filter intersecting objects by their layer if a layer was specified.
                    if (includeAll || (object.layer !== undefined && adjacentOrEquivLayer(object, layer))) {
                        objects.add(object);
                    }
                }
            }
        }

        return objects;
    }

    /**
     * Get all objects near this hitbox. This transforms the hitbox into a rectangle
     * and gets all objects intersecting it after rounding it to grid cells
     *
     * @param hitbox The hitbox
     * @param layer An optional layer to filter by; if omitted, all objects intersecting the hitbox—regardless of their layer—are returned
     * @return An array with the objects near this hitbox
     */
    intersectsHitbox(hitbox: Hitbox, layer?: Layer): Array<Mapping[ObjectCategory]> {
        const rect = hitbox.toRectangle();

        const min = this._roundToCells(rect.min);
        const max = this._roundToCells(rect.max);

        const objects: Array<Mapping[ObjectCategory]> = [];
        const includeAll = layer === undefined;

        const queryId = ++this._queryId;
        for (
            let x = min.x, maxX = max.x;
            x <= maxX;
            x++
        ) {
            const xRow = this._grid[x];
            for (
                let y = min.y, maxY = max.y;
                y <= maxY;
                y++
            ) {
                const objectsMap = xRow[y];
                if (objectsMap === undefined) continue;

                for (const object of objectsMap.values()) {
                    if (object._gridQueryId === queryId) continue;
                    object._gridQueryId = queryId;

                    // Only filter intersecting objects by their layer if a layer was specified.
                    if (includeAll || (object.layer !== undefined && adjacentOrEquivLayer(object, layer))) {
                        objects.push(object);
                    }
                }
            }
        }

        return objects;
    }

    intersectsLine(start: Vector, end: Vector): Array<Mapping[ObjectCategory]> {
        const queryId = ++this._queryId;

        const diff = Vec.sub(end, start);

        const gridDeltaX = end.x >= start.x ? 1 : -1;
        const gridDeltaY = end.y >= start.y ? 1 : -1;

        const deltaX = Math.abs(diff.x) > 1e-5
            ? (gridDeltaX * this.cellSize) / diff.x
            : Number.MAX_VALUE;
        const deltaY = Math.abs(diff.y) > 1e-5
            ? (gridDeltaY * this.cellSize) / diff.y
            : Number.MAX_VALUE;

        const relativeX = (start.x / this.cellSize) % 1;
        const relativeY = (start.y / this.cellSize) % 1;

        let x = deltaX * (gridDeltaX > 0 ? 1 - relativeX : relativeX);
        let y = deltaY * (gridDeltaY > 0 ? 1 - relativeY : relativeY);

        const objects: Array<Mapping[ObjectCategory]> = [];

        const current = this._roundToCells(start);
        while (true) {
            const cell = this._grid[current.x][current.y];

            if (cell !== undefined) {
                for (const [, object] of cell) {
                    if (object._gridQueryId === queryId) continue;
                    object._gridQueryId = queryId;
                    objects.push(object);
                }
            }

            if (x >= 1 && y >= 1) {
                break;
            }

            if (x < y) {
                x += deltaX;
                current.x += gridDeltaX;
                if (current.x < 0 || current.x >= this.width) {
                    break;
                }
            } else {
                y += deltaY;
                current.y += gridDeltaY;
                if (current.y < 0 || current.y >= this.height) {
                    break;
                }
            }
        }

        return objects;
    }

    /**
     * Tests whether one of the objects in the given hit area matches a predicate
     * @param hitbox The hitbox. Predicates should still verify `collidesWith` (if applicable)
     * @param predicate Predicate. Return `true` to stop the search
     * @param out Optional output parameter for getting the object that matched the predicate
     * @returns Whether any invocation of the predicate returned `true`
     */
    test(
        hitbox: Hitbox,
        predicate: (obj: Mapping[ObjectCategory]) => boolean,
        out?: { matched?: Mapping[ObjectCategory] }
    ): boolean {
        const hitArea = hitbox.toRectangle();

        const min = this._roundToCells(hitArea.min);
        const max = this._roundToCells(hitArea.max);

        const queryId = ++this._queryId;
        for (
            let x = min.x, maxX = max.x;
            x <= maxX;
            x++
        ) {
            const xRow = this._grid[x];
            for (
                let y = min.y, maxY = max.y;
                y <= maxY;
                y++
            ) {
                const objectsMap = xRow[y];
                if (objectsMap === undefined) continue;

                for (const object of objectsMap.values()) {
                    if (object._gridQueryId === queryId) continue;
                    object._gridQueryId = queryId;

                    if (predicate(object)) {
                        if (out !== undefined) {
                            // @ts-expect-error wtf? typechecker bug…
                            out.matched = object;
                        }
                        return true;
                    }
                }
            }
        }

        return false;
    }

    /**
     * Mix of {@link test} and {@link intersectsLine}; tests whether one of the objects along the hit
     * area satisfies a given predicate. Predicates should still verify `intersectsLine` (if applicable)
     * @param start     The start of the line
     * @param end       The end of the line
     * @param predicate Predicate. Return `true` to stop the search
     * @returns Whether any invocation of `predicate` returned `true`
     */
    testOnLine(
        start: Vector,
        end: Vector,
        predicate: (obj: Mapping[ObjectCategory]) => boolean,
        out?: { matched?: Mapping[ObjectCategory] }
    ): boolean {
        const queryId = ++this._queryId;

        const diff = Vec.sub(end, start);

        const gridDeltaX = end.x >= start.x ? 1 : -1;
        const gridDeltaY = end.y >= start.y ? 1 : -1;

        const deltaX = Math.abs(diff.x) > 1e-5
            ? (gridDeltaX * this.cellSize) / diff.x
            : Number.MAX_VALUE;
        const deltaY = Math.abs(diff.y) > 1e-5
            ? (gridDeltaY * this.cellSize) / diff.y
            : Number.MAX_VALUE;

        const relativeX = (start.x / this.cellSize) % 1;
        const relativeY = (start.y / this.cellSize) % 1;

        let x = deltaX * (gridDeltaX > 0 ? 1 - relativeX : relativeX);
        let y = deltaY * (gridDeltaY > 0 ? 1 - relativeY : relativeY);

        const current = this._roundToCells(start);
        while (true) {
            const cell = this._grid[current.x][current.y];

            if (cell !== undefined) {
                for (const [, object] of cell) {
                    if (object._gridQueryId === queryId) continue;
                    object._gridQueryId = queryId;
                    if (predicate(object)) {
                        if (out !== undefined) {
                            // @ts-expect-error wtf? typechecker bug…
                            out.matched = object;
                        }
                        return true;
                    }
                }
            }

            if (x >= 1 && y >= 1) {
                break;
            }

            if (x < y) {
                x += deltaX;
                current.x += gridDeltaX;
                if (current.x < 0 || current.x >= this.width) {
                    break;
                }
            } else {
                y += deltaY;
                current.y += gridDeltaY;
                if (current.y < 0 || current.y >= this.height) {
                    break;
                }
            }
        }

        return false;
    }

    /**
     * Rounds a position to this grid cells
     */
    protected _roundToCells(vector: Vector): Vector {
        return {
            x: Numeric.clamp(Math.floor(vector.x / this.cellSize), 0, this.width),
            y: Numeric.clamp(Math.floor(vector.y / this.cellSize), 0, this.height)
        };
    }
}
