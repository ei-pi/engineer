import { Layer, Layers } from "@common/constants";
import { doesHitLine } from "@common/utils/gameHelpers";
import { Geometry, Numeric } from "@common/utils/math";
import { deleteAndDestroy, findAndRemove } from "@common/utils/misc";
import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../objects/gameObject";
import type { Obstacle } from "../objects/obstacle";
import { ASSERT } from "./debug";
import { makeNavCornerMap, makeNavDirMap, NavCornerType, NavDirType, oppositeDirection, type NavCornerMap, type NavDirMap } from "./direction";
import { Extent } from "./extent";
import { makeNavBlockFilter, navBlockFilter } from "./misc";
import type { NavMesh } from "./navMesh";
import type { NavNode } from "./navNode";
import type { Profiler } from "./timingHelper";
import { Logger } from "@common/utils/logging";

const maxNavAreaVisibility = 50;

/**
 * Used to refer to areas' connections
 */
export class NavConnect {
    // union start
    /**
     * Area id
     */
    id?: number;
    /**
     * The {@link NavArea}; not owned
     */
    area?: NavArea;
    // union end
    // TODO does this really need to be a union?

    /**
     * The length of the connection
     */
    length: number;

    constructor() {
        this.id = 0;
        this.area = undefined;
        this.length = -1;
    }

    equals(other: NavConnect): boolean {
        return this.area === other.area;
    }

    destroy(): void {
        this.area = undefined;
    }
}

export const enum VisibilityType {
    NotVisible = 0,
    PotentiallyVisible,
    CompletelyVisible
}

export class AreaBindInfo {
    constructor(
        public area: NavArea | undefined,
        public visibility: VisibilityType = VisibilityType.NotVisible
    ) {}

    destroy(): void {
        this.area = undefined;
    }
}

/**
 * A rectangular collection of {@link NavNode}s. Nav areas are the things
 * through which actors navigate, and make up the nav mesh. An area's nodes
 * must all have the same attributes—in other words, there can never be an
 * area where some nodes are in water and others aren't.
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
    // TODO review if we really want this to be the top-left of south-est
    get seCorner(): Vector { return this._seCorner; }

    protected _center: Vector;
    get center(): Vector { return this._center; }

    protected _parent: NavArea | undefined;

    readonly navMesh: NavMesh;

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

    // TODO is this really needed
    // for use with navmesh hash
    _prevArea: NavArea | undefined;
    _nextArea: NavArea | undefined;

    /**
     * A list of _outgoing_ connections. Each direction is an array of
     * {@link NavConnect} objects representing an outgoing connection to
     * another node.
    */
    readonly connect: NavDirMap<NavConnect[]>;
    /**
    * A list of _incoming_ connections. Each direction is an array of
    * {@link NavConnect} objects representing an incoming connection to
    * another node.
    */
    readonly incomingConnect: NavDirMap<NavConnect[]>;

    private readonly _potentiallyVisibleAreas: AreaBindInfo[] = [];
    get potentiallyVisibleAreas(): readonly AreaBindInfo[] { return this._potentiallyVisibleAreas; }

    private readonly _inheritVisibilityFrom: AreaBindInfo;
    _isInheritedFrom: boolean;

    /**
     * Whether this area's destructor has been called. Do not use a destroyed
     * nav area _at all_! Most of its fields will be `undefined` or otherwise
     * gibberish
     */
    destroyed = false;

    constructor(navMesh: NavMesh) {
        this.navMesh = navMesh;

        this.id = NavArea._nextId++;
        this._parent = undefined;
        this.nodes = makeNavCornerMap(() => undefined) as unknown as NavCornerMap<NavNode>;
        this.connect = makeNavDirMap(() => []);
        this.incomingConnect = makeNavDirMap(() => []);
        this._center = Vec.create(0, 0);
        this._nwCorner = Vec.create(0, 0);
        this._seCorner = Vec.create(0, 0);
        this.blockedBy = undefined;
        this._prevArea = undefined;
        this._nextArea = undefined;
        this._inheritVisibilityFrom = new AreaBindInfo(undefined);
        this._isInheritedFrom = false;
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
        this._seCorner = se.position;

        this._center.x = (this._nwCorner.x + this._seCorner.x) / 2;
        this._center.y = (this._nwCorner.y + this._seCorner.y) / 2;

        this.nodes[NavCornerType.NorthWest] = nw;
        this.nodes[NavCornerType.NorthEast] = ne;
        this.nodes[NavCornerType.SouthEast] = se;
        this.nodes[NavCornerType.SouthWest] = sw;
    }

    removeBlocker(who: Obstacle): void {
        ASSERT(this.blockedBy !== undefined);

        this.blockedBy.delete(who);
        const unblock = this.blockedBy.size === 0;

        // step through our nodes to remove the blocker
        const nw = this.nodes[NavCornerType.NorthWest];
        const se = this.nodes[NavCornerType.SouthEast];

        ASSERT(nw !== undefined);
        ASSERT(se !== undefined);

        const rightGridX = se.gridPos.x;
        const bottomGridY = se.gridPos.y;

        const nodes = this.navMesh.nodes;
        for (let x = nw.gridPos.x; x <= rightGridX; ++x) {
            const col = nodes[x];

            for (let y = nw.gridPos.y; y <= bottomGridY; ++y) {
                const node = col[y];

                ASSERT(node !== undefined);
                ASSERT(node.blockedBy !== undefined);
                node.blockedBy.delete(who);

                ASSERT(node.blockedBy.size === this.blockedBy.size);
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

    static initVisibilitySearch(): void {
        this.navVisPair.clear();
    }

    static readonly navVisPair = new Set<string>();

    computeVisibilities(timingHelper?: Profiler): void {
        this._inheritVisibilityFrom.area = undefined;
        this._isInheritedFrom = false;

        const potentials = this.navMesh.collectAreasInRadius(this._center, maxNavAreaVisibility);

        for (const area of potentials) {
            const [fst, snd] = Numeric.sort(this.id, area.id);
            const key = `${fst}${snd}`;
            if (NavArea.navVisPair.has(key)) {
                // already checked this pair
                potentials.delete(area);
            }

            this.computeVisToArea(area, timingHelper);
            NavArea.navVisPair.add(key);
        }
    }

    computeVisToArea(area: NavArea, timingHelper?: Profiler): void {
        timingHelper?.push("Computing vis to area");

        let visThisToOther = area === this
            ? VisibilityType.CompletelyVisible
            : VisibilityType.NotVisible;
        let visOtherToThis = VisibilityType.NotVisible;

        if (area !== this) {
            visOtherToThis = this.computeVisibility(area, timingHelper);

            if (visOtherToThis || (Geometry.distanceSquared(area._center, this._center) < maxNavAreaVisibility ** 2)) {
                visThisToOther = area.computeVisibility(this, timingHelper);
            }

            if (!visOtherToThis && visThisToOther) {
                visOtherToThis = VisibilityType.PotentiallyVisible;
            }

            if (!visThisToOther && visOtherToThis) {
                visThisToOther = VisibilityType.PotentiallyVisible;
            }
        }

        const info = new AreaBindInfo(undefined);
        if (visThisToOther !== VisibilityType.NotVisible) {
            info.area = area;
            info.visibility = visThisToOther;
            this._potentiallyVisibleAreas.push(info);
        }

        if (visOtherToThis !== VisibilityType.NotVisible) {
            info.area = this;
            info.visibility = visOtherToThis;
            area._potentiallyVisibleAreas.push(info);
        }

        timingHelper?.pop();
    }

    computeVisibility(area: NavArea, timingHelper?: Profiler): VisibilityType {
        timingHelper?.push("Computing visibility");
        const distSq = Geometry.distanceSquared(area._center, this._center);

        if (distSq > maxNavAreaVisibility ** 2) {
            timingHelper?.pop();
            return VisibilityType.NotVisible;
        }

        const thisNw = this.getCorner(NavCornerType.NorthWest);
        const thisSe = this.getCorner(NavCornerType.SouthEast);
        const thisCenter = this._center;

        const traceMins = Vec.sub(thisNw, thisCenter);
        const traceMaxs = Vec.sub(thisSe, thisCenter);

        const otherMins = area.getCorner(NavCornerType.NorthWest);
        const otherMaxs = area.getCorner(NavCornerType.SouthEast);

        const target = Vec.create(
            Numeric.clamp(thisCenter.x, otherMins.x, otherMaxs.x),
            Numeric.clamp(thisCenter.y, otherMins.y, otherMaxs.y)
        );

        const grid = this.navMesh.map.game.grid;

        // as a substitute for doing an entire traceHull (which is not something we have or that i know how to do)
        // trace 5 rays that should catch the most obvious offenders
        // nav visibility is meant to be a hint anyways

        const doTrace = (start: Vector, end: Vector): boolean => {
            timingHelper?.push("traceLine");
            const res = doesHitLine(
                grid,
                start,
                end,
                navBlockFilter,
                Layer.Ground,
                Layers.Equal
            );
            timingHelper?.pop();
            return res;
        };

        if (
            !doTrace(
                thisCenter,
                area._center
            )
            && !doTrace(
                this._nwCorner,
                area._nwCorner
            )
            && !doTrace(
                this._seCorner,
                area._seCorner
            )
            && !doTrace(
                this._nwCorner,
                area._seCorner
            )
            && !doTrace(
                this._seCorner,
                area._nwCorner
            )
        ) {
            timingHelper?.pop();
            return VisibilityType.CompletelyVisible;
        }

        const eyeToCenter = Vec.normalizeSafe(Vec.sub(this._center, area._center));
        const angleTolerance = 0.98;

        let vis = VisibilityType.CompletelyVisible;
        if (area.isPartiallyVisible(this._center, undefined, timingHelper)) {
            vis |= VisibilityType.PotentiallyVisible;
        } else {
            vis &= ~VisibilityType.CompletelyVisible;
        }

        const shift = Vec.create(0, 0);
        const cellSize = this.navMesh.cellSize;
        const padding = cellSize / 2;
        const selfSizeX = this.getSizeX();
        const selfSizeY = this.getSizeY();
        const ne = this.getCorner(NavCornerType.NorthEast);

        const right = selfSizeX - padding;
        const bottom = selfSizeY - padding;
        const testPos = Vec.add(ne, shift);

        for (shift.y = padding; shift.y <= bottom; shift.y += cellSize) {
            testPos.y += cellSize;

            for (shift.x = padding; shift.x <= right; shift.x += cellSize) {
                if (vis === VisibilityType.PotentiallyVisible) {
                    timingHelper?.pop();
                    return VisibilityType.PotentiallyVisible;
                }

                testPos.x += cellSize;

                if (distSq > 8435) {
                    const eyeToCorner = Vec.normalizeSafe(Vec.sub(testPos, this._center));
                    if (Vec.dotProduct(eyeToCorner, eyeToCenter) >= angleTolerance) {
                        continue;
                    }
                }

                if (area.isPartiallyVisible(testPos, undefined, timingHelper)) {
                    vis |= VisibilityType.PotentiallyVisible;
                } else {
                    vis &= ~VisibilityType.CompletelyVisible;
                }
            }
        }

        timingHelper?.pop();
        return vis;
    }

    isPartiallyVisible(eye: Vector, ignore?: GameObject, timingHelper?: Profiler): boolean {
        timingHelper?.push("Partial vis test");
        const grid = this.navMesh.map.game.grid;
        const filter = ignore !== undefined ? makeNavBlockFilter(ignore) : navBlockFilter;

        timingHelper?.push("center");
        if (
            !doesHitLine(
                grid,
                eye,
                this._center,
                filter
            )
        ) {
            timingHelper?.pop();
            timingHelper?.pop();
            return true;
        }
        timingHelper?.pop();

        let corner: Vector;
        const toCenter = Vec.normalizeSafe(Vec.sub(this._center, eye));
        const angleTolerance = 0.98;

        timingHelper?.push("loop");
        for (let i: NavCornerType = 0; i < NavCornerType.NumCorners; ++i) {
            corner = this.getCorner(i);

            timingHelper?.push("dot");
            if (
                Vec.dotProduct(
                    Vec.normalizeSafe(Vec.sub(corner, eye)),
                    toCenter
                ) >= angleTolerance
            ) {
                timingHelper?.pop();
                continue;
            }
            timingHelper?.pop();
            // corner is basically colinear with center, which we already
            // checked… skip this corner

            timingHelper?.push("trace");
            if (
                !doesHitLine(
                    grid,
                    eye,
                    corner,
                    filter
                )
            ) {
                timingHelper?.pop();
                timingHelper?.pop();
                timingHelper?.pop();
                return true;
            }
            timingHelper?.pop();
        }

        timingHelper?.pop();
        timingHelper?.pop();
        return false;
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
        if (this === area) return; // lol why

        const connections = this.connect[dir];
        for (const it of connections) {
            if (it.area === area) { return; }
        }

        if (this.isConnected(area, NavDirType.NumDirections)) {
            throw new Error("Already connected");
        }
        const con = new NavConnect();
        con.area = area;
        con.length = Geometry.distance(area._center, this._center);

        connections.push(con);
        const dirOpposite = oppositeDirection(dir);

        area.addIncomingConnection(this, dirOpposite);
    }

    /**
     * The area `source` is connected to us along our `incomingEdgeDir` edge.
     * Does _not_ create a corresponding outgoing connection.
     */
    addIncomingConnection(source: NavArea, incomingEdgeDir: NavDirType): void {
        const incoming = this.incomingConnect[incomingEdgeDir];
        if (!incoming.some(c => c.area === source)) {
            const con = new NavConnect();
            con.area = source;
            con.length = Geometry.distance(source._center, this._center);
            incoming.push(con);
        }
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
    getCorner(corner: NavCornerType): Vector {
        ASSERT(corner !== NavCornerType.NumCorners);

        switch (corner) {
            case NavCornerType.NorthWest: {
                return Vec.clone(this._nwCorner);
            }
            case NavCornerType.NorthEast: {
                return Vec.create(this._seCorner.x, this._nwCorner.y);
            }
            case NavCornerType.SouthEast: {
                return Vec.clone(this._seCorner);
            }
            case NavCornerType.SouthWest: {
                return Vec.create(this._nwCorner.x, this._seCorner.y);
            }
        }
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
    finishMerge(adjArea: NavArea): void {
        ASSERT(this.nodes[NavCornerType.NorthWest] !== undefined);
        ASSERT(this.nodes[NavCornerType.NorthEast] !== undefined);
        ASSERT(this.nodes[NavCornerType.SouthEast] !== undefined);
        ASSERT(this.nodes[NavCornerType.SouthWest] !== undefined);

        this._nwCorner = this.nodes[NavCornerType.NorthWest].position;
        this._seCorner = this.nodes[NavCornerType.SouthEast].position;

        this._center.x = (this.nwCorner.x + this.seCorner.x) / 2;
        this._center.y = (this.nwCorner.y + this.seCorner.y) / 2;

        // reassign the adj area's nodes to the final one
        adjArea.assignNodes(this);

        // merge adjacency links - we gain all the connections that adjArea had
        this.mergeAdjacentConnections(adjArea);

        // remove subsumed adjacent area
        findAndRemove(this.navMesh.navAreas, adjArea);

        adjArea.destroy();
    }

    /**
     * Assign internal nodes to the given area
     * @param area The area to assign this area's nodes to
     */
    protected assignNodes(area: NavArea): void {
        const nw = this.nodes[NavCornerType.NorthWest];
        const se = this.nodes[NavCornerType.SouthEast];

        ASSERT(nw !== undefined);
        ASSERT(se !== undefined);

        const rightGridX = se.gridPos.x;
        const bottomGridY = se.gridPos.y;

        const nodes = this.navMesh.nodes;
        for (let x = nw.gridPos.x; x <= rightGridX; ++x) {
            const col = nodes[x];

            for (let y = nw.gridPos.y; y <= bottomGridY; ++y) {
                const node = col[y];

                ASSERT(node !== undefined);
                node.area = area;
            }
        }
    }

    /**
     * Merge with `adjArea` by picking up its connections
     * @param adjArea The area to merge with
     */
    protected mergeAdjacentConnections(adjArea: NavArea): void {
        let dir: NavDirType;

        let i = 0;
        for (dir = 0; dir < NavDirType.NumDirections; ++dir) {
            const connections: NavConnect[] = adjArea.connect[dir];

            for (i = 0; i < connections.length; ++i) {
                const connect = connections[i];
                ASSERT(connect.area !== undefined);

                if (connect.area !== adjArea && connect.area !== this) {
                    ASSERT(!connect.area.destroyed);
                    this.connectTo(connect.area, dir);
                }
            }
        }

        this.disconnect(adjArea);

        for (dir = 0; dir < NavDirType.NumDirections; ++dir) {
            const opp = oppositeDirection(dir);

            for (const con of adjArea.incomingConnect[dir]) {
                const area: NavArea | undefined = con.area;
                ASSERT(area !== undefined);
                if (area === this) continue;

                ASSERT(!area.destroyed);
                area.disconnect(adjArea);
                area.disconnect(this);
                area.connectTo(this, opp);
            }
        }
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
        } else {
            for (const con of this.connect[dir]) {
                if (con.area === area) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Remove our connection to the given area (but they can still be connected to us)
     * @param area The area to disconnect from
     */
    protected disconnect(area: NavArea): void {
        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            const dirOpposite = oppositeDirection(dir);

            const connect = this.connect[dir];
            const index = connect.findIndex(c => c.area === area);
            if (index === -1) continue;

            connect.splice(index, 1);

            if (area.isConnected(this, dirOpposite)) {
                this.addIncomingConnection(area, dir);
            } else {
                findAndRemove(
                    c => c.area === this,
                    area.incomingConnect[dirOpposite]
                );
            }
        }
    }

    destroy(): void {
        this.destroyed = true;

        this.navMesh.removeNavArea(this);

        // @ts-expect-error destructor
        this._nwCorner = undefined;
        // @ts-expect-error destructor
        this._seCorner = undefined;
        // @ts-expect-error destructor
        this._center = undefined;

        // invalidate other links?
        // if (this._prevArea !== undefined) this._prevArea._nextArea = undefined;
        // if (this._nextArea !== undefined) this._nextArea._prevArea = undefined;

        // stich them?
        // if (this._prevArea !== undefined) this._prevArea._nextArea = this._nextArea;
        // if (this._nextArea !== undefined) this._nextArea._prevArea = this._prevArea;

        this._prevArea = undefined;
        this._nextArea = undefined;

        for (let dir: NavCornerType = 0; dir < NavCornerType.NumCorners; ++dir) {
            // @ts-expect-error destructor
            this.nodes[dir] = undefined;
        }

        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            const connections = this.connect[dir];
            const oppDir = oppositeDirection(dir);

            if (connections !== undefined) {
                for (const con of connections) {
                    if (con.area !== undefined) {
                        findAndRemove(
                            c => c.area === this,
                            con.area.incomingConnect[oppDir]
                        );
                    }

                    con.destroy();
                }

                connections.length = 0;
            }

            const incoming = this.incomingConnect[dir];
            if (incoming !== undefined) {
                for (const con of incoming) {
                    if (con.area !== undefined) {
                        findAndRemove(
                            c => c.area === this,
                            con.area.connect[oppDir]
                        );
                    }

                    con.destroy();
                }
                incoming.length = 0;
            }
        }

        deleteAndDestroy(this._potentiallyVisibleAreas);

        this.blockedBy?.clear();
        this.nodes.length = 0;
        this.connect.length = 0;
        this.incomingConnect.length = 0;
    }
}
