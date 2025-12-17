import { Vec, type Vector } from "@common/utils/vector";
import type { Obstacle } from "../objects/obstacle";
import { ASSERT } from "../utils/debug";
import { NavDirType, type NavDirMap } from "./direction";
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

    private _destroyed = false;
    get destroyed(): boolean { return this._destroyed; }

    constructor(
        parent: NavMesh,
        gridPos: Vector,
        isWater = false,
        blockedSet: Set<Obstacle> | undefined = undefined
    ) {
        this.parent = parent;
        this.gridPos = gridPos;
        this.position = Vec.scale(gridPos, this.parent.cellSize);
        this.isWater = isWater;

        if (blockedSet !== undefined) {
            this.isBlocked = true;
            this.blockedBy = blockedSet;
        } else {
            this.isBlocked = false;
        }

        this.area = undefined;

        this.to = [undefined, undefined, undefined, undefined] as NavDirMap<NavNode | undefined>;
    }

    /**
     * Connect this node to the given node in the given direction. Remember that connections
     * are one-directional by default. If you want to make it bi-directional, add a second call
     * in the other direction.
     * @param dir The direction from this node to the other node
     * @param node The node in question. `undefined` severs the connection to an existing node
     */
    connectTo(dir: NavDirType, node?: NavNode): void {
        DEBUG: ASSERT(dir !== NavDirType.NumDirections, "Node#connectTo: Cannot connect using direction 'NavDirType.NumDirections'");

        this.to[dir] = node;
    }

    toString(): string {
        return `Node(${this.gridPos.x}, ${this.gridPos.y})`;
    }

    destroy(): void {
        this._destroyed = true;
        // @ts-expect-error destructor
        this.position = undefined;
        for (
            let dir: NavDirType = 0, opp: NavDirType = 2;
            dir < NavDirType.NumDirections;
            ++dir, ++opp, opp &= 3
        ) {
            const con = this.to[dir];
            if (con?.to[opp] === this) {
                con.to[opp] = undefined;
            }
            this.to[dir] = undefined;
        }
        this.area = undefined;
        this.blockedBy?.clear();
        this.blockedBy = undefined;
        (this.to as unknown as Array<NavNode | undefined>).length = 0;
    }
}
