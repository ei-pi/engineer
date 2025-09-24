import { Geometry, Numeric } from "@common/utils/math";
import type { PlayerBot } from "../../bot/bot";
import { RouteType } from "../pathfind";
import type { PathCost } from "./path";

export function makePathCost(
    me: PlayerBot,
    routeType: RouteType,
    blockedCost: { min?: number, mult?: number, allowIndestructibles?: boolean } = {}
): PathCost {
    // base cost of +100% for blocked nav areas, because we'd rather not break stuff if we don't have to
    const blockedMin = blockedCost.min ?? 2;
    // allow callers to specify a custom deterrent/incentive for blocked areas
    const blockedMult = blockedCost.mult ?? 1;

    return (cur, prev, len) => {
        if (prev === undefined) {
            return 0;
        }
        // first area, no cost

        let dist = len > 0 ? len : Geometry.distance(cur.center, prev.center);

        if (cur.isBlocked) {
            // scale the cost of a blocked area by how much stuff there is in it,
            // and how hard that stuff is to break

            // this is a heuristic!
            let totalHp = 0;

            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            for (const obs of cur.blockedBy!) {
                totalHp += obs.health;
                if (blockedCost.allowIndestructibles === false && obs.definition.impenetrable) return -1;
            }

            if (routeType === RouteType.NoObstructions) return -1;

            let baseCost = blockedMin;
            //             ^ base cost of 100%, because we'd still rather not break stuff if we don't have to

            if (routeType === RouteType.Retreat) baseCost = 4;
            // even higher cost for retreat routes

            dist *= blockedMult * Numeric.max(baseCost, totalHp / 50);
        }

        const isWater = cur.isWater;
        const wasWater = prev.isWater;

        const enteringWater = !wasWater && isWater;
        const leavingWater = wasWater && !isWater;
        // discourage water
        // this is a heuristic!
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

            jitter += 3 * Math.cos(me.botId * cur.id * timeFactor);
        }

        if (routeType === RouteType.Safest) {
            if (cur.isInCombat()) {
                dist *= 4 * cur.getCombatIntensity();
            }
        }

        return dist + jitter + prev.costSoFar;
    };
}
