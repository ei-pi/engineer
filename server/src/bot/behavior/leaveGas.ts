import { Action } from "@bot/action";
import type { EventDesiredResult } from "@bot/behavior";
import { EventResultPriorityType, type ActionResult } from "@bot/behavior";
import type { PlayerBot } from "@bot/bot";
import { CountdownTimer } from "@bot/util/countdownTimer";
import { Geometry } from "@common/utils/math";
import type { OpenGoalFinalizer, Path, PathOpenGoalSelector } from "@nav/path/path";
import { PathFollower } from "@nav/path/pathFollow";
import type { Gas } from "../../gas";
import { ASSERT } from "../../utils/debug";
import { makePathCost } from "@nav/path/functors";
import { RouteType } from "@nav/pathfind";
import { randomPointInsideCircle } from "@common/utils/random";
import { QueryResult } from "@bot/contextQuery";

export const selector = (gas: Gas): PathOpenGoalSelector => (currentGoal, newArea) => {
    if (currentGoal === undefined) return newArea;
    if (gas.isInGas(newArea.center)) return currentGoal;

    if (Geometry.distanceSquared(gas.currentPosition, currentGoal.center) < Geometry.distanceSquared(gas.currentPosition, newArea.center)) {
        return currentGoal;
    }
    return newArea;
};

export const finalizer = (gas: Gas, safetyThreshold: number): OpenGoalFinalizer => goal => {
    if (goal === undefined) return false;
    if (gas.newRadius <= 0) {
        // final circle, just task to be as close to the center as possible
        return false;
    }

    const dist = gas.distanceFromSafeZone(goal.center);
    if (dist > 0) return false;

    return -dist > (1 - safetyThreshold) * gas.newRadius;
};

export class LeaveGas extends Action<PlayerBot> {
    protected _escapePath: PathFollower;
    protected _repathTimer: CountdownTimer;

    safetyThreshold: number;

    constructor(
        actor: PlayerBot,
        {
            safetyThreshold
        }: {
            safetyThreshold?: number
        } = {}
    ) {
        super(actor);

        this._escapePath = new PathFollower(actor.game.map.navMesh);
        this._repathTimer = new CountdownTimer(actor.game);
        this.safetyThreshold = safetyThreshold ?? 0.9;

        DEBUG: ASSERT(0 < this.safetyThreshold && this.safetyThreshold < 1, `LeaveGas: Bad safety threshold, should be ]0, 1[, got ${this.safetyThreshold}`);
    }

    override onStart(): ActionResult<PlayerBot> {
        if (!this.actor.game.gas.isInGas(this.actor.position)) {
            return this.Done("Not in gas");
        }

        return this.Continue();
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const gas = me.game.gas;

        const cost = makePathCost(me, RouteType.Fastest, { min: 3, mult: 1.25 });
        //                                                 ^^^^^^^^^^^^^^^^^^ magic
        if (!this._escapePath.isValid()) {
            if (!this._repathTimer.hasStarted()) {
                this._repathTimer.start(500);
            } else if (this._repathTimer.isElapsed()) {
                this._escapePath.computeToPos(
                    me,
                    randomPointInsideCircle(gas.currentPosition, gas.newRadius * this.safetyThreshold),
                    cost,
                    0, true, false
                );
            } else {
                this._escapePath.computeWithOpenGoal(
                    me,
                    cost,
                    selector(gas),
                    finalizer(gas, this.safetyThreshold)
                );
            }
        }

        this._escapePath.update(me);

        const stuckDuration = me.getLocomotionInterface().getStuckDuration();
        if (
            stuckDuration > 1e3
            || (!this._escapePath.isValid() && this._repathTimer.isElapsed())
        ) {
            this._repathTimer.start(1e3);

            if (stuckDuration > 2e3) {
                if (!gas.isInGas(me.position)) {
                    return this.Done("Stuck, but not in gas");
                }
                me.pressRandomMovementKey();
            }
        }

        return this.Continue();
    }

    override invokeMoveToSuccess(path: Path): EventDesiredResult<PlayerBot> {
        if (path === this._escapePath) {
            const me = this.actor;
            if (!me.game.gas.isInGas(me.position)) {
                return this.tryDone(EventResultPriorityType.None, "Not in gas anymore");
            }
        }

        return super.invokeMoveToSuccess(path);
    }

    override invokeMoveToFailure(path: Path): EventDesiredResult<PlayerBot> {
        if (path === this._escapePath) {
            const me = this.actor;
            if (!me.game.gas.isInGas(me.position)) {
                return this.tryDone(EventResultPriorityType.None, "Not in gas anymore");
            }
        }

        return super.invokeMoveToSuccess(path);
    }

    override shouldHurry(me: PlayerBot): QueryResult {
        return QueryResult.Yes;
    }

    override destroy(): void {
        super.destroy();

        this._escapePath.destroy();
    }

    override getName(): string { return "LeaveGas"; }
}
