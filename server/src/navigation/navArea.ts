import { IntervalTimer } from "@bot/util/intervalTimer";
import { Geometry, Numeric } from "@common/utils/math";
import { findAndRemove } from "@common/utils/misc";
import { randomFloat } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { Obstacle } from "../objects/obstacle";
import type { Player } from "../objects/player";
import { ASSERT } from "../utils/debug";
import type { TimingHelper } from "../utils/timingHelper";
import { NavCornerType, NavDirType, NavTraverseType, oppositeDirection, type NavCornerMap, type NavDirMap } from "./direction";
import { Extent } from "./extent";
import type { NavMesh } from "./navMesh";
import type { NavNode } from "./navNode";
import type { BHeapPriorityQueue } from "./pathfind";
import { Logger } from "@common/utils/logging";

/**
 * Used to refer to areas' connections
 */
export class NavConnect {
    /**
     * The {@link NavArea}; not owned
     */
    area: NavArea;

    /**
     * The length of the connection
     */
    length: number;

    constructor(area: NavArea, length: number) {
        this.area = area;
        this.length = length;
    }

    equals(other: NavConnect): boolean {
        return this.area === other.area;
    }

    destroy(): void {
        // @ts-expect-error destructor
        this.area = undefined;
    }
}

/**
 * A rectangular collection of {@link NavNode}s. Nav areas are the things
 * through which actors navigate, and make up the nav mesh. An area's nodes
 * must all have the same attributes—in other words, there can never be an
 * area where—for example—some nodes are in water and others aren't.
 */
export class NavArea {
    protected _nwCorner: Vector;
    /**
     * The position of this area's top-left node
     */
    get nwCorner(): Vector { return this._nwCorner; }

    protected _seCorner: Vector;
    /**
     * The position of this area's bottom-right node.
     *
     * **WARNING**: Because this is the position of a node,
     * the value of this attribute is the coordinate of the _top-left_
     * corner of this area's _bottom-right_ node.
     */
    // TODO review if we really want this to be the top-left of south-east
    get seCorner(): Vector { return this._seCorner; }

    protected _center: Vector;
    get center(): Vector { return this._center; }

    protected _parentHow: NavTraverseType;
    getParentHow(): NavTraverseType { return this._parentHow; }

    protected _parent: NavArea | undefined;

    getParent(): NavArea | undefined { return this._parent; }
    setParent(parent?: NavArea, parentHow = NavTraverseType.NumTraverseTypes): void {
        this._parent = parent;
        this._parentHow = parentHow;
    }

    protected readonly _combatTimer: IntervalTimer;
    onCombat(): void {
        this._combatIntensity = Numeric.min(
            this._combatIntensity + 0.05,
            1
        );

        this._combatTimer.start();
    }

    isInCombat(): boolean { return this.getCombatIntensity() > 0.01; }

    protected _combatIntensity: number;
    getCombatIntensity(): number {
        if (!this._combatTimer.hasStarted()) {
            return 0;
        }

        return Numeric.max(
            0,
            this._combatIntensity - 0.025 * this._combatTimer.getElapsedTime() / 1e3
        );
    }

    readonly navMesh: NavMesh;

    // ----------------
    // A* stuff
    private static _masterMarker = 0;
    static makeNewMarker(): void {
        ++NavArea._masterMarker;

        // replace with this if, for some reason, the master marker reaches 2^53
        // if (NavArea._masterMarker++ === Number.MAX_SAFE_INTEGER) {
        //     NavArea._masterMarker = 0;
        // }
    }

    protected _marker = -1;
    mark(): void { this._marker = NavArea._masterMarker; }
    isMarked(): boolean { return this._marker === NavArea._masterMarker; }

    protected _openMarker = -1;
    isOpen(): boolean { return this._openMarker === NavArea._masterMarker; }
    /**
     * No, this is not equal to `!this.isOpen()`. The difference is that this method
     * ensures the current area is part of the "current search"
     *
     * `!this.isOpen()` would return `true` both for a node that hasn't even been
     * hit by the current search and for a node that has been searched, but truly is closed.
     */
    isClosed(): boolean { return this._marker === NavArea._masterMarker && this._openMarker !== NavArea._masterMarker; }

    private static readonly ABSENT = -1;
    /**
     * Position in binary heap representation of the priority queue used for A*
     */
    protected _selfIdx = NavArea.ABSENT;

    static destroyQueue(queue: BHeapPriorityQueue<NavArea>): void {
        for (const ele of queue) {
            ele._selfIdx = NavArea.ABSENT;
        }
        queue.length = 0;
    }

    static popHeadFromQueue(queue: BHeapPriorityQueue<NavArea>): NavArea {
        const head = queue[0];

        DEBUG: ASSERT(head !== undefined, "Asked to pop the head of an empty queue");
        const length = queue.length;
        if (length === 1) {
            queue.length = 0;
        } else {
            queue[0] = queue[length - 1];
            queue[0]._selfIdx = 0;
            queue.pop();
            NavArea.downheap(queue, 0);
        }

        head._openMarker = NavArea.ABSENT;
        head._selfIdx = NavArea.ABSENT;
        return head;
    }

    static popTailFromQueue(queue: BHeapPriorityQueue<NavArea>): NavArea {
        const tail = queue.pop();

        DEBUG: ASSERT(tail !== undefined, "Asked to pop tail of an empty queue");
        tail._openMarker = NavArea.ABSENT;
        tail._selfIdx = this.ABSENT;
        return tail;
    }

    addToQueue(queue: BHeapPriorityQueue<NavArea>): void {
        if (this.isOpen()) return;

        DEBUG: {
            if (this._selfIdx !== NavArea.ABSENT) {
                const onThisQueue = queue.findIndex(a => a === this);
                ASSERT(false, `${this.id}: Already in a queue (${this._selfIdx}) ${onThisQueue !== -1 ? `(this one, idx ${onThisQueue})` : "(not this one)"}`);
            }
        }

        this._openMarker = NavArea._masterMarker;
        const idx = queue.length;
        queue.push(this);
        this._selfIdx = idx;
        NavArea.upheap(queue, idx);
    }

    updateOnQueue(queue: BHeapPriorityQueue<NavArea>): void {
        DEBUG: ASSERT(queue[this._selfIdx] === this, `Updating a node ${this.id} which is not at its declared position (index ${this._selfIdx} has node ${queue[this._selfIdx].id})`);

        NavArea.upheap(queue, this._selfIdx);
    }

    private static upheap(queue: BHeapPriorityQueue<NavArea>, idx: number): void {
        if (idx === 0) {
            return;
        }

        let parent = ((idx - 1) / 2) | 0;

        while (queue[parent].totalCost > queue[idx].totalCost) {
            [queue[parent], queue[idx]] = [queue[idx], queue[parent]];
            queue[idx]._selfIdx = idx;
            queue[parent]._selfIdx = parent;

            if (parent === 0) {
                return;
            }

            idx = parent;
            parent = ((idx - 1) / 2) | 0;
        }
    }

    private static downheap(queue: BHeapPriorityQueue<NavArea>, idx: number): void {
        const lhs = 2 * idx + 1;
        const rhs = 2 * idx + 2;
        let smallest = idx;
        const length = queue.length;

        if (
            lhs < length
            && queue[lhs].totalCost < queue[smallest].totalCost
        ) {
            smallest = lhs;
        }

        if (
            rhs < length
            && queue[rhs].totalCost < queue[smallest].totalCost
        ) {
            smallest = rhs;
        }

        if (smallest === idx) {
            return;
        }

        [queue[idx], queue[smallest]] = [queue[smallest], queue[idx]];
        queue[idx]._selfIdx = idx;
        queue[smallest]._selfIdx = smallest;
        NavArea.downheap(queue, smallest);
    }

    totalCost = 0;
    costSoFar = 0;
    pathLengthSoFar = 0;
    // ----------------

    /**
     * Whether this nav area is in water. If this is true, then all of this
     * area's nodes are also in water
     */
    isWater = false;
    /**
     * Whether this nav area is "blocked". If this is true, then all of this
     * area's nodes are also "blocked" (and the definition of "blocked" is
     * the same as for nodes—consult {@link NavNode["isBlocked"]})
     */
    isBlocked = false;

    /**
     * Obstacles which are blocking this nav area. "Blocked" nav areas can
     * only be constructed from nodes who "blockedBy" sets are all the same
     */
    blockedBy: Set<Obstacle> | undefined;

    protected _built = false;
    /**
     * Whether {@link build()} has been called. Nav areas should not be used
     * if this flag is false
     */
    get built(): boolean { return this._built; }
    /**
     * The nodes at the four corners of this area
     */
    readonly nodes: NavCornerMap<NavNode>;

    /**
     * Static counter for making unique ids
     */
    private static _nextId = 0;

    /**
     * This nav area's unique id
     */
    readonly id: number;

    /**
     * A list of bidirectional connections. Each direction is an array of
     * {@link NavConnect} objects representing an outgoing connection to
     * another node.
    */
    readonly connect: NavDirMap<NavConnect[]>;

    /**
     * Whether this area's destructor has been called. Do not use a destroyed
     * nav area _at all_! Most of its fields will be `undefined` or otherwise
     * gibberish
     */
    private _destroyed = false;
    get destroyed(): boolean { return this._destroyed; }

    playerCount = 0;

    // #region Events
    onEnter(who: Player, justLeft?: NavArea): void { /* does nothing by default */ }
    onExit(who: Player, justEntered?: NavArea): void { /* does nothing by default */ }
    // #endregion

    constructor(navMesh: NavMesh) {
        this.navMesh = navMesh;

        this.id = NavArea._nextId++;
        this._parent = undefined;
        this._parentHow = NavTraverseType.NumTraverseTypes;
        this.nodes = [undefined, undefined, undefined, undefined] as unknown as NavCornerMap<NavNode>;
        this.connect = [[], [], [], []] as unknown as NavDirMap<NavConnect[]>;
        this._center = Vec.create(0, 0);
        this._nwCorner = Vec.create(0, 0);
        this._seCorner = Vec.create(0, 0);
        this.blockedBy = undefined;

        this._combatTimer = new IntervalTimer(navMesh.map.game);
        this._combatIntensity = 0;
    }

    /**
     * Assign this area's corners. It's the caller's responsibility to ensure
     * that the four given nodes are actually laid out correctly w.r.t. each other
     */
    build(
        nw: NavNode,
        ne: NavNode,
        se: NavNode,
        sw: NavNode
    ): void {
        this._built = true;
        this._nwCorner = nw.position;
        this._seCorner = Vec.addInPlace(Vec.create(this.navMesh.cellSize, this.navMesh.cellSize), se.position);

        DEBUG: {
            ASSERT(nw.position.x <= ne.position.x, `NW > NE (${nw.position.x} > ${ne.position.x}, with ${nw.toString()} and ${ne.toString()})`);
            ASSERT(sw.position.x <= se.position.x, `SW > SE (${sw.position.x} > ${se.position.x}, with ${sw.toString()} and ${se.toString()})`);
            ASSERT(nw.position.y <= sw.position.y, `NW > SW (${nw.position.y} > ${sw.position.y}, with ${nw.toString()} and ${sw.toString()})`);
            ASSERT(ne.position.y <= se.position.y, `NE > SE (${ne.position.y} > ${se.position.y}, with ${ne.toString()} and ${se.toString()})`);

            ASSERT(nw.position.y === ne.position.y, `NW ≠ NE (${nw.position.y} ≠ ${ne.position.y}, with ${nw.toString()} and ${ne.toString()})`);
            ASSERT(sw.position.y === se.position.y, `SW ≠ SE (${sw.position.y} ≠ ${se.position.y}, with ${sw.toString()} and ${se.toString()})`);
            ASSERT(nw.position.x === sw.position.x, `NW ≠ SW (${nw.position.x} ≠ ${sw.position.x}, with ${nw.toString()} and ${sw.toString()})`);
            ASSERT(ne.position.x === se.position.x, `NE ≠ SE (${ne.position.x} ≠ ${se.position.x}, with ${ne.toString()} and ${se.toString()})`);
        }

        this._center.x = (this._nwCorner.x + this._seCorner.x) / 2;
        this._center.y = (this._nwCorner.y + this._seCorner.y) / 2;

        this.nodes[NavCornerType.NorthWest] = nw;
        this.nodes[NavCornerType.NorthEast] = ne;
        this.nodes[NavCornerType.SouthEast] = se;
        this.nodes[NavCornerType.SouthWest] = sw;
    }

    removeBlocker(who: Obstacle): void {
        DEBUG: ASSERT(this.blockedBy !== undefined, `removeBlocker called (id: ${who.id}, '${who.definition.name}'), but this area wasn't blocked by anything`);

        this.blockedBy.delete(who);
        const unblock = this.blockedBy.size === 0;

        // step through our nodes to remove the blocker
        const nw = this.nodes[NavCornerType.NorthWest];
        const se = this.nodes[NavCornerType.SouthEast];

        DEBUG: ASSERT(nw !== undefined, "Navarea's north-west node is 'undefined'");
        DEBUG: ASSERT(se !== undefined, "Navarea's south-east node is 'undefined'");

        const rightGridX = se.gridPos.x;
        const bottomGridY = se.gridPos.y;

        const nodes = this.navMesh.nodes;
        for (let x = nw.gridPos.x; x <= rightGridX; ++x) {
            const col = nodes[x];

            for (let y = nw.gridPos.y; y <= bottomGridY; ++y) {
                const node = col[y];

                DEBUG: ASSERT(
                    node !== undefined,
                    `removeBlocker (id: ${who.id}, '${who.definition.name}'): Found 'undefined' node while traversing this area`
                );
                DEBUG: ASSERT(
                    node.blockedBy !== undefined,
                    `removeBlocker (id: ${who.id}, '${who.definition.name}'): Found unblocked node while traversing this area`
                );
                node.blockedBy.delete(who);

                DEBUG: ASSERT(
                    node.blockedBy.size === this.blockedBy.size,
                    `removeBlocker (id: ${who.id}, '${who.definition.name}'): Blocked set mismatch between node & area (${node.blockedBy.size} ≠ ${this.blockedBy.size})`
                );
                if (unblock) {
                    node.blockedBy = undefined;
                    node.isBlocked = false;
                }
            }
        }

        if (unblock) {
            this.blockedBy = undefined;
            this.isBlocked = false;
        }
    }

    /**
     * @param out Optional output parameter. If omitted, a new
     *            `Vector` is created
     */
    getClosestPointOnArea(pos: Vector, out = Vec.create(0, 0)): Vector {
        out.x = Numeric.clamp(pos.x, this._nwCorner.x, this._seCorner.x);
        out.y = Numeric.clamp(pos.y, this._nwCorner.y, this._seCorner.y);

        return out;
    }

    /**
     * Add an outgoing connection from this area to `area` in
     * the given direction. It is the caller's responsibility
     * to ensure that the nav areas are actually connected in
     * the given direction
     * @param area The area to connect to. That area will receive an
     *             entry to its `incomingConnections`
     * @param dir The direction from this node to the other node
     */
    connectTo(area: NavArea, dir: NavDirType): void {
        DEBUG: ASSERT(this !== area, `Trying to connect area ${area.id} to itself`);
        DEBUG: ASSERT(dir !== NavDirType.NumDirections, `Invalid connection direction (for area ${this.id} <-> ${area.id})`);
        DEBUG: ASSERT(this._built, `Area ${this.id} (us) is not built (for area ${this.id} <-> ${area.id})`);
        DEBUG: ASSERT(area._built, `Area ${area.id} (them) is not built (for area ${this.id} <-> ${area.id})`);

        const connections = this.connect[dir];
        const opposite = oppositeDirection(dir);
        if (this.isConnected(area, dir)) {
            DEBUG: ASSERT(area.isConnected(this, opposite), `One-way connection between areas ${this.id} and ${area.id}`);
            return;
        }

        const dist = Geometry.distance(area._center, this._center);
        const con = new NavConnect(area, dist);
        connections.push(con);
        area.connect[opposite].push(new NavConnect(this, dist));
    }

    collectAdjacentAreas(max = Infinity): AdjInfo[] {
        // really?
        if (max <= 0) return [];

        const res: AdjInfo[] = [];

        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            for (const con of this.connect[dir]) {
                res.push(
                    new AdjInfo(
                        con.area,
                        dir as unknown as NavTraverseType,
                        con.length
                    )
                );

                if (res.length === max) return res;
            }
        }

        return res;
    }

    /**
     * Get the extents of this nav areas, as dictated by its two corners
     */
    getExtent(): Extent {
        return new Extent(this._nwCorner, this._seCorner);
    }

    /**
     * Get the coordinate in the given corner
     * @param corner The corner
     * @returns New vector object describing the coordinate
     */
    getCorner(corner: NavCornerType, out = Vec.create(0, 0)): Vector {
        DEBUG: ASSERT(corner !== NavCornerType.NumCorners, "getCorner: invalid corner type 'NavCornerType.NumCorners'");

        switch (corner) {
            case NavCornerType.NorthWest: {
                out.x = this._nwCorner.x;
                out.y = this._nwCorner.y;
                break;
            }
            case NavCornerType.NorthEast: {
                out.x = this._seCorner.x;
                out.y = this._nwCorner.y;
                break;
            }
            case NavCornerType.SouthEast: {
                out.x = this._seCorner.x;
                out.y = this._seCorner.y;
                break;
            }
            case NavCornerType.SouthWest: {
                out.x = this._nwCorner.x;
                out.y = this._seCorner.y;
                break;
            }
        }

        return out;
    }

    /**
     * @param out Optional output parameter. If omitted, a new
     *            `Vector` is created
     */
    getRandomPoint(out = Vec.create(0, 0)): Vector {
        out.x = randomFloat(this._nwCorner.x, this._seCorner.x);
        out.y = randomFloat(this._nwCorner.y, this._seCorner.y);

        return out;
    }

    /**
     * Get the size of this area in the x direction
     */
    getSizeX(): number { return this._seCorner.x - this._nwCorner.x; }
    /**
     * Get the size of this area in the y direction
     */
    getSizeY(): number { return this._seCorner.y - this._nwCorner.y; }

    /**
     * Recompute internal data once nodes have been adjusted during merge
     * @param adjArea The adjacent area that has been merged
     */
    finishMerge(adjArea: NavArea, timingHelper?: TimingHelper): void {
        DEBUG: ASSERT(this.nodes[NavCornerType.NorthWest] !== undefined, "finishMerge: north-west corner is 'undefined'");
        DEBUG: ASSERT(this.nodes[NavCornerType.NorthEast] !== undefined, "finishMerge: north-east corner is 'undefined'");
        DEBUG: ASSERT(this.nodes[NavCornerType.SouthEast] !== undefined, "finishMerge: south-east corner is 'undefined'");
        DEBUG: ASSERT(this.nodes[NavCornerType.SouthWest] !== undefined, "finishMerge: south-west corner is 'undefined'");

        this._nwCorner = this.nodes[NavCornerType.NorthWest].position;
        this._seCorner = Vec.addInPlace(Vec.create(this.navMesh.cellSize, this.navMesh.cellSize), this.nodes[NavCornerType.SouthEast].position);

        this._center.x = (this._nwCorner.x + this._seCorner.x) / 2;
        this._center.y = (this._nwCorner.y + this._seCorner.y) / 2;

        timingHelper?.push("Reassign nodes");
        // reassign the adj area's nodes to the final one
        adjArea.assignNodes(this);
        timingHelper?.pop();

        timingHelper?.push("Merge connections");
        // merge adjacency links - we gain all the connections that adjArea had
        this.mergeAdjacentConnections(adjArea);
        timingHelper?.pop();

        // don't do this here; do it at the end of mergeGeneratedAreas
        // that way, we only do one traversal through the list
        // timingHelper?.push("Remove old area");
        // remove subsumed adjacent area
        // findAndRemove(this.navMesh.navAreas, adjArea);
        // timingHelper?.pop();

        timingHelper?.push("Destroy old area");
        adjArea.destroy();
        timingHelper?.pop();
    }

    /**
     * Assign internal nodes to the given area
     * @param area The area to assign this area's nodes to
     */
    protected assignNodes(area: NavArea): void {
        const nw = this.nodes[NavCornerType.NorthWest];
        const se = this.nodes[NavCornerType.SouthEast];

        DEBUG: ASSERT(nw !== undefined, "assignNodes: Navarea's north-west node is 'undefined'");
        DEBUG: ASSERT(se !== undefined, "assignNodes: Navarea's south-east node is 'undefined'");

        const rightGridX = se.gridPos.x;
        const bottomGridY = se.gridPos.y;

        const nodes = this.navMesh.nodes;
        for (let x = nw.gridPos.x; x <= rightGridX; ++x) {
            const col = nodes[x];

            for (let y = nw.gridPos.y; y <= bottomGridY; ++y) {
                const node = col[y];

                DEBUG: ASSERT(node !== undefined, `assignNodes: found 'undefined' node while traversing area (id: ${area.id}, assigned from ${this.id})`);
                node.area = area;
            }
        }
    }

    /**
     * Merge with `adjArea` by picking up its connections
     * @param adjArea The area to merge with
     */
    protected mergeAdjacentConnections(adjArea: NavArea): void {
        let i = 0;
        let foundDir = NavDirType.NumDirections;

        for (
            let dir: NavDirType = 0, opp: NavDirType = 2;
            dir < NavDirType.NumDirections;
            ++dir, ++opp, opp &= 3
        ) {
            const connections: NavConnect[] = adjArea.connect[dir];
            let count = connections.length;

            for (i = 0; i < count; ++i) {
                const connect = connections[i];

                const area = connect.area;
                if (area === this) {
                    connections.splice(i, 1);
                    --i;
                    --count;
                    foundDir = opp;
                    continue;
                }

                DEBUG: ASSERT(area !== adjArea, `Area ${area.id} is connected to itself`);
                DEBUG: ASSERT(!area.destroyed, "mergeAdjacentConnections: found destroyed area in connection");

                area.fastDisconnect(adjArea, opp);

                if (!this.isConnected(area, dir)) {
                    this.connectTo(area, dir);
                }
            }
        }

        DEBUG: ASSERT(foundDir !== NavDirType.NumDirections, "Didn't find adjArea in our connections");

        const removed = this.fastDisconnect(adjArea, foundDir);
        DEBUG: ASSERT(removed, `Didn't find adjArea in the given direction (${foundDir})`);
    }

    /**
     * _Unidirectionally_ disconnect `this` from `area` in direction `dir`
     * @returns Whether a connection to `area` in direction `dir` was removed
     */
    protected fastDisconnect(
        area: NavArea,
        dir: NavDirType
    ): boolean {
        const didRemove = findAndRemove(
            c => c.area === area,
            this.connect[dir]
        )[0] !== -1;

        return didRemove;
    }

    /**
     * Return true if given area is connected in given direction (`NavDirType.NumDirections`
     * checks if this area is connected to the given area in *any* direction)
     */
    isConnected(area: NavArea, dir: NavDirType): boolean {
        if (area === this) {
            return true;
        }

        if (dir === NavDirType.NumDirections) {
            for (let d: NavDirType = 0; d < NavDirType.NumDirections; ++d) {
                for (const con of this.connect[d]) {
                    if (con.area === area) {
                        return true;
                    }
                }
            }
            return false;
        }

        return this.connect[dir].some(c => c.area === area);
    }

    /**
     * Remove our connection to the given area
     * @param area The area to disconnect from
     */
    protected disconnect(area: NavArea): boolean {
        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            const didntFindHere = findAndRemove(
                c => c.area === area,
                this.connect[dir]
            )[0] === -1;

            if (didntFindHere) {
                continue;
            }

            findAndRemove(
                c => c.area === this,
                area.connect[oppositeDirection(dir)]
            );

            return true;
        }
        return false;
    }

    contains(pos: Vector, tolerance = 1e-6): boolean {
        return this._nwCorner.x <= pos.x + tolerance && pos.x - tolerance <= this._seCorner.x
            && this._nwCorner.y <= pos.y + tolerance && pos.y - tolerance <= this._seCorner.y;
    }

    /**
     * @param out Optional output parameter for `center`. If omitted, a new `Vector` is
     *            created
     */
    computePortal(
        to: NavArea,
        dir: NavDirType,
        out = Vec.create(0, 0)
    ): [center: Vector, halfWidth: number] {
        let halfWidth = 0;

        if (to === this || dir === NavDirType.NumDirections) {
            return [out, 0];
        }

        const selfLeft = this._nwCorner.x;
        const selfRight = this._seCorner.x;
        const selfTop = this._nwCorner.y;
        const selfBottom = this._seCorner.y;

        if (dir % 2 === 0) {
            // north/south

            if (dir === NavDirType.North) {
                out.y = selfTop;
            } else {
                out.y = selfBottom;
            }

            const otherLeft = to._nwCorner.x;
            const otherRight = to._seCorner.x;

            let left: number;
            let right: number;

            if (selfLeft > otherLeft) {
                left = selfLeft;
            } else {
                // clamp in case the two aras as disjoint
                left = Numeric.clamp(
                    otherLeft,
                    selfLeft,
                    selfRight
                );
            }

            if (selfRight < otherRight) {
                right = selfRight;
            } else {
                // clamp in case the two aras as disjoint
                right = Numeric.clamp(
                    otherRight,
                    selfLeft,
                    selfRight
                );
            }

            out.x = (left + right) / 2;
            halfWidth = (right - left) / 2;
        } else {
            // east/west
            // similar logic to north/south

            const otherTop = to._nwCorner.y;
            const otherBottom = to._seCorner.y;

            if (dir === NavDirType.West) {
                out.x = selfLeft;
            } else {
                out.x = selfRight;
            }

            let top: number;
            let bottom: number;

            if (selfTop > otherTop) {
                top = selfTop;
            } else {
                top = Numeric.clamp(
                    otherTop,
                    selfTop,
                    selfBottom
                );
            }

            if (selfBottom < otherBottom) {
                bottom = selfBottom;
            } else {
                bottom = Numeric.clamp(
                    otherBottom,
                    selfTop,
                    selfBottom
                );
            }

            out.y = (top + bottom) / 2;
            halfWidth = (bottom - top) / 2;
        }

        return [out, halfWidth];
    }

    /**
     * Compute closest point within the "portal" between two adjacent areas
     * @param writeInto Optional output parameter. If passed, this method
     *                  will return that parameter; otherwise, a new Vector
     *                  is created and returned
     */
    computeClosestPointInPortal(
        to: NavArea,
        dir: NavDirType,
        fromPos: Vector,
        writeInto = Vec.create(0, 0)
    ): Vector {
        const margin = this.navMesh.cellSize;

        if (to === this) {
            return writeInto;
        }

        if (dir % 2 === 0) {
            // north/south
            if (dir === NavDirType.North) {
                writeInto.y = this._nwCorner.y;
            } else {
                writeInto.y = this._seCorner.y;
            }

            const left = Numeric.max(this._nwCorner.x, to._nwCorner.x);
            const right = Numeric.min(this._seCorner.x, to._seCorner.x);

            const paddedLeft = to.isEdge(NavDirType.West)
                ? left + margin
                : left;
            const paddedRight = to.isEdge(NavDirType.East)
                ? right - margin
                : right;

            if (paddedLeft > paddedRight) { // narrow areas might make these margins overlap
                // use the midpoint
                writeInto.x = (paddedLeft + paddedRight) / 2;
            } else {
                writeInto.x = Numeric.clamp(fromPos.x, paddedLeft, paddedRight);
            }
        } else {
            // east/west
            if (dir === NavDirType.West) {
                writeInto.x = this._nwCorner.x;
            } else {
                writeInto.x = this._seCorner.x;
            }

            const top = Numeric.max(this._nwCorner.y, to._nwCorner.y);
            const bottom = Numeric.min(this._seCorner.y, to._seCorner.y);

            const paddedTop = to.isEdge(NavDirType.North)
                ? top + margin
                : top;
            const paddedBottom = to.isEdge(NavDirType.South)
                ? bottom - margin
                : bottom;

            if (paddedTop > paddedBottom) { // narrow areas might make these margins overlap
                // use the midpoint
                writeInto.y = (paddedTop + paddedBottom) / 2;
            } else {
                writeInto.y = Numeric.clamp(fromPos.y, paddedTop, paddedBottom);
            }
        }

        return writeInto;
    }

    isEdge(dir: NavDirType): boolean {
        DEBUG: ASSERT(dir !== NavDirType.NumDirections, "isEdge: invalid direction 'NavDirType.NumDirections'");

        const opp = oppositeDirection(dir);
        for (const con of this.connect[dir]) {
            if (con.area.isConnected(this, opp)) {
                return false;
            }
        }

        return true;
    }

    clearAllConnections(): void {
        for (
            let dir: NavDirType = 0, opp: NavDirType = 2;
            dir < NavDirType.NumDirections;
            ++dir, ++opp, opp &= 3
        ) {
            for (const con of this.connect[dir]) {
                // const usFromThem = this.fastDisconnect(con.area, dir);
                const themFromUs = con.area.fastDisconnect(this, opp);

                // DEBUG: ASSERT(usFromThem, `We ('${this.id}') failed to disconnect from area '${con.area.id}' in direction ${NavDirType[dir]}`);
                DEBUG: ASSERT(themFromUs, `They ('${con.area.id}') failed to disconnect from us '${this.id}' in direction ${NavDirType[opp]}`);
                con.destroy();
            }
            this.connect[dir].length = 0;
        }
    }

    destroy(): void {
        this._destroyed = true;
        this._built = false;

        for (const con of this.connect) {
            con.length = 0;
        }

        if (this.navMesh.initialized) {
            this.navMesh.removeNavArea(this);
        }

        // @ts-expect-error destructor
        this._nwCorner = undefined;
        // @ts-expect-error destructor
        this._seCorner = undefined;
        // @ts-expect-error destructor
        this._center = undefined;

        const nw = this.nodes[NavCornerType.NorthWest];
        const se = this.nodes[NavCornerType.SouthEast];

        const rightGridX = se.gridPos.x;
        const bottomGridY = se.gridPos.y;

        DEBUG: if (this.navMesh.initialized) {
            // don't warn for meshes that aren't initialized (since they're typically being destroyed, and are generally exempt from invariants)
            const nodes = this.navMesh.nodes;
            for (let x = nw.gridPos.x; x <= rightGridX; ++x) {
                const col = nodes[x];

                for (let y = nw.gridPos.y; y <= bottomGridY; ++y) {
                    const node = col[y];

                    ASSERT(node !== undefined, "Found undefined node during destruction");
                    if (node.destroyed) continue;

                    if (node.area === this) {
                        Logger.warn(`${node.toString()} is holding onto destroyed area ${this.id}`);
                    }
                }
            }
        }

        for (let dir: NavCornerType = 0; dir < NavCornerType.NumCorners; ++dir) {
            // @ts-expect-error destructor
            this.nodes[dir] = undefined;
        }
        this.nodes.length = 0;

        this._parent = undefined;
        this.blockedBy?.clear();
        this.blockedBy = undefined;
    }
}

export class AdjInfo {
    constructor(
        public area: NavArea,
        public how: NavTraverseType,
        public length: number
    ) { }

    destroy(): void {
        // @ts-expect-error destructor
        this.area = undefined;
    }
}
