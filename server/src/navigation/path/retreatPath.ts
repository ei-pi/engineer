import { Logger } from "@common/utils/logging";
import { Collision, Geometry } from "@common/utils/math";
import { deleteAndDestroy, type DoublyLinkedList } from "@common/utils/misc";
import { Vec, type Vector } from "@common/utils/vector";
import type { AbstractBot } from "../../bot/core/bot";
import type { BotLocomotion } from "../../bot/core/interfaces/botLocomotion";
import type { GameplayEntity } from "../../bot/core/knownEntity";
import { CountdownTimer } from "../../bot/core/util/countdownTimer";
import { NavArea } from "../navArea";
import type { NavMesh } from "../navMesh";
import { PathFollower } from "./pathFollow";

const nbDebugPath = true;

/**
 * Extension of a {@link PathFollower} for moving away from a threat,
 * periodically recomputing that threat's position (and attempting to
 * steer the path away from it)
 */
export class RetreatPath extends PathFollower {
    protected readonly _throttleTimer: CountdownTimer;
    protected _threat: GameplayEntity | undefined;
    protected _threatPos: Vector;

    constructor(navMesh: NavMesh) {
        super(navMesh);

        this._throttleTimer = new CountdownTimer(navMesh.map.game);
        this._throttleTimer.invalidate();
        this._threat = undefined;
        this._threatPos = Vec.create(0, 0);
    }

    override update(bot: AbstractBot, threat?: GameplayEntity): void {
        if (threat === undefined) return;

        if (threat !== this._threat) {
            // changed threat, repath immediately
            if (nbDebugPath) {
                Logger.log(
                    `${this.navMesh.map.game.now} Bot #${bot.id}: Chase path changed subject changed. (from ${this._threat?.id} to ${threat.id})`
                );
            }

            this.invalidate();
        }

        this.refreshPath(bot, threat);
        super.update(bot);
    }

    getMaxPathLength(): number { return 91.8; }

    override invalidate(): void {
        this._throttleTimer.invalidate();
        this._threat = undefined;
        super.invalidate();
    }

    protected refreshPath(bot: AbstractBot, threat?: GameplayEntity): void {
        if (threat === undefined) {
            if (nbDebugPath) {
                Logger.log(`${this.navMesh.map.game.now} Bot #${bot.id}: Retreat::refreshPath failed: No threat.`);
            }
            return;
        }

        const to = Vec.sub(threat.position, bot.getPosition());
        // TODO play around with these to see what gives best results
        // combos to try: 2.25 & 0.09
        //                2.25 & 0.01
        const minTolerance = 0;
        const toleranceRate = 0.03;

        const tolerance = minTolerance + toleranceRate * Vec.length(to);
        if (
            !this.isValid()
            || Geometry.distanceSquared(threat.position, this.getEndPosition()) > tolerance ** 2
        ) {
            if (!this._throttleTimer.isElapsed()) {
                if (nbDebugPath) {
                    Logger.log(`${this.navMesh.map.game.now} Bot #${bot.id}: Retreat::refreshPath failed: Rate limited.`);
                }
                return;
            }

            this._threat = threat;
            Vec.copyInto(this._threatPos, threat.position);

            const goalArea = new RetreatPathBuilder(
                bot, threat, this.getMaxPathLength()
            ).computePath();

            if (goalArea !== undefined) {
                this.assemblePrecomputedPath(bot, goalArea.center, goalArea);
            } else {
                // everywhere is too far away, so just move directly away
                this.buildTrivialPath(bot, Vec.sub(bot.getPosition(), to));
            }

            this._throttleTimer.start(500);
        }
    }

    override destroy(): void {
        super.destroy();

        this._threat = undefined;

        // @ts-expect-error destructor
        this._throttleTimer = undefined;
        // @ts-expect-error destructor
        this._threatPos = undefined;
    }
}

// basically copy the logic for regular pathing, but flip it
class RetreatPathBuilder {
    protected readonly _me: AbstractBot;
    protected readonly _mover: BotLocomotion;
    protected readonly _threat: GameplayEntity;
    protected readonly _range: number;

    constructor(
        me: AbstractBot,
        threat: GameplayEntity,
        range = 46
    ) {
        this._me = me;
        this._mover = me.getLocomotionInterface();
        this._threat = threat;
        this._range = range;
    }

    computePath(): NavArea | undefined {
        const selfEnt = this._me.getEntity();
        const startArea = selfEnt.lastNavArea;
        const selfPos = selfEnt.position;

        if (startArea === undefined) return;

        const threatPos = this._threat.position;
        const retreatFromArea = startArea.navMesh.getClosestNavArea(threatPos);

        if (retreatFromArea === undefined) return;

        startArea.setParent(undefined);
        const list: {
            head?: DoublyLinkedList<NavArea>
            tail?: DoublyLinkedList<NavArea>
        } = {
            head: undefined,
            tail: undefined
        };
        NavArea.makeNewMarker();

        const initialCost = this.cost(startArea, undefined);
        if (initialCost < 0) return;

        startArea.totalCost = initialCost;
        startArea.addToList(list);

        let farthestArea: NavArea | undefined;
        let farthestRange = 0;

        // Dijkstra's algorithm (since we don't know our goal)
        while (list.tail !== undefined) {
            const area = NavArea.popHeadFromList(list);

            area.mark();

            if (area.isBlocked) {
                continue;
            }

            const adjacents = area.collectAdjacentAreas();
            for (const adj of adjacents) {
                const newArea = adj.area;

                if (
                    newArea.isClosed()
                    || newArea.isBlocked
                    || Geometry.distanceSquared(
                        newArea.center,
                        selfPos
                    ) > this._range
                ) continue;

                const newCost = this.cost(newArea, area);
                if (newCost < 0) continue;

                if (newArea.isOpen() && newArea.totalCost <= newCost) {
                    // already came here, and there's a better path
                    continue;
                }

                // overwrite parent cause we know that we are the cheapest path to 'newArea'
                newArea.setParent(area, adj.how);
                newArea.totalCost = newCost;

                if (newArea.isOpen()) {
                    newArea.updateOnList(list);
                } else {
                    newArea.addToList(list);
                }

                const threatRange = Geometry.distance(newArea.center, threatPos);
                if (threatRange > farthestRange) {
                    farthestArea = newArea;
                    farthestRange = threatRange;
                }
            }

            deleteAndDestroy(adjacents);
        }

        return farthestArea;
    }

    cost(area: NavArea, fromArea?: NavArea): number {
        if (
            this._mover.isAreaTraversable(area)
            || area.isBlocked
        ) {
            return -1;
        }

        let cost = 0;

        const maxRange = 46;
        const dangerDensity = 92;

        if (fromArea === undefined) {
            if (area.contains(this._threat.position)) {
                // threat is in the area with us—maximum danger!!
                cost = 10 * dangerDensity;
            } else {
                // danger proportional to range
                const rangeToThreat = Geometry.distance(this._threat.position, this._me.getEntity().position);

                if (rangeToThreat < maxRange) {
                    cost = dangerDensity * (1 - rangeToThreat / maxRange);
                }
            }
        } else {
            // compute distance traveled along path so far
            let dist = 0;

            const to = Vec.sub(area.center, fromArea.center);
            dist = Vec.length(to);

            cost = dist + fromArea.totalCost;

            // Add in danger cost due to threat
            // Assume straight line between areas and find closest point
            // to the threat along that line segment. The distance between
            // the threat and closest point on the line is the danger cost.

            // path danger is CUMULATIVE
            let dangerCost = fromArea.costSoFar;

            const { point: close, frac: t } = Collision.closestPointOnLineSegment(this._threat.position, area.center, fromArea.center);
            if (t < 0) {
                Vec.copyInto(close, area.center);
            } else if (t > 1) {
                Vec.copyInto(close, fromArea.center);
            }

            const rangeToThreat = Geometry.distance(this._threat.position, close);
            if (rangeToThreat < maxRange) {
                dangerCost = dangerDensity * (1 - (rangeToThreat / maxRange));
            }

            cost += dangerCost;
        }

        return cost;
    }

    destroy(): void {
        // @ts-expect-error destructor
        this._me = undefined;
        // @ts-expect-error destructor
        this._mover = undefined;
        // @ts-expect-error destructor
        this._threat = undefined;
    }
}
