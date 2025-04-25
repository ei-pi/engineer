import type { Loot } from "../objects/loot";

// stolen lmao
// https://github.com/leia-uwu/survev/commit/9e3337260f7e322df28570dc13a54e82a43e1a54

/**
  * Hash grid optimized for loot to loot collision.
  * @link https://github.com/reu/broadphase.js/blob/master/src/hash-grid.js
  *
  * Implements the space partitioning algorithim for better performance.
  * @see http://en.wikipedia.org/wiki/Space_partitioning
  */
export class HashGrid<T extends Loot = Loot> {
    width: number;
    height: number;

    cellSize: number;

    rows: number;
    cols: number;
    grid: T[][][];

    constructor(width: number, height: number, cellSize: number) {
        this.width = width;
        this.height = height;

        this.cellSize = cellSize;

        this.rows = Math.ceil(this.height / this.cellSize);
        this.cols = Math.ceil(this.width / this.cellSize);

        this.grid = [];
    }

    /**
     * Cleans the partitioning grid.
     */
    private _resetGrid(): void {
        for (let y = 0; y < this.rows; y++) {
            if (this.grid[y] === undefined) continue;
            this.grid[y].length = 0;
        }
    }

    /**
     * Checks for collision using spatial grid hashing.
     *
     * @param loots thie list of particles to check collisions.
     * @param comparator the function that, given two objects, return if they are colliding or not.
     * @param resolver the collision resolver which will receive each collision pair occurrence.
     */
    check(
        loots: Iterable<T>,
        comparator: (a: T, b: T) => boolean,
        resolver: (a: T, b: T) => void
    ): void {
        this._resetGrid();

        for (const loot of loots) {
            if (loot.dead) continue;

            const radius = loot.hitbox.radius;
            const xMin = ((loot.position.x - radius) / this.cellSize) << 0;
            const xMax = ((loot.position.x + radius) / this.cellSize) << 0;
            const yMin = ((loot.position.y - radius) / this.cellSize) << 0;
            const yMax = ((loot.position.y + radius) / this.cellSize) << 0;

            for (let y = yMin; y <= yMax; y++) {
                let row = this.grid[y];
                if (!row) row = this.grid[y] = [];

                for (let x = xMin; x <= xMax; x++) {
                    let col = row[x];
                    if (!col) col = this.grid[y][x] = [];
                    col.push(loot);
                }
            }
        }

        for (let y = 0; y < this.rows; y++) {
            const row = this.grid[y];
            if (row === undefined) continue;

            for (let x = 0; x < this.cols; x++) {
                const col = row[x];
                if (col === undefined) continue;

                this.bruteForceCheck(col, comparator, resolver);
            }
        }
    }

    /**
     * The most basic implementation of collision detection, although it is suitable for lots of cases,
     * specially if your system has few particles (< 100).
     *
     * @param loots thie list of particles to check collisions.
     * @param comparator the function that, given two objects, return if they are colliding or not.
     * @param resolver the collision resolver which will receive each collision pair occurrence.
     */
    bruteForceCheck(
        loots: T[],
        comparator: (a: T, b: T) => boolean,
        resolver: (a: T, b: T) => void
    ): void {
        const length = loots.length;

        if (length < 2) return;

        for (let i = 0; i < length; i++) {
            const p1 = loots[i];

            for (let j = i + 1; j < length; j++) {
                const p2 = loots[j];

                if (comparator(p1, p2)) {
                    resolver(p1, p2);
                }
            }
        }
    }
}
