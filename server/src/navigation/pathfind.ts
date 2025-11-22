import { Logger } from "@common/utils/logging";
import { Geometry, Numeric } from "@common/utils/math";
import type { DoublyLinkedList } from "@common/utils/misc";
import type { Vector } from "@common/utils/vector";
import { ASSERT } from "../utils/debug";
import type { NavTraverseType } from "./direction";
import { NavDirType } from "./direction";
import { NavArea } from "./navArea";
import type { PathCost } from "./path/path";
import { THE_BIG_ONE } from "@bot/botInterface";

export const enum RouteType {
    Default,
    Fastest,
    Safest,
    NoObstructions,
    Retreat
}

export type Deque<T> = {
    head?: DoublyLinkedList<T>
    tail?: DoublyLinkedList<T>
};

export type BHeapPriorityQueue<T> = T[];

export function getSurroundingAreas(
    startArea?: NavArea,
    distance = 135
): NavArea[] {
    if (startArea === undefined) return [];

    const res: NavArea[] = [];

    const queue: BHeapPriorityQueue<NavArea> = [];

    NavArea.makeNewMarker();

    startArea.addToQueue(queue);
    startArea.totalCost = 0;
    startArea.costSoFar = 0;
    startArea.setParent();
    startArea.mark();

    while (queue.length > 0) {
        const area = NavArea.popHeadFromQueue(queue);

        if (area.costSoFar > distance) {
            continue;
        }

        res.push(area);
        area.mark();

        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            for (const con of area.connect[dir]) {
                const adjArea = con.area;

                // if (adjArea?.isBlocked) {
                //     // TODO review this, "blocked" doesn't mean the same thing for us as it did for valve
                //     continue;
                // }

                if (!adjArea.isMarked()) {
                    adjArea.totalCost = 0;
                    adjArea.setParent(area);

                    // compute approximate distance
                    const distAlong = area.costSoFar + Geometry.distance(adjArea.center, area.center);
                    adjArea.costSoFar = distAlong;
                    adjArea.addToQueue(queue);
                }
            }
        }
    }

    NavArea.destroyQueue(queue);

    return res;
}

/**
 * Find path from `startArea` to `goalArea` via an A* search, using supplied cost heuristic (`costFunc`).
 *
 * If cost functor returns -1 for an area, that area is considered a dead end.
 * This doesn't actually build a path, but the path is defined by following parent
 * pointers back from `goalArea` to `startArea`.
 *
 * Considerations:
 * - If `goalArea` is `undefined`, will compute a path as close as possible to `goalPos`.
 * - If `goalPos` is `undefined`, will use the center of `goalArea` as the goal position.
 * - If `maxPathLength` is nonzero, path building will stop when this length is reached.
 *
 * Returns `true` if a path exists.
 */
export function navAreaBuildPath(
    startArea: NavArea,
    goalArea: NavArea | undefined,
    goalPos: Vector | undefined,
    costFunc: PathCost,
    maxPathLength = 0,
    id = 0
): { success: boolean, closestArea?: NavArea } {
    THE_BIG_ONE.openSegment(id, "navAreaBuildPath");
    let closestArea = startArea;

    startArea.setParent(undefined);
    // if (goalArea !== undefined && goalArea.isBlocked && !ignoreBlockers) {
    //     goalArea = undefined;
    // }

    if (goalArea === undefined && goalPos === undefined) {
        THE_BIG_ONE.closeSegment(id, "navAreaBuildPath");
        return { success: false, closestArea };
    }

    if (startArea === goalArea) {
        THE_BIG_ONE.closeSegment(id, "navAreaBuildPath");
        return { success: true, closestArea };
    }

    // can't both be undefined, cause we'd've returned
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const actualGoal = goalPos ?? goalArea!.center;

    const queue: BHeapPriorityQueue<NavArea> = [];
    NavArea.makeNewMarker();
    startArea.totalCost = Geometry.distance(startArea.center, actualGoal);
    const initialCost = costFunc(startArea, undefined, -1);

    if (initialCost < 0) {
        THE_BIG_ONE.closeSegment(id, "navAreaBuildPath");
        return { success: false, closestArea };
    }

    startArea.costSoFar = initialCost;
    startArea.pathLengthSoFar = 0;
    startArea.addToQueue(queue);

    // keep track of the area we visit that is closest to the goal
    let closestAreaDist = startArea.totalCost;

    /*
        the valve A* alg is slightly different from what you'd normally see.
        as with normal A*, we always minimize f(n) = g(n) + h(n), where f(n)
        is the totalCost, g(n) is the costSoFar, and h(n) is the estimated
        cost of going from n to the goal

        however, valve's heuristics take 2-3 arguments, so what's up.
        instead of using the heuristic to approximate the remaining cost
        (as is usually done), valve uses the heuristic to modify g(n);
        h(n) is calculated as euclidean distance, and can't be modified

        analyzing the types of functors typically used supports this
        conclusion; they assign penalties to areas by inflating their
        distance, increasing their weight

        although potentially not correct (the proof of whether this method
        fulfills the needs of A* w.r.t. completeness and optimality is not
        one i'm qualified to undertake; and i haven't seen this variant of A*
        discussed anywhere), one must remember that in the context of continuously
        updating pathfinding, sometimes, "good enough" is better than "perfect".
        for what we wish to do, it's much easier to modify g than it is to
        modify h, and even if it might violate the guarantees of A*, it nevertheless
        modifies f = g + h in a similar manner, meaning that we should expect to see
        acceptably-good results given an acceptably-good heuristic for g
    */

    // A* time
    while (queue.length > 0) {
        const area = NavArea.popHeadFromQueue(queue);

        if (
            area === goalArea
            || (
                goalArea === undefined
                && area.contains(actualGoal)
            )
        ) {
            // we're done
            THE_BIG_ONE.closeSegment(id, "navAreaBuildPath");
            NavArea.destroyQueue(queue);
            return { success: true, closestArea: area };
        }

        let searchIdx = 0;
        let dir = NavDirType.North;
        let floorList = area.connect[NavDirType.North];

        const haveMaxPathLength = maxPathLength > 0;

        while (true) {
            if (searchIdx >= floorList.length) {
                // next direction
                ++dir;

                if (dir === NavDirType.NumDirections) {
                    // that was the last direction
                    break;
                } else {
                    floorList = area.connect[dir];
                    searchIdx = 0;
                }

                continue;
            }

            const con = floorList[searchIdx];
            const newArea = con.area;
            const how = dir as unknown as NavTraverseType;
            const length = con.length;
            ++searchIdx;

            DEBUG: ASSERT(newArea !== undefined, "A-star: NavConnect had 'undefined' area");
            if (
                newArea === area.getParent()
                // don't go back to whence we came

                || newArea === area
                // if you manage to get an area as its own neighbor,
                // damn you messed up somewhere
            ) {
                DEBUG: {
                    if (newArea === area) {
                        Logger.log(`Probable corruption: area ${area.id} is its own neighbor! (in direction ${dir})`);
                    }
                }
                continue;
            }

            let newCostSoFar = costFunc(newArea, area, length);
            if (Number.isNaN(newCostSoFar) || !Number.isFinite(newCostSoFar)) {
                // bruh
                DEBUG: Logger.warn("Infinity/NaN returned from cost function. Clamped magnitude to 1e30");

                // NaN & inf become 1e30, -inf becomes -1e30
                newCostSoFar = newCostSoFar < 0 ? -1e30 : 1e30;
            }

            if (newCostSoFar < 0) {
                // dead end
                continue;
            }

            // make sure the cost function isn't trolling us
            // A -> B -> C should always cost at least as much as A -> B
            DEBUG: ASSERT(newCostSoFar >= area.costSoFar, `A-star: non-transitive cost (${newCostSoFar} < ${area.costSoFar})`);

            // okay, now that we're not being trolled, make sure that the very
            // action of "moving to a new nav area" incurs a cost.
            // that way, we don't get stuck running around like morons
            // chasing a tiny cost benefit which might just be an artifact of
            // floating-point precision, a bad cost function, etc
            const minNewCostSoFar = area.costSoFar * 1.00001 + 1e-5;
            newCostSoFar = Numeric.max(newCostSoFar, minNewCostSoFar);

            if (haveMaxPathLength) {
                const deltaLength = Geometry.distance(newArea.center, area.center);
                const newLengthSoFar = area.pathLengthSoFar + deltaLength;
                if (newLengthSoFar > maxPathLength) {
                    // can't use this node, keep searching
                    continue;
                }

                newArea.pathLengthSoFar = newLengthSoFar;
            }

            if (
                (newArea.isOpen() || newArea.isClosed())
                && newArea.costSoFar <= newCostSoFar
            ) {
                // damn, this node sucks (aka it's a worse path)
                // keep searching
                continue;
            }

            // estimate distance left to go
            const newCostRemaining = Geometry.distance(newArea.center, actualGoal);

            // track closest area in case path fails
            if (newCostRemaining < closestAreaDist) {
                closestArea = newArea;
                closestAreaDist = newCostRemaining;
            }

            newArea.costSoFar = newCostSoFar;
            newArea.totalCost = newCostSoFar + newCostRemaining;

            if (newArea.isOpen()) {
                newArea.updateOnQueue(queue);
            } else {
                newArea.addToQueue(queue);
            }

            newArea.setParent(area, how);
        }

        // we searched this area, so mark it as 'visited'
        area.mark();
    }

    // welp
    THE_BIG_ONE.closeSegment(id, "navAreaBuildPath");
    NavArea.destroyQueue(queue);
    return { success: false, closestArea };
}

export abstract class SearchSurroundingAreas {
    _searchQueue: BHeapPriorityQueue<NavArea> = [];

    clearSearchList(): void {
        NavArea.destroyQueue(this._searchQueue);
        this._searchQueue.length = 0;
    }

    /**
     * Return `false` to stop the search
     */
    abstract evaluateArea(
        area: NavArea,
        priorArea: NavArea | undefined,
        travelDistanceSoFar: number
    ): boolean;

    shouldSearch(
        adjArea: NavArea | undefined,
        currentArea: NavArea | undefined,
        travelDistanceSoFar: number
    ): boolean {
        return true;
    }

    iterateAdjacentAreas(
        area: NavArea,
        priorArea: NavArea | undefined,
        travelDistanceSoFar: number
    ): void {
        for (let i: NavDirType = 0; i < NavDirType.NumDirections; ++i) {
            const dir = area.connect[i];
            const count = dir.length;

            for (let j = 0; j < count; ++j) {
                const adjArea = dir[j].area;

                if (this.shouldSearch(adjArea, area, travelDistanceSoFar)) {
                    this.includeInSearch(adjArea, area);
                }
            }
        }
    }

    postSearch(): void { /* nothing by default */ }

    includeInSearch(
        area: NavArea | undefined,
        priorArea: NavArea | undefined
    ): void {
        if (area === undefined) return;

        if (!area.isMarked()) {
            area.mark();
            area.totalCost = 0;
            area.setParent(priorArea);

            // compute approximate travel distance from start area of search
            if (priorArea !== undefined) {
                const distAlong = priorArea.costSoFar + Geometry.distance(area.center, priorArea.center);
                area.costSoFar = distAlong;
            } else {
                area.costSoFar = 0;
            }

            // adding an area to the open list also marks it
            area.addToQueue(this._searchQueue);
        }
    }

    destroy(): void {
        NavArea.destroyQueue(this._searchQueue);
        this._searchQueue.length = 0;
        // @ts-expect-error destructor
        this._searchQueue = undefined;
    }
}

export function makeSearchFunctor(
    evaluate: (this: SearchSurroundingAreas, area: NavArea | undefined, priorArea: NavArea | undefined, travelDistanceSoFar: number) => boolean
): typeof SearchSurroundingAreas {
    // @ts-expect-error assigned below
    const cls = class extends SearchSurroundingAreas {};
    cls.prototype.evaluateArea = evaluate;
    return cls;
}

/**
 * Areas hit by the search will be marked
 */
export function searchSurroundingAreas(
    startArea: NavArea | undefined,
    functor: SearchSurroundingAreas,
    costLimit = -1,
    id = 0
): void {
    THE_BIG_ONE.openSegment(id, "searchSurroundingAreas");
    if (startArea === undefined) {
        functor.postSearch();
        THE_BIG_ONE.closeSegment(id, "searchSurroundingAreas");
        return;
    }

    if (costLimit < 0) costLimit = Infinity;

    NavArea.makeNewMarker();
    functor.clearSearchList();

    const queue = functor._searchQueue;
    startArea.addToQueue(queue);
    startArea.totalCost = 0;
    startArea.costSoFar = 0;
    startArea.setParent();
    startArea.mark();

    while (queue.length > 0) {
        const area = NavArea.popHeadFromQueue(queue);

        if (area.costSoFar > costLimit) continue;
        if (!functor.evaluateArea(area, area.getParent(), area.costSoFar)) {
            // search aborted
            break;
        }

        functor.iterateAdjacentAreas(area, area.getParent(), area.costSoFar);
    }

    NavArea.destroyQueue(queue);
    functor.postSearch();
    THE_BIG_ONE.closeSegment(id, "searchSurroundingAreas");
}
