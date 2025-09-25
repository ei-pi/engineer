import { Layer } from "@common/constants";
import { HitboxType, RectangleHitbox, type Hitbox } from "@common/utils/hitbox";
import { Logger } from "@common/utils/logging";
import { Geometry, Numeric } from "@common/utils/math";
import { findAndRemove, identicalSets } from "@common/utils/misc";
import { FloorNames } from "@common/utils/terrain";
import { Vec, type Vector } from "@common/utils/vector";
import { styleText } from "node:util";
import type { GameMap } from "../map";
import type { Obstacle } from "../objects/obstacle";
import { ASSERT } from "../utils/debug";
import { TimingHelper } from "../utils/timingHelper";
import { NavCornerType, NavDirType } from "./direction";
import { NavArea } from "./navArea";
import { NavNode } from "./navNode";

/*
    A nav mesh is made up of areas, which are themselves made up of
    nodes. A nav node is a square area of terrain which has a certain
    property. For example, the node may be in water, or it may be blocked.

    The nav mesh is generated using these steps:
    1: Sample walkable spaces
        The entire map is transformed into a grid, which the cells' dimensions
        dictated by the navmesh's configured grid size. By default, this is set
        to 4. Each square is tested to see if it can become a node, and if so,
        what its attributes will be. For example, some nodes are in water—others
        are blocked by destructible obstacles. It's okay to have many nodes,
        the important part is that each cell is fast to test, and that your
        grid size is small enough to engrain details of your map—such as narrow
        passageways, and the boundaries of obstacles.

    2: Construct areas from nodes
        As previously stated, typical maps have hundreds of thousands of nodes.
        Although they aptly capture the detail of a map, there are still way too
        many for them to directly be used by things like pathfinding. Thus,
        similar nodes are grouped together in squares called 'nav areas'. These
        nav areas are comprised of nodes sharing the same characteristics—for
        example, a group of water nodes will create a water area. In this sense,
        the detail of the terrain is preserved, but large stretches where no details
        are changing are merged into a single, easier-to-digest entity.

        The maximum size for this initial sweep is controlled by the 'navAreaMaxSize'
        variable. Because we obviously try to build larger areas first, increasing
        this variable too high _will_ degrade performance significantly, as the
        generator will spend a bunch of time failing.

    3: Connect generated areas
        Because the nav areas are placed in various locations and have varying
        sizes, it's important to keep track of which ones are connected to which.
        Each node keeps track—for all 4 cardinal directions—of all other nodes
        touching it in that direction.

    4: Merge generated areas
        Now that the areas have been created and connected, we can further reduce
        their amount by merging areas where possible. The reason that this is its
        own step (and not say, "just increase navAreaMaxSize") is that it's a lot
        easier/faster to merge areas that have already been created than it is to
        try and merge dozens or hundreds of nodes. It also allows us to have areas
        which are non-square. Trying to get comparably-sized non-square areas
        directly from step 2 would be extremely difficult, and very slow!

        When merging areas, we also take care to merge their connections.
        Critically, this also answers the concern of "what if I have large, open
        areas in my map? If navAreaMaxSize is something small, won't that result
        in something like an ocean having dozens of areas that could be merged?"
        Yes, it will, and this step rectifies precisely that.

    Nav mesh stats for various maps in the game (all figures are approximate):
    cell size: 4
    nav area max size: 5

    Map name | Nodes | Areas (first sweep) |  Connections  |  Areas (post merge)  | Generation time (ms) |
    ---------|-------|---------------------|---------------|----------------------|----------------------|
     Normal  |  158k |    19.1k - 19.8k    |  173k - 176k  | 10.4k - 11.2k (-44%) |      360 - 380       |
      Fall   |  227k |    25.3k - 25.7k    |  250k - 252k  | 14.0k - 14.4k (-44%) |      490 - 500       |
      Arena  |  16k  |        1600         | 17.1k - 17.3k |   680 - 720 (-55%)   |       50 - 55        |
     Gallery |  15k  |     3.1k - 3.4k     |   23k - 24k   |  2.1k - 2.2k (-35%)  |       65 - 70        |
*/

/**
 * Max size for the initial sweep (comprised of square areas).
 * After the initial sweep, areas may be merged into larger,
 * non-square areas. In practical terms, this basically becomes
 * a load balancer: higher values make step 2 take longer whereas
 * lower values make step 4 take longer.
 *
 * If you want to verify that you understand the navmesh and its
 * generation, try to explain why the above is true :3
 */
const navAreaMaxSize = 5;
const printPreNavAreaStats = false;
const printPostNavAreaStats = true;

export class NavMesh {
    readonly map: GameMap; // reference

    /**
     * Must be a positive non-zero integer
     */
    cellSize: number;

    protected _gridCellSize: number;
    get gridCellSize(): number { return this._gridCellSize; }

    protected _minX: number;
    protected _minY: number;

    protected _gridSizeX: number;
    get gridSizeX(): number { return this._gridSizeX; }

    protected _gridSizeY: number;
    get gridSizeY(): number { return this._gridSizeY; }

    protected _initialized: boolean;
    get initialized(): boolean { return this._initialized; }

    protected _generatedGridCellSize: number;
    protected _rows: number;
    protected _cols: number;
    protected _nodes: Array<Array<NavNode | undefined>>;
    get nodes(): ReadonlyArray<ReadonlyArray<NavNode | undefined>> {
        return this._nodes;
    }

    protected _grid: NavArea[][];
    // NavArea[][][]
    //          ^^^^
    //           xy coords condensed into 1 dimension

    private _gridHash: NavArea[];

    protected _navAreas: NavArea[];
    get navAreas(): NavArea[] { return this._navAreas; }

    protected readonly _timingHelper: TimingHelper;

    constructor(map: GameMap) {
        this.map = map;
        this.cellSize = 4;
        this._initialized = false;
        this._rows = 0;
        this._cols = 0;
        this._generatedGridCellSize = -1;
        this._nodes = [];
        this._navAreas = [];
        this._grid = [];
        this._gridCellSize = 30;

        this._minX = 0;
        this._minY = 0;
        this._gridSizeX = 0;
        this._gridSizeY = 0;

        this._timingHelper = new TimingHelper("Nav mesh generation");

        this._gridHash = [];
    }

    protected _generateGrid(): void {
        this._timingHelper.push("Generate grid");
        const cellSize = this.cellSize;

        if (cellSize !== this._generatedGridCellSize) {
            DEBUG: ASSERT(cellSize > 0, `Cell size is smaller or equal to 0 (${cellSize})`);
            const { width, height } = this.map;
            let cols = (width / cellSize) | 0;
            let rows = (height / cellSize) | 0;

            if (width % cellSize !== 0) {
                Logger.warn(`Navmesh grid size doesn't cleanly divide map width (${width} % ${cellSize} ≠ 0)`);
                ++cols;
            }

            if (height % cellSize !== 0) {
                Logger.warn(`Navmesh grid size doesn't cleanly divide map height (${height} % ${cellSize} ≠ 0)`);
                ++rows;
            }

            DEBUG: ASSERT(cols > 0, `Navmesh grid generated a bad number of columns (${cols})`);
            DEBUG: ASSERT(rows > 0, `Navmesh grid generated a bad number of rows (${rows})`);

            this._rows = rows;
            this._cols = cols;

            this._nodes = Array.from(
                { length: cols },
                () => Array.from({ length: rows }, () => undefined)
            );

            this._generatedGridCellSize = cellSize;
        }

        this._timingHelper.pop();
    }

    build(force = false): void {
        if (force) {
            this.discard();
        } else if (this._initialized) {
            Logger.error("NavMesh.build() called when the navmesh is already built");
        }

        this._initialized = true;
        this._timingHelper.start();
        this._generateGrid();
        this.createNavAreasFromNodes(this.sampleWalkableSpaces());
        this._timingHelper.stop();
        this._timingHelper.print();
    }

    private sampleWalkableSpaces(): NavNode[] {
        this._timingHelper.push("Sample walkable spaces");
        Logger.log("Sampling walkable spaces…");

        const { _rows, _cols, cellSize } = this;
        const flat: NavNode[] = [];

        const hitbox = RectangleHitbox.fromRect(cellSize, cellSize);
        for (let x = 0; x < _cols; ++x) {
            hitbox.min.x = x * cellSize;
            hitbox.max.x = (x + 1) * cellSize;

            for (let y = 0; y < _rows; ++y) {
                hitbox.min.y = y * cellSize;
                hitbox.max.y = (y + 1) * cellSize;

                this._timingHelper.push("Test for obstructions");

                let doAdd = true;
                let blocked = false;
                const blockedSet = new Set<Obstacle>();

                this._timingHelper.push("Grid query");
                const objects = this.map.game.grid.intersectsHitbox(hitbox, Layer.Ground);
                this._timingHelper.pop();

                this._timingHelper.push("Inspecting candidates");
                const objCount = objects.length;
                for (let i = 0; i < objCount; ++i) {
                    const object = objects[i];
                    const { isObstacle, isBuilding } = object;

                    if (
                        (isObstacle || isBuilding)
                        && !object.definition.navNodeIgnore
                        && (
                            !isObstacle || (
                                !object.definition.isStair
                                && (!object.definition.isDoor || object.door?.locked)
                                && (!object.definition.isWindow || !object.definition.noCollisionAfterDestroyed)
                            )
                        )
                        && object.collidable
                        && object.hitbox !== undefined
                    ) {
                        let target: Hitbox | undefined;

                        if (isObstacle || isBuilding) {
                            target = object.navMeshHitbox;
                        }

                        if (target === undefined) {
                            if (isObstacle && object.hitbox.type !== HitboxType.Rect) {
                                target = object.hitbox.toRectangle();
                            } else {
                                target = object.hitbox;
                            }
                        }

                        if (target.collidesWith(hitbox)) {
                            // we've collided… generate a blocked node if this element
                            // is breakable (eg. a rock) and abandon generation if it's
                            // not (eg. an oil tank)

                            if (
                                isBuilding
                                || (
                                    isObstacle
                                    && (object.definition.indestructible || object.definition.isWindow)
                                    && !object.definition.isDoor
                                    // as a special case, windows don't generate blocked nodes
                                )
                            ) {
                                doAdd = false;
                                break;
                            } else {
                                blocked = true;
                                blockedSet.add(object);
                            }
                        }
                    }
                }

                this._timingHelper.pop();
                this._timingHelper.pop();
                if (!doAdd) continue;

                this._timingHelper.push("Create node");

                this._timingHelper.push("Get floor type");
                // now we determine if the node is in water
                const isWater = this.isFloorWater(
                    Vec.create((x + 0.5) * cellSize, (y + 0.5) * cellSize),
                    Layer.Ground
                );
                this._timingHelper.pop();

                this._timingHelper.push("Constructor");
                const node = new NavNode(
                    this,
                    Vec.create(x, y),
                    isWater,
                    blocked ? blockedSet : undefined
                );
                this._timingHelper.pop();

                // try to link to upper/left neighbors (lower/right neighbors don't exist yet, but they'll link to us
                // if they get generated)
                const left = x === 0 ? undefined : this._nodes[x - 1][y];
                const up = y === 0 ? undefined : this._nodes[x][y - 1];

                node.to[NavDirType.West] = left;
                if (left !== undefined) {
                    left.to[NavDirType.East] = node;
                }
                if (up !== undefined) {
                    up.to[NavDirType.South] = node;
                }
                node.to[NavDirType.North] = up;

                this._nodes[x][y] = node;
                flat.push(node);
                this._timingHelper.pop();
            }
        }

        this._timingHelper.pop();
        Logger.log(`Created ${flat.length} nav nodes`);
        return flat;
    }

    private isFloorWater(position: Vector, layer: number): boolean {
        const terrain = this.map.terrain;

        const posX = (position.x / terrain.cellSize) | 0;
        const posY = (position.y / terrain.cellSize) | 0;

        const cell = terrain.grid[posX][posY];

        this._timingHelper.push("Looping floors");
        for (const floor of cell.floors) {
            if (floor.layer === layer && floor.hitbox.isPointInside(position)) {
                this._timingHelper.pop();
                return floor.type === FloorNames.Water;
            }
        }
        this._timingHelper.pop();

        this._timingHelper.push("Checking terrain");
        const isInsideMap = this.map.islandHitbox.isPointInside(position);

        // non-ground layers don't have rivers nor ocean, so if we get here, we're in the void
        // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
        if (layer !== Layer.Ground) {
            this._timingHelper.pop();
            return false;
        }

        if (isInsideMap) {
            // rivers need to be clipped inside the map polygon
            this._timingHelper.push("Looping rivers");
            for (const river of cell.rivers) {
                if (river.waterHitbox?.isPointInside(position)) {
                    this._timingHelper.pop();
                    this._timingHelper.pop();
                    return true;
                }
            }
            this._timingHelper.pop();
        }

        this._timingHelper.pop();
        /*
            if no floor was found at this position, then it's the ocean
        */
        return !isInsideMap;
    }

    private createNavAreasFromNodes(nodes: readonly NavNode[]): void {
        this._timingHelper.push("Nav areas");
        Logger.log("Creating nav areas…");

        this._timingHelper.push("Initial sweep");
        let tryWidth = Numeric.min(navAreaMaxSize, this._cols);
        let tryHeight = tryWidth;

        const { _cols, _rows } = this;

        let uncoveredNodes = nodes.length;
        while (uncoveredNodes > 0) {
            for (let x = 0; x < _cols; ++x) {
                const col = this._nodes[x];

                for (let y = 0; y < _rows; ++y) {
                    const node = col[y];

                    if (node === undefined) continue;
                    if (node.area !== undefined) {
                        // skip the rest of this area's nodes
                        y = node.area.nodes[NavCornerType.SouthWest].gridPos.y;
                        continue;
                    }

                    if (this.testArea(node, tryWidth, tryHeight)) {
                        const covered = this.buildArea(node, tryWidth, tryHeight);
                        if (covered < 0) {
                            Logger.error("Data corrupt.");
                            return;
                        }

                        uncoveredNodes -= covered;
                    }
                }
            }

            if (tryWidth >= tryHeight) {
                --tryWidth;
            } else {
                --tryHeight;
            }

            if (tryWidth <= 0 || tryHeight <= 0) {
                break;
            }
        }

        this._timingHelper.pop();
        const navCount = this._navAreas.length;
        Logger.log(`Created ${navCount} nav areas`);

        this.printPreMergeNavAreaStats();

        this._timingHelper.push("Create nav area grid");
        if (navCount === 0) {
            this._allocateGrid(0, 0, 0, 0);
            return;
        }

        let minX = Number.MAX_VALUE;
        let maxX = -Number.MAX_VALUE;
        let minY = Number.MAX_VALUE;
        let maxY = -Number.MAX_VALUE;

        for (const area of this._navAreas) {
            const { lo, hi } = area.getExtent();

            if (lo.x < minX) { minX = lo.x; }
            if (hi.x > maxX) { maxX = hi.x; }
            if (lo.y < minY) { minY = lo.y; }
            if (hi.y > maxY) { maxY = hi.y; }
        }

        this._allocateGrid(minX, maxX, minY, maxY);

        this._timingHelper.pop();

        this.connectGeneratedAreas();
        this.mergeGeneratedAreas();

        for (const area of this._navAreas) {
            this.addNavArea(area);
        }

        this.printPostMergeNavAreaStats();
        this.assignBlockedAreas();

        this._timingHelper.pop();
    }

    private printPreMergeNavAreaStats(): void {
        const navCount = this._navAreas.length;

        if (printPreNavAreaStats && navCount > 0) {
            let sumX = 0;
            let sumY = 0;
            const maxSize = Numeric.min(navAreaMaxSize, this._cols);

            const threeQuarters = maxSize * 0.75;
            const half = maxSize / 2;
            const quarter = maxSize / 4;
            const tenth = maxSize / 10;

            let maxSizeCount = 0;

            let largestWidth = 0;
            let largestHeight = 0;

            let percentile75th = 0;
            let area75th = 0;
            let percentile50th = 0;
            let area50th = 0;
            let percentile25th = 0;
            let area25th = 0;
            let percentile10th = 0;
            let area10th = 0;

            let waterAreas = 0;
            let blockedAreas = 0;

            let oneOnes = 0;

            const mapArea = this.map.width * this.map.height;

            for (let i = 0; i < navCount; ++i) {
                const area = this._navAreas[i];
                const nwCorner = area.nodes[NavCornerType.NorthWest];
                const seCorner = area.nodes[NavCornerType.SouthEast];

                if (area.isWater) ++waterAreas;
                if (area.isBlocked) ++blockedAreas;

                const width = seCorner.gridPos.x - nwCorner.gridPos.x + 1;
                const height = seCorner.gridPos.y - nwCorner.gridPos.y + 1;
                const surfaceArea = width * height * (this.cellSize ** 2);

                if (width > largestWidth) largestWidth = width;
                if (height > largestHeight) largestHeight = height;

                if (width === 1 && height === 1) {
                    ++oneOnes;
                }

                if (width === maxSize || height === maxSize) {
                    ++maxSizeCount;
                }

                if (width >= threeQuarters || height >= threeQuarters) {
                    ++percentile75th;
                    area75th += surfaceArea;
                } else if (width >= half || height >= half) {
                    ++percentile50th;
                    area50th += surfaceArea;
                } else if (width >= quarter || height >= quarter) {
                    ++percentile25th;
                    area25th += surfaceArea;
                } else if (width >= tenth || height >= tenth) {
                    ++percentile10th;
                    area10th += surfaceArea;
                }

                sumX += width;
                sumY += height;
            }

            const yellow = (val: string | number | boolean): string => styleText("yellow", `${val}`);
            const green = (val: string | number | boolean): string => styleText("green", `${val}`);
            const blue = (val: string | number | boolean): string => styleText("blue", `${val}`);
            const red = (val: string | number | boolean): string => styleText("red", `${val}`);

            sumX /= navCount;
            sumY /= navCount;

            Logger.log("---------------- PRE MERGE ----------------");
            Logger.log(`${yellow(navCount)} areas`);
            Logger.log(`- ${blue(waterAreas)} water (${green((100 * waterAreas / navCount).toFixed(2))}%)`);
            Logger.log(`- ${red(blockedAreas)} blocked (${green((100 * blockedAreas / navCount).toFixed(2))}%)`);
            Logger.log(`Average size: ${yellow(sumX.toFixed(2))} x ${yellow(sumY.toFixed(2))}`);
            if (maxSizeCount > 0) {
                Logger.log(`Max size areas: ${maxSizeCount} (${green((100 * maxSizeCount / navCount).toFixed(2))}%)`);
            } else {
                Logger.log(`Largest area: ${yellow(largestWidth)} x ${yellow(largestHeight)}`);
            }
            Logger.log(`Total map area: ${yellow(mapArea)}u²`);

            Logger.log("Nav size statistics");
            console.table({
                interval: {
                    ["10ᵗʰ %ile"]: `[${tenth.toFixed(2)}, ${quarter.toFixed(2)}[`,
                    ["25ᵗʰ %ile"]: `[${quarter.toFixed(2)}, ${half.toFixed(2)}[`,
                    ["50ᵗʰ %ile"]: `[${half.toFixed(2)}, ${threeQuarters.toFixed(2)}[`,
                    ["75ᵗʰ %ile"]: `[${threeQuarters.toFixed(2)}, ${maxSize.toFixed(2)}[`
                },
                count: {
                    ["10ᵗʰ %ile"]: percentile10th,
                    ["25ᵗʰ %ile"]: percentile25th,
                    ["50ᵗʰ %ile"]: percentile50th,
                    ["75ᵗʰ %ile"]: percentile75th
                },
                percent: {
                    ["10ᵗʰ %ile"]: `${(100 * percentile10th / navCount).toFixed(2)}%`,
                    ["25ᵗʰ %ile"]: `${(100 * percentile25th / navCount).toFixed(2)}%`,
                    ["50ᵗʰ %ile"]: `${(100 * percentile50th / navCount).toFixed(2)}%`,
                    ["75ᵗʰ %ile"]: `${(100 * percentile75th / navCount).toFixed(2)}%`
                },
                ["area covered"]: {
                    ["10ᵗʰ %ile"]: `${area10th}u²`,
                    ["25ᵗʰ %ile"]: `${area25th}u²`,
                    ["50ᵗʰ %ile"]: `${area50th}u²`,
                    ["75ᵗʰ %ile"]: `${area75th}u²`
                },
                ["% area"]: {
                    ["10ᵗʰ %ile"]: `${(100 * area10th / mapArea).toFixed(2)}%`,
                    ["25ᵗʰ %ile"]: `${(100 * area25th / mapArea).toFixed(2)}%`,
                    ["50ᵗʰ %ile"]: `${(100 * area50th / mapArea).toFixed(2)}%`,
                    ["75ᵗʰ %ile"]: `${(100 * area75th / mapArea).toFixed(2)}%`
                }
            });

            Logger.log(`1x1 areas: ${yellow(oneOnes)} (${green((100 * oneOnes / navCount).toFixed(2))}%)`);
            Logger.log("-------------------------------------------");
        }
    }

    private printPostMergeNavAreaStats(): void {
        const navCount = this._navAreas.length;

        if (printPostNavAreaStats && navCount > 0) {
            let sumX = 0;
            let sumY = 0;

            let largestWidth = 0;
            let largestHeight = 0;
            let sumArea = 0;

            let aspectRatio = 0;
            let waterAreas = 0;
            let blockedAreas = 0;

            let oneOnes = 0;

            for (let i = 0; i < navCount; ++i) {
                const area = this._navAreas[i];
                const nwCorner = area.nodes[NavCornerType.NorthWest];
                const seCorner = area.nodes[NavCornerType.SouthEast];

                if (area.isWater) ++waterAreas;
                if (area.isBlocked) ++blockedAreas;

                const width = seCorner.gridPos.x - nwCorner.gridPos.x + 1;
                const height = seCorner.gridPos.y - nwCorner.gridPos.y + 1;
                const surfaceArea = width * height * (this.cellSize ** 2);

                if (width > largestWidth) largestWidth = width;
                if (height > largestHeight) largestHeight = height;

                if (width === 1 && height === 1) {
                    ++oneOnes;
                }

                sumArea += surfaceArea;
                sumX += width;
                sumY += height;
                aspectRatio += width / height;
            }

            const yellow = (val: string | number | boolean): string => styleText("yellow", `${val}`);
            const green = (val: string | number | boolean): string => styleText("green", `${val}`);
            const blue = (val: string | number | boolean): string => styleText("blue", `${val}`);
            const red = (val: string | number | boolean): string => styleText("red", `${val}`);

            sumX /= navCount;
            sumY /= navCount;
            sumArea /= navCount;
            aspectRatio /= navCount;

            Logger.log("---------------- POST MERGE ----------------");
            Logger.log(`${yellow(navCount)} areas`);
            Logger.log(`- ${blue(waterAreas)} water (${green((100 * waterAreas / navCount).toFixed(2))}%)`);
            Logger.log(`- ${red(blockedAreas)} blocked (${green((100 * blockedAreas / navCount).toFixed(2))}%)`);
            Logger.log(`Average size: ${yellow(sumX.toFixed(2))} x ${yellow(sumY.toFixed(2))}`);
            Logger.log(`Average aspect ratio: ${yellow(aspectRatio.toFixed(4))}`);
            Logger.log(`Largest area: ${yellow(largestWidth)} x ${yellow(largestHeight)}`);
            Logger.log(`Average surface area: ${yellow(sumArea.toFixed(4))}u²`);
            Logger.log(`1x1 areas: ${yellow(oneOnes)} (${green((100 * oneOnes / navCount).toFixed(2))}%)`);
            Logger.log("--------------------------------------------");
        }
    }

    private connectGeneratedAreas(): void {
        this._timingHelper.push("Connect nav areas");
        Logger.log("Connecting nav areas…");

        let connections = 0;

        for (const area of this._navAreas) {
            const ne = area.nodes[NavCornerType.NorthEast];
            const nw = area.nodes[NavCornerType.NorthWest];
            const se = area.nodes[NavCornerType.SouthEast];
            const sw = area.nodes[NavCornerType.SouthWest];

            const leftGridX = nw.gridPos.x;
            const topGridY = nw.gridPos.y;

            if (topGridY !== 0) {
                const neGridX = ne.gridPos.x;
                for (let x = leftGridX; x <= neGridX; ++x) {
                    const adj = this._nodes[x][topGridY - 1];

                    if (adj?.area === undefined) continue;

                    ++connections;
                    area.connectTo(adj.area, NavDirType.North);
                }
            }

            if (leftGridX !== 0) {
                const swGridY = sw.gridPos.y;
                for (let y = topGridY; y <= swGridY; ++y) {
                    const adj = this._nodes[leftGridX - 1][y];

                    if (adj?.area === undefined) continue;

                    ++connections;
                    area.connectTo(adj.area, NavDirType.West);
                }
            }

            const rightGridX = se.gridPos.x;
            const bottomGridY = se.gridPos.y;

            if (bottomGridY !== this._rows - 1) {
                const neGridX = ne.gridPos.x;
                for (let x = leftGridX; x <= neGridX; ++x) {
                    const adj = this._nodes[x][bottomGridY + 1];

                    if (adj?.area === undefined) continue;

                    ++connections;
                    area.connectTo(adj.area, NavDirType.South);
                }
            }

            if (rightGridX !== this._cols - 1) {
                const swGridY = sw.gridPos.y;
                for (let y = topGridY; y <= swGridY; ++y) {
                    const adj = this._nodes[rightGridX + 1][y];

                    if (adj?.area === undefined) continue;

                    ++connections;
                    area.connectTo(adj.area, NavDirType.East);
                }
            }
        }

        this._timingHelper.pop();
        Logger.log(`Created ${connections} connections`);
    }

    private canMergeAreas(a: NavArea, b: NavArea): boolean {
        return a.isWater === b.isWater
            && a.isBlocked === b.isBlocked
            && (
                a.blockedBy === undefined
                // isBlocked implies blockedBy
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                || identicalSets(a.blockedBy, b.blockedBy!)
            );
    }

    private mergeGeneratedAreas(): void {
        this._timingHelper.push("Merge nav areas");
        Logger.log("Merging generated nav areas…");

        let mergesDone = 0;

        const toCheck = [...this._navAreas].reverse();
        const navCount = this._navAreas.length;

        if (navCount === 0) {
            this._timingHelper.pop();
            Logger.log("No merges to do");
            return;
        }

        do {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            const area = toCheck.pop()!;
            if (area.destroyed) {
                continue;
            }

            let selfNw = area.nodes[NavCornerType.NorthWest];
            let selfNe = area.nodes[NavCornerType.NorthEast];
            let selfSw = area.nodes[NavCornerType.SouthWest];
            let selfSe = area.nodes[NavCornerType.SouthEast];

            const toPush: NavArea[] = [];
            for (const north of area.connect[NavDirType.North]) {
                this._timingHelper.push("Scanning connections");
                const adjArea = north.area;
                if (
                    selfNw !== adjArea.nodes[NavCornerType.SouthWest].to[NavDirType.South]
                    || selfNe !== adjArea.nodes[NavCornerType.SouthEast].to[NavDirType.South]
                    || !this.canMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfNw = area.nodes[NavCornerType.NorthWest] = adjArea.nodes[NavCornerType.NorthWest];
                selfNe = area.nodes[NavCornerType.NorthEast] = adjArea.nodes[NavCornerType.NorthEast];
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                toPush.push(
                    ...area.connect[NavDirType.East].map(v => v.area),
                    ...area.connect[NavDirType.West].map(v => v.area)
                );
                this._timingHelper.pop();
            }

            for (const south of area.connect[NavDirType.South]) {
                this._timingHelper.push("Scanning connections");
                const adjArea = south.area;
                if (
                    selfSw !== adjArea.nodes[NavCornerType.NorthWest].to[NavDirType.North]
                    || selfSe !== adjArea.nodes[NavCornerType.NorthEast].to[NavDirType.North]
                    || !this.canMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfSw = area.nodes[NavCornerType.SouthWest] = adjArea.nodes[NavCornerType.SouthWest];
                selfSe = area.nodes[NavCornerType.SouthEast] = adjArea.nodes[NavCornerType.SouthEast];
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                toPush.push(
                    ...area.connect[NavDirType.East].map(v => v.area),
                    ...area.connect[NavDirType.West].map(v => v.area)
                );
                this._timingHelper.pop();
            }

            for (const west of area.connect[NavDirType.West]) {
                this._timingHelper.push("Scanning connections");
                const adjArea = west.area;
                if (
                    selfNw !== adjArea.nodes[NavCornerType.NorthEast].to[NavDirType.East]
                    || selfSw !== adjArea.nodes[NavCornerType.SouthEast].to[NavDirType.East]
                    || !this.canMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfNw = area.nodes[NavCornerType.NorthWest] = adjArea.nodes[NavCornerType.NorthWest];
                selfSw = area.nodes[NavCornerType.SouthWest] = adjArea.nodes[NavCornerType.SouthWest];
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                toPush.push(
                    ...area.connect[NavDirType.North].map(v => v.area),
                    ...area.connect[NavDirType.South].map(v => v.area)
                );
                this._timingHelper.pop();
            }

            for (const east of area.connect[NavDirType.East]) {
                this._timingHelper.push("Scanning connections");
                const adjArea = east.area;
                if (
                    selfNe !== adjArea.nodes[NavCornerType.NorthWest].to[NavDirType.West]
                    || selfSe !== adjArea.nodes[NavCornerType.SouthWest].to[NavDirType.West]
                    || !this.canMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfNe = area.nodes[NavCornerType.NorthEast] = adjArea.nodes[NavCornerType.NorthEast];
                selfSe = area.nodes[NavCornerType.SouthEast] = adjArea.nodes[NavCornerType.SouthEast];
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                toPush.push(
                    ...area.connect[NavDirType.North].map(v => v.area),
                    ...area.connect[NavDirType.South].map(v => v.area)
                );
                this._timingHelper.pop();
            }

            this._timingHelper.push("Updating check list");
            const push = new Set(toPush.reverse());
            toCheck.push(...push);
            this._timingHelper.pop();
        } while (toCheck.length > 0);

        this._timingHelper.push("Pruning destroyed areas from list");
        this._navAreas = this._navAreas.filter(a => !a.destroyed);
        this._timingHelper.pop();

        this._timingHelper.pop();
        const newCount = this._navAreas.length;
        Logger.log(`Did ${mergesDone} merges, leaving us with ${newCount} areas (${(100 * (newCount - navCount) / navCount).toFixed(2)}%)`);
    }

    private assignBlockedAreas(): void {
        this._timingHelper.push("Assign blocked areas");

        for (const area of this._navAreas) {
            if (area.blockedBy === undefined) continue;

            for (const obstacle of area.blockedBy) {
                obstacle.blockedAreas.add(area);
            }
        }

        this._timingHelper.pop();
    }

    private testArea(node: NavNode, width: number, height: number): boolean {
        this._timingHelper.push("Area test");

        if (width === 1 && height === 1) {
            this._timingHelper.pop();
            return !node.isCovered;
        }

        const { x: gridX, y: gridY } = node.gridPos;

        // only do test for areas which aren't trivially too big
        if (
            gridX + width > this._cols
            || gridY + height > this._rows
            || node.isCovered // not strictly needed but meh
        ) {
            this._timingHelper.pop();
            return false;
        }

        const { isBlocked, isWater, blockedBy } = node;

        let retVal = true;
        loop:
        for (let x = 0; x < width; ++x) {
            const col = this._nodes[x + gridX];

            for (let y = 0; y < height; ++y) {
                const cur = col[y + gridY];

                if (
                    cur === undefined
                    || cur.isCovered
                    || cur.isWater !== isWater
                    || cur.isBlocked !== isBlocked
                    || (
                        cur.blockedBy !== undefined
                        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                        && !identicalSets(cur.blockedBy, blockedBy!)
                    )
                ) {
                    retVal = false;
                    break loop;
                }
            }
        }

        this._timingHelper.pop();
        return retVal;
    }

    private buildArea(node: NavNode, width: number, height: number): number {
        this._timingHelper.push("Area build");
        const gridX = node.gridPos.x;
        const gridY = node.gridPos.y;

        const nwNode = node;
        const neNode = this._nodes[gridX + width - 1][gridY];
        const swNode = this._nodes[gridX][gridY + height - 1];
        const seNode = this._nodes[gridX + width - 1][gridY + height - 1];

        if (nwNode === undefined) { Logger.error("buildArea: nwNode is undefined"); this._timingHelper.pop(); return -1; }
        if (neNode === undefined) { Logger.error("buildArea: neNode is undefined"); this._timingHelper.pop(); return -1; }
        if (swNode === undefined) { Logger.error("buildArea: swNode is undefined"); this._timingHelper.pop(); return -1; }
        if (seNode === undefined) { Logger.error("buildArea: seNode is undefined"); this._timingHelper.pop(); return -1; }

        this._timingHelper.push("NavArea constructor");
        const area = new NavArea(this);
        this._timingHelper.pop();

        this._timingHelper.push("Setting up nav area");
        area.build(nwNode, neNode, seNode, swNode);
        this._timingHelper.pop();

        area.isWater = node.isWater;
        area.isBlocked = node.isBlocked;
        if (area.isBlocked) {
            area.blockedBy = new Set(node.blockedBy);
        }

        for (let x = 0; x < width; ++x) {
            const col = this._nodes[x + gridX];

            for (let y = 0; y < height; ++y) {
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                const node = col[y + gridY]!;

                node.isCovered = true;
                node.area = area;
            }
        }

        this._navAreas.push(area);

        this._timingHelper.pop();
        return width * height;
    }

    private addNavArea(area: NavArea): void {
        if (this._navAreas.length === 0) {
            this._allocateGrid(0, 0, 0, 0);
            return;
        }

        const nw = area.nwCorner;
        const se = area.seCorner;

        const loX = this.worldToGridX(nw.x);
        const loY = this.worldToGridY(nw.y);
        const hiX = this.worldToGridX(se.x);
        const hiY = this.worldToGridY(se.y);

        for (let y = loY; y <= hiY; ++y) {
            const offset = y * this._gridSizeX;
            for (let x = loX; x <= hiX; ++x) {
                this._grid[x + offset].push(area);
            }
        }

        const hashKey = area.id & 0xFF;
        const existing = this._gridHash[hashKey];
        if (existing !== undefined) {
            // add to list in this slot
            area._prevArea = undefined;
            area._nextArea = existing;
            existing._prevArea = area;
        } else {
            // create list in this slot
            area._prevArea = undefined;
            area._nextArea = undefined;
        }
        this._gridHash[hashKey] = area;
    }

    removeNavArea(area: NavArea): void {
        const nw = area.nodes[NavCornerType.NorthWest];
        const se = area.nodes[NavCornerType.SouthEast];

        const loX = this.worldToGridX(nw.position.x);
        const loY = this.worldToGridY(nw.position.y);
        const hiX = this.worldToGridX(se.position.x);
        const hiY = this.worldToGridY(se.position.y);

        for (let y = loY; y <= hiY; ++y) {
            const offset = y * this._gridSizeX;

            for (let x = loX; x <= hiX; ++x) {
                findAndRemove(this._grid[x + offset], area);
            }
        }
    }

    worldToGrid(position: Vector): Vector {
        return Vec.create(this.worldToGridX(position.x), this.worldToGridY(position.y));
    }

    worldToGridX(worldX: number): number {
        return Numeric.clamp(
            ((worldX - this._minX) / this._gridCellSize) | 0,
            0,
            this._gridSizeX - 1
        );
    }

    worldToGridY(worldY: number): number {
        return Numeric.clamp(
            ((worldY - this._minY) / this._gridCellSize) | 0,
            0,
            this._gridSizeY - 1
        );
    }

    collectAreasInRadius(
        pos: Vector,
        radius: number
    ): Set<NavArea> {
        this._timingHelper.push("Collect areas in radius");
        const posX = this.worldToGridX(pos.x);
        const posY = this.worldToGridY(pos.y);
        const shiftLimit = Math.ceil(radius / this._gridCellSize);
        const radSq = radius * radius;

        const endX = posX + shiftLimit;
        const startY = posY - shiftLimit;
        const endY = posY + shiftLimit;

        const gridSizeX = this._gridSizeX;
        const gridSizeY = this._gridSizeY;

        const set = new Set<NavArea>();

        for (let y = startY; y <= endY; ++y) {
            if (y < 0 || y >= gridSizeY) {
                continue;
            }

            const offset = y * gridSizeX;

            for (let x = posX - shiftLimit; x <= endX; ++x) {
                if (x < 0 || x >= gridSizeX) {
                    continue;
                }

                for (const area of this._grid[x + offset]) {
                    if (Geometry.distanceSquared(area.center, pos) <= radSq) {
                        set.add(area);
                    }
                }
            }
        }

        this._timingHelper.pop();
        return set;
    }

    getClosestNavArea(position: Vector): NavArea | undefined {
        DEBUG: ASSERT(this._initialized, "Called NavMesh#getClosestNavArea on an uninitialized navmesh");

        const gridX = this.worldToGridX(position.x);
        const gridY = this.worldToGridY(position.y);

        const areaList = this._grid[gridX + gridY * this._gridSizeX];

        for (const area of areaList) {
            if (area.contains(position)) {
                return area;
            }
        }
    }

    /**
     * Takes a world-space coord, converts it to grid-space,
     * and returns the navareas in said grid square
     */
    areasAtWorldPos(position: Vector): NavArea[] {
        const gridX = this.worldToGridX(position.x);
        const gridY = this.worldToGridY(position.y);

        return this._grid[gridX + gridY * this._gridSizeX];
    }

    areasAtGridPos(gridPos: Vector): NavArea[] {
        return this._grid[gridPos.x + gridPos.y * this._gridSizeX];
    }

    private _allocateGrid(
        minX: number,
        maxX: number,
        minY: number,
        maxY: number
    ): void {
        this._destroyGrid();

        this._minX = minX;
        this._minY = minY;

        this._gridSizeX = (((maxX - minX) / this._gridCellSize) | 0) + 1;
        this._gridSizeY = (((maxY - minY) / this._gridCellSize) | 0) + 1;

        this._grid = Array.from({ length: this._gridSizeX * this._gridSizeY }, () => []);
    }

    private _destroyGrid(): void {
        for (const row of this._grid) {
            for (const area of row) {
                area.destroy();
            }
            row.length = 0;
        }
        this._grid.length = 0;
    }

    discard(): void {
        this._initialized = false;
        for (const row of this._nodes) {
            for (const node of row) {
                node?.destroy();
            }
            row.length = 0;
        }
        this._nodes.length = 0;

        this._gridHash.length = 0;

        this._navAreas.length = 0;
        this._destroyGrid();

        this._generatedGridCellSize = -1;
    }
}
