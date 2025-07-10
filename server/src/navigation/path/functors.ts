import { Geometry } from "@common/utils/math";
import type { AbstractBot } from "../../bot/core/bot";
import { RouteType } from "../pathfind";
import type { PathCost } from "./path";

export function makePathCost(me: AbstractBot, routeType: RouteType): PathCost {
    const mover = me.getLocomotionInterface();

    return (cur, prev, len) => {
        if (prev === undefined) {
            return 0;
        }
        // first area, no cost

        if (!mover.isAreaTraversable(cur)) {
            return -1;
        }

        let dist = len > 0 ? len : Geometry.distance(cur.center, prev.center);

        const isWater = cur.isWater;
        const wasWater = prev.isWater;

        const enteringWater = !wasWater && isWater;
        const leavingWater = wasWater && !isWater;
        switch (true) {
            case enteringWater: {
                dist *= 1.5;
                break;
            }
            case isWater: {
                dist *= 1.4;
                break;
            }
            case leavingWater: {
                dist *= 0.9;
                break;
            }
        }

        // random penalty to add variance
        let jitter = 0;
        if (routeType === RouteType.Default) {
            // makes the bot choose new paths once in a while
            const timeFactor = ((Date.now() / 1e4) | 0) + 1;

            jitter += 3 * Math.cos(me.id * cur.id * timeFactor);
        }

        if (routeType === RouteType.Safest) {
            if (cur.isInCombat()) {
                dist *= 4 * cur.getCombatIntensity();
            }
        }

        return dist + jitter + prev.costSoFar;
    };
}
