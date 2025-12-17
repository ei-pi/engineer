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
const navAreaMaxSize = 4;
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

    protected _navGrid: NavArea[][];
    // NavArea[][][]
    //          ^^^^
    //           xy coords condensed into 1 dimension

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
        this._navGrid = [];
        this._gridCellSize = 30;

        this._minX = 0;
        this._minY = 0;
        this._gridSizeX = 0;
        this._gridSizeY = 0;

        this._timingHelper = new TimingHelper("Nav mesh generation");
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

    private sampleWalkableSpaces(): NavNode[] {
        this._timingHelper.push("Sample walkable spaces");
        Logger.log("Sampling walkable spaces…");

        const { _rows, _cols, cellSize } = this;
        const flat: NavNode[] = [];

        const hitbox = RectangleHitbox.fromRect(cellSize, cellSize);
        let lastCol: Array<NavNode | undefined>;

        for (let x = 0; x < _cols; ++x) {
            hitbox.min.x = x * cellSize;
            hitbox.max.x = (x + 1) * cellSize;
            const col = this._nodes[x];
            let lastNode: NavNode | undefined;

            for (let y = 0; y < _rows; ++y) {
                hitbox.min.y = y * cellSize;
                hitbox.max.y = (y + 1) * cellSize;

                this._timingHelper.push("Test for obstructions");

                let dontAdd = false;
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
                                dontAdd = true;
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
                if (dontAdd) {
                    lastNode = undefined;
                    continue;
                }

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

                if (x > 0) {
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    DEBUG: ASSERT(lastCol! !== undefined);

                    const left: NavNode | undefined = lastCol[y];
                    node.to[NavDirType.West] = left;
                    if (left !== undefined) {
                        DEBUG: ASSERT(left.gridPos.x === x - 1);
                        left.to[NavDirType.East] = node;
                    }
                }

                if (y > 0) {
                    const up = lastNode;
                    if (up !== undefined) {
                        DEBUG: ASSERT(up.gridPos.y === y - 1);
                        up.to[NavDirType.South] = node;
                    }
                    node.to[NavDirType.North] = up;
                }

                col[y] = node;
                flat.push(node);
                this._timingHelper.pop();

                lastNode = node;
            }

            lastCol = col;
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

        const added = new Set<NavArea>();

        for (const area of this._navAreas) {
            const [nw, , se] = area.nodes;

            const leftGridX = nw.gridPos.x;
            const topGridY = nw.gridPos.y;
            const rightGridX = se.gridPos.x;
            const bottomGridY = se.gridPos.y;

            if (topGridY !== 0) {
                added.clear();
                for (let x = leftGridX; x <= rightGridX; ++x) {
                    const adjArea = this._nodes[x][topGridY - 1]?.area;

                    if (
                        adjArea === undefined
                        || added.has(adjArea)
                    ) continue;

                    ++connections;
                    area.connectTo(adjArea, NavDirType.North);
                    added.add(adjArea);
                }
            }

            if (leftGridX !== 0) {
                const col = this._nodes[leftGridX - 1];
                added.clear();
                for (let y = topGridY; y <= bottomGridY; ++y) {
                    const adjArea = col[y]?.area;

                    if (
                        adjArea === undefined
                        || added.has(adjArea)
                    ) continue;

                    ++connections;
                    area.connectTo(adjArea, NavDirType.West);
                    added.add(adjArea);
                }
            }

            if (bottomGridY !== this._rows - 1) {
                added.clear();
                for (let x = leftGridX; x <= rightGridX; ++x) {
                    const adjArea = this._nodes[x][bottomGridY + 1]?.area;

                    if (
                        adjArea === undefined
                        || added.has(adjArea)
                    ) continue;

                    ++connections;
                    area.connectTo(adjArea, NavDirType.South);
                    added.add(adjArea);
                }
            }

            if (rightGridX !== this._cols - 1) {
                const col = this._nodes[rightGridX + 1];
                added.clear();
                for (let y = topGridY; y <= bottomGridY; ++y) {
                    const adjArea = col[y]?.area;

                    if (
                        adjArea === undefined
                        || added.has(adjArea)
                    ) continue;

                    ++connections;
                    area.connectTo(adjArea, NavDirType.East);
                    added.add(adjArea);
                }
            }
        }

        this._timingHelper.pop();
        Logger.log(`Created ${connections} connections`);
    }

    private cannotMergeAreas(a: NavArea, b: NavArea): boolean {
        return a.isWater !== b.isWater
            || a.isBlocked !== b.isBlocked
            || (
                a.blockedBy !== undefined
                // isBlocked implies blockedBy
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                && !identicalSets(a.blockedBy, b.blockedBy!)
            );
    }

    private mergeGeneratedAreas(): void {
        this._timingHelper.push("Merge nav areas");
        Logger.log("Merging generated nav areas…");

        const navCount = this._navAreas.length;
        if (navCount === 0) {
            this._timingHelper.pop();
            Logger.log("No merges to do");
            return;
        }

        let mergesDone = 0;

        const toCheck = [...this._navAreas].reverse();
        const toPush: NavArea[] = [];
        const push = new Set<NavArea>();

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

            const north = area.connect[NavDirType.North];
            for (let i = 0; i < north.length; ++i) {
                this._timingHelper.push("Scanning connections");
                const adj = north[i];
                const adjArea = adj.area;
                if (
                    selfNw !== adjArea.nodes[NavCornerType.SouthWest].to[NavDirType.South]
                    || selfNe !== adjArea.nodes[NavCornerType.SouthEast].to[NavDirType.South]
                    || this.cannotMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfNw = area.nodes[NavCornerType.NorthWest] = adjArea.nodes[NavCornerType.NorthWest];
                selfNe = area.nodes[NavCornerType.NorthEast] = adjArea.nodes[NavCornerType.NorthEast];
                --i;
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                for (const { area: adj } of area.connect[NavDirType.East]) {
                    toPush.push(adj);
                }
                for (const { area: adj } of area.connect[NavDirType.West]) {
                    toPush.push(adj);
                }
                this._timingHelper.pop();
            }

            const east = area.connect[NavDirType.East];
            for (let i = 0; i < east.length; ++i) {
                this._timingHelper.push("Scanning connections");
                const adj = east[i];
                const adjArea = adj.area;
                if (
                    selfNe !== adjArea.nodes[NavCornerType.NorthWest].to[NavDirType.West]
                    || selfSe !== adjArea.nodes[NavCornerType.SouthWest].to[NavDirType.West]
                    || this.cannotMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfNe = area.nodes[NavCornerType.NorthEast] = adjArea.nodes[NavCornerType.NorthEast];
                selfSe = area.nodes[NavCornerType.SouthEast] = adjArea.nodes[NavCornerType.SouthEast];
                --i;
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                for (const { area: adj } of area.connect[NavDirType.North]) {
                    toPush.push(adj);
                }
                for (const { area: adj } of area.connect[NavDirType.South]) {
                    toPush.push(adj);
                }
                this._timingHelper.pop();
            }

            const south = area.connect[NavDirType.South];
            for (let i = 0; i < south.length; ++i) {
                this._timingHelper.push("Scanning connections");
                const adj = south[i];
                const adjArea = adj.area;
                if (
                    selfSw !== adjArea.nodes[NavCornerType.NorthWest].to[NavDirType.North]
                    || selfSe !== adjArea.nodes[NavCornerType.NorthEast].to[NavDirType.North]
                    || this.cannotMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfSw = area.nodes[NavCornerType.SouthWest] = adjArea.nodes[NavCornerType.SouthWest];
                selfSe = area.nodes[NavCornerType.SouthEast] = adjArea.nodes[NavCornerType.SouthEast];
                --i;
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                for (const { area: adj } of area.connect[NavDirType.East]) {
                    toPush.push(adj);
                }
                for (const { area: adj } of area.connect[NavDirType.West]) {
                    toPush.push(adj);
                }
                this._timingHelper.pop();
            }

            const west = area.connect[NavDirType.West];
            for (let i = 0; i < west.length; ++i) {
                this._timingHelper.push("Scanning connections");
                const adj = west[i];
                const adjArea = adj.area;
                if (
                    selfNw !== adjArea.nodes[NavCornerType.NorthEast].to[NavDirType.East]
                    || selfSw !== adjArea.nodes[NavCornerType.SouthEast].to[NavDirType.East]
                    || this.cannotMergeAreas(area, adjArea)
                ) {
                    this._timingHelper.pop();
                    continue;
                }

                selfNw = area.nodes[NavCornerType.NorthWest] = adjArea.nodes[NavCornerType.NorthWest];
                selfSw = area.nodes[NavCornerType.SouthWest] = adjArea.nodes[NavCornerType.SouthWest];
                --i;
                ++mergesDone;

                this._timingHelper.pop();

                this._timingHelper.push("Finish merge");
                area.finishMerge(adjArea, this._timingHelper);
                this._timingHelper.pop();

                this._timingHelper.push("Updating merge list");
                for (const { area: adj } of area.connect[NavDirType.North]) {
                    toPush.push(adj);
                }
                for (const { area: adj } of area.connect[NavDirType.South]) {
                    toPush.push(adj);
                }
                this._timingHelper.pop();
            }

            this._timingHelper.push("Updating check list");
            toPush.reverse();
            for (const target of toPush) {
                push.add(target);
            }

            for (const target of push) {
                toCheck.push(target);
            }

            push.clear();
            toPush.length = 0;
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

        DEBUG: ASSERT(nwNode !== undefined, "buildArea: nwNode is undefined");
        DEBUG: ASSERT(neNode !== undefined, "buildArea: neNode is undefined");
        DEBUG: ASSERT(swNode !== undefined, "buildArea: swNode is undefined");
        DEBUG: ASSERT(seNode !== undefined, "buildArea: seNode is undefined");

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
                const node = col[y + gridY];
                DEBUG: ASSERT(node !== undefined);

                node.isCovered = true;
                node.area = area;
            }
        }

        this._navAreas.push(area);

        this._timingHelper.pop();
        return width * height;
    }

    private addNavArea(area: NavArea): void {
        const nw = area.nwCorner;
        const se = area.seCorner;

        const loX = this.worldToGridX(nw.x);
        const loY = this.worldToGridY(nw.y);
        const hiX = this.worldToGridX(se.x);
        const hiY = this.worldToGridY(se.y);

        for (let y = loY; y <= hiY; ++y) {
            const offset = y * this._gridSizeX;
            const stopX = hiX + offset;

            for (let i = loX + offset; i <= stopX; ++i) {
                this._navGrid[i].push(area);
            }
        }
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
                findAndRemove(this._navGrid[x + offset], area);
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

        const gridSizeX = this._gridSizeX;
        const gridSizeY = this._gridSizeY;

        const startX = Numeric.max(posX - shiftLimit, 0);
        const endX = Numeric.min(posX + shiftLimit, gridSizeX);
        const startY = Numeric.max(posY - shiftLimit, 0);
        const endY = Numeric.min(posY + shiftLimit, gridSizeY);

        const set = new Set<NavArea>();

        for (let y = startY; y <= endY; ++y) {
            const offset = y * gridSizeX;
            const stopX = endX + offset;

            for (let i = startX + offset; i <= stopX; ++i) {
                for (const area of this._navGrid[i]) {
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

        for (const area of this.areasAtWorldPos(position)) {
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

        return this._navGrid[gridX + gridY * this._gridSizeX];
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

        this._navGrid = Array.from({ length: this._gridSizeX * this._gridSizeY }, () => []);
    }

    private _destroyGrid(): void {
        for (const row of this._navGrid) {
            row.length = 0;
        }
        this._navGrid.length = 0;
    }

    discard(): void {
        this._initialized = false;

        for (const area of this._navAreas) {
            area.destroy();
        }
        this._navAreas.length = 0;

        for (const row of this._nodes) {
            for (const node of row) {
                node?.destroy();
            }
            row.length = 0;
        }
        this._nodes.length = 0;

        this._navAreas.length = 0;
        this._destroyGrid();

        this._generatedGridCellSize = -1;
    }
}
