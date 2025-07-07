import { Vec, type Vector } from "@common/utils/vector";
import type { Obstacle } from "../objects/obstacle";
import { ASSERT } from "./debug";
import { makeNavDirMap, NavDirType, oppositeDirection, type NavDirMap } from "./direction";
import type { NavArea } from "./navArea";
import type { NavMesh } from "./navMesh";

/**
 * Represents a small square area. These nodes are the basis of the navigation system,
 * from which nav areas are built
 */
export class NavNode {
    /**
     * The nav mesh this node belongs to
     */
    readonly parent: NavMesh;

    /**
     * Whether this node is a "water" node. Water nodes have a higher
     * associated cost for traversal
     */
    isWater: boolean;
    /**
     * Whether this node is "blocked" by a destroyable obstacle. A node
     * becomes "blocked" if a destroyable obstacle is within its surface area.
     *
     * While blocked, it cannot be used for pathfinding—however, if the obstacle
     * dies, the node re-evaluates whether it is blocked or not, thus potentially
     * becoming available for pathfinding
     */
    isBlocked: boolean;

    /**
     * Obstacles which are blocking this nav node. Nav areas made up of blocked
     * nodes will only group blocked nodes which share the same set
     */
    blockedBy: Set<Obstacle> | undefined;

    /**
     * This node's position (top-left corner)
     */
    position: Vector;

    /**
     * This node's position in the grid of nodes. Scaled version of `position`
     */
    gridPos: Vector;

    /**
     * Used for nav area generation. Whether this nav node has been incorporated in
     * a nav area
     */
    isCovered = false;

    /**
     * A map of directions and the nav nodes in those directions (or `undefined` if none exist).
     * Connections are not necessarily (but are usually) symmetric—that is to say, for some given
     * node `n` and direction `dir`, while it's usually true that `this.to[dir] === n` implies
     * `n.to[oppositeDir(dir)] === this`, this is not a guarantee or even a requirement.
     */
    readonly to: NavDirMap<NavNode | undefined>;

    /**
     * The nav area this node may belong to. Unless you're reading this property during navmesh
     * generation, it shouldn't be `undefined`
     */
    area: NavArea | undefined;

    constructor(parent: NavMesh, gridPos: Vector, isWater = false, blockedSet?: Set<Obstacle>) {
        this.parent = parent;
        this.gridPos = gridPos;
        this.position = Vec.scale(gridPos, this.parent.cellSize);
        this.isWater = isWater;
        const isBlocked = blockedSet !== undefined;
        this.isBlocked = isBlocked;

        if (isBlocked) {
            this.blockedBy = blockedSet;
        }

        this.area = undefined;

        this.to = makeNavDirMap(() => undefined);
    }

    /**
     * Connect this node to the given node in the given direction. Remember that connections
     * are one-directional by default. If you want to make it bi-directional, add a second call
     * in the other direction.
     * @param dir The direction from this node to the other node
     * @param node The node in question. `undefined` severs the connection to an existing node
     */
    connectTo(dir: NavDirType, node?: NavNode): void {
        ASSERT(dir !== NavDirType.NumDirections);

        this.to[dir] = node;
    }

    /**
     * Whether there exists a bi-directional link in the given direction
     * @param dir The direction to test
     * @returns Whether there exists a node `n` such that `this.to[dir] === n` and
     * `n.to[oppositeDir(dir)] === this`
     */
    isBiLinked(dir: NavDirType): boolean {
        ASSERT(dir !== NavDirType.NumDirections);

        return this.to[dir] !== undefined && this.to[dir].to[oppositeDirection(dir)] === this;
    }

    /**
     * Gets the node connected to us in the given direction
     * @param dir The direction
     * @returns The node, if any
     */
    getConnectedNode(dir: NavDirType): NavNode | undefined {
        ASSERT(dir !== NavDirType.NumDirections);

        return this.to[dir];
    }

    /**
     * Returns `true` if this is the north-west corner of a 2x2 square of bi-linked nodes
     */
    isClosedCell(): boolean {
        const east = this.to[NavDirType.East];
        const south = this.to[NavDirType.South];

        /* eslint-disable @typescript-eslint/no-non-null-assertion */
        return this.isBiLinked(NavDirType.South)
            && this.isBiLinked(NavDirType.East)
            && east!.isBiLinked(NavDirType.South)
            && south!.isBiLinked(NavDirType.East)
            && east!.to[NavDirType.South] === south!.to[NavDirType.East];
        /* eslint-enable @typescript-eslint/no-non-null-assertion */
    }

    destroy(): void {
        // @ts-expect-error destructor
        this.position = undefined;
        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            if (this.isBiLinked(dir)) {
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                this.to[dir]!.to[oppositeDirection(dir)] = undefined;
            }
            this.to[dir] = undefined;
        }
        this.area = undefined;
        this.blockedBy?.clear();
        (this.to as unknown as Array<NavNode | undefined>).length = 0;
    }
}
