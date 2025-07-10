import { Logger } from "@common/utils/logging";
import { Geometry, Numeric } from "@common/utils/math";
import type { DoublyLinkedList } from "@common/utils/misc";
import type { Vector } from "@common/utils/vector";
import { ASSERT } from "./debug";
import type { NavTraverseType } from "./direction";
import { NavDirType } from "./direction";
import { NavArea } from "./navArea";

export const enum RouteType {
    Default,
    Fastest,
    Safest,
    Retreat
}

export function getSurroundingAreas(
    startArea?: NavArea,
    distance = 135
): NavArea[] {
    if (startArea === undefined) return [];

    const res: NavArea[] = [];

    const list: {
        head?: DoublyLinkedList<NavArea>
        tail?: DoublyLinkedList<NavArea>
    } = {
        head: undefined,
        tail: undefined
    };

    NavArea.makeNewMarker();

    startArea.addToList(list);
    startArea.totalCost = 0;
    startArea.costSoFar = 0;
    startArea.setParent();
    startArea.mark();

    while (list.tail !== undefined) {
        const area = NavArea.popHeadFromList(list);

        if (area.costSoFar > distance) {
            continue;
        }

        res.push(area);
        area.mark();

        for (let dir: NavDirType = 0; dir < NavDirType.NumDirections; ++dir) {
            for (const con of area.connect[dir]) {
                const adjArea = con.area;

                if (adjArea?.isBlocked) {
                    // TODO review this, "blocked" doesn't mean the same thing for us as it did for valve
                    continue;
                }

                if (!adjArea.isMarked()) {
                    adjArea.totalCost = 0;
                    adjArea.setParent(area);

                    // compute approximate distance
                    const distAlong = area.costSoFar + Geometry.distance(adjArea.center, area.center);
                    adjArea.costSoFar = distAlong;
                    adjArea.addToList(list);
                }
            }
        }
    }

    return res;
}

export type NavPathCostFn = (curArea: NavArea, prevArea: NavArea | undefined, length: number) => number;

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
    costFunc: NavPathCostFn,
    maxPathLength = 0,
    ignoreBlockers = false
): { success: boolean, closestArea?: NavArea } {
    let closestArea = startArea;

    startArea.setParent(undefined);
    if (goalArea !== undefined && goalArea.isBlocked && !ignoreBlockers) {
        goalArea = undefined;
    }

    if (goalArea === undefined && goalPos === undefined) {
        return { success: false, closestArea };
    }

    if (startArea === goalArea) {
        return { success: true, closestArea };
    }

    // can't both be undefined, cause we'd've returned
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const actualGoal = goalPos ?? goalArea!.center;

    const list: {
        head?: DoublyLinkedList<NavArea>
        tail?: DoublyLinkedList<NavArea>
    } = {
        head: undefined,
        tail: undefined
    };
    NavArea.makeNewMarker();
    startArea.totalCost = Geometry.distance(startArea.center, actualGoal);
    // console.log(`Total cost: ${startArea.totalCost}`);
    const initialCost = costFunc(startArea, undefined, -1);

    if (initialCost < 0) {
        return { success: false, closestArea };
    }

    // const toString = (navArea: NavArea): string => `{ id: ${navArea.id}, (${navArea.nwCorner.x}, ${navArea.nwCorner.y}) -> (${navArea.seCorner.x}, ${navArea.seCorner.y}) }`;

    // console.log(`Start area: ${toString(startArea)}`);

    startArea.costSoFar = initialCost;
    startArea.pathLengthSoFar = 0;
    startArea.addToList(list);

    // keep track of the area we visit that is closest to the goal
    let closestAreaDist = startArea.totalCost;
    // console.log(`Closest area dist: ${closestAreaDist}`);

    // A* time
    while (list.tail !== undefined) {
        const area = NavArea.popHeadFromList(list);
        // console.log(`Popped area: ${toString(area)}`);

        if (area.isBlocked && !ignoreBlockers) {
            continue;
        }

        if (
            area === goalArea
            || (
                goalArea === undefined
                && area.contains(actualGoal)
            )
        ) {
            // console.log(`done; closest area is ${toString(area)}`);
            // we're done
            return { success: true, closestArea: area };
        }

        let searchIdx = 0;
        let dir = NavDirType.North;
        let floorList = area.connect[NavDirType.North];

        const haveMaxPathLength = maxPathLength > 0;

        // console.log(`Searching connections: ${area.connect.map(v => v.length).join(", ")}`);
        while (true) {
            if (searchIdx >= floorList.length) {
                // next direction
                ++dir;

                if (dir === NavDirType.NumDirections) {
                    // console.log("Finished with connections");
                    // that was the last direction
                    break;
                } else {
                    // console.log(`Finished with direction ${dir - 1}`);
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
            // console.log(`Looking at area: ${toString(newArea)}`);

            ASSERT(newArea !== undefined);
            if (newArea === area.getParent()) {
                continue;
            }
            if (newArea === area) {
                // if you manage to get an area as its own neighbor,
                // damn you messed up somewhere
                continue;
            }
            if (newArea.isBlocked && !ignoreBlockers) {
                continue;
            }

            let newCostSoFar = costFunc(newArea, area, length);
            // console.log(`cost: ${newCostSoFar}`);
            if (Number.isNaN(newCostSoFar) || !Number.isFinite(newCostSoFar)) {
                // bruh
                Logger.warn("Infinity/NaN returned from cost function. Clamped magnitude to 1e30");

                // NaN & inf become 1e30, -inf becomes -1e30
                newCostSoFar = newCostSoFar < 0 ? -1e30 : 1e30;
            }

            if (newCostSoFar < 0) {
                // dead end
                continue;
            }

            // make sure the cost function isn't trolling us
            // A -> B -> C should always cost at least as much as A -> B
            ASSERT(newCostSoFar >= area.costSoFar);

            // okay, now that we're not being trolled, make sure that the very
            // action of "moving to a new nav area" incurs a cost.
            // that way, we don't get stuck running around like morons
            // chasing a tiny cost benefit which might just be an artifact of
            // floating-point precision, a bad cost function, etc
            const minNewCostSoFar = area.costSoFar * 1.00001 + 1e-5;
            newCostSoFar = Numeric.max(newCostSoFar, minNewCostSoFar);
            // console.log(`normalized: ${newCostSoFar}`);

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
                // console.log(`rejecting because of worse cost than is possible (${newArea.costSoFar} <= ${newCostSoFar})`);
                // damn, this node sucks (aka it's a worse path)
                // keep searching
                continue;
            }

            // estimate distance left ot go
            const newCostRemaining = Geometry.distance(newArea.center, actualGoal);
            // console.log(`left: ${newCostRemaining}`);

            // track closest area in case path fails
            if (newCostRemaining < closestAreaDist) {
                // console.log("this is the new closest area");
                closestArea = newArea;
                closestAreaDist = newCostRemaining;
            }

            newArea.costSoFar = newCostSoFar;
            newArea.totalCost = newCostSoFar + newCostRemaining;
            // console.log(`costSoFar: ${newArea.costSoFar} totalCost: ${newArea.totalCost}`);

            if (newArea.isOpen()) {
                // console.log("update");
                newArea.updateOnList(list);
            } else {
                // console.log("add");
                newArea.addToList(list);
            }

            // console.log("List: (head -> tail)");
            // {
            //     ASSERT(list.head?.prev === undefined);
            //     ASSERT(list.tail?.next === undefined);

            //     let a = list.head;
            //     while (a !== undefined) {
            //         console.log(`  ${toString(a.value)} cost = ${a.value.totalCost}`);
            //         ASSERT(a.prev === undefined || a.prev.next === a);
            //         ASSERT(a.next === undefined || a.next.prev === a);
            //         a = a.next;
            //     }
            // }

            newArea.setParent(area, how);
        }

        // console.log("marking 'area' and continuing");
        // we searched this area, so mark it as 'visited'
        area.mark();
    }

    // console.log(`failed: closest area is ${toString(closestArea)}`);
    // welp
    return { success: false, closestArea };
}
