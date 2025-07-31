import { pickRandomInArray } from "@common/utils/random";
import type { NavArea } from "../../../navigation/navArea";
import { makePathCost } from "../../../navigation/path/functors";
import { PathFollower } from "../../../navigation/path/pathFollow";
import { RouteType } from "../../../navigation/pathfind";
import { Action } from "../../core/action";
import type { ActionResult, Behavior, EventDesiredResult } from "../../core/behavior";
import { CountdownTimer } from "../../core/util/countdownTimer";
import { Difficulty, type PlayerBot } from "../playerBot";
import { BotAttack } from "./botAttack";

export class SeekAndDestroy extends Action<PlayerBot> {
    protected _giveUpTimer!: CountdownTimer;

    private readonly _duration: number | undefined;

    protected _goalArea: NavArea | undefined;

    protected _path!: PathFollower;
    protected _repathTimer!: CountdownTimer;

    constructor(duration = -1) {
        super();

        this._duration = undefined;
        if (duration > 0) {
            this._duration = duration;
        }

        this._goalArea = undefined;
    }

    override invokeOnStart(
        me: PlayerBot,
        behavior: Behavior<PlayerBot>,
        priorAction?: Action<PlayerBot>,
        buriedUnderMeAction?: Action<PlayerBot>
    ): ActionResult<PlayerBot> {
        this._path = new PathFollower(me.game.map.navMesh);
        this._giveUpTimer = new CountdownTimer(me.game);
        this._repathTimer = new CountdownTimer(me.game);

        if (this._duration !== undefined) {
            this._giveUpTimer.start(this._duration);
        }

        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    override onStart(me: PlayerBot, priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this.recomputeSeekPath(me);

        if (this._giveUpTimer.hasStarted()) {
            this._giveUpTimer.reset();
        }

        return this.Continue();
    }

    getEngageRange(me: PlayerBot): number {
        switch (me.difficulty) {
            case Difficulty.Easy:
            case Difficulty.Normal: return 90;
            case Difficulty.Hard: return 150;
            case Difficulty.Expert: return 180;
            case Difficulty.Cheating: return Infinity;
        }
    }

    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        if (this._giveUpTimer.hasStarted() && this._giveUpTimer.isElapsed()) {
            return this.Done("Behavior duration elapsed");
        }

        const threat = me.getVisionInterface().getPrimaryKnownThreat();
        if (threat !== undefined) {
            const engageRange = this.getEngageRange(me);

            if (me.isRangeLessThan(threat.lastKnownPosition, engageRange)) {
                return this.SuspendFor(new BotAttack(), "Going after an enemy");
            }
        }

        if (!me.isAttackingHindrance()) {
            const toReload = me.findNonFullGun();
            if (toReload === undefined) {
                me.switchTo(2);
            } else {
                me.switchTo(toReload);
                me.pressReloadButton();
            }
        }

        this._path.update(me);

        if (
            me.getLocomotionInterface().getStuckDuration() > 1e3
            || (!this._path.isValid() && this._repathTimer.isElapsed())
        ) {
            this._repathTimer.start(1e3);
            this.recomputeSeekPath(me);
        }

        return this.Continue();
    }

    override onResume(me: PlayerBot, interruptingAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this.recomputeSeekPath(me);
        return this.Continue();
    }

    override invokeStuck(me: PlayerBot): EventDesiredResult<PlayerBot> {
        this.recomputeSeekPath(me);
        return this.tryContinue();
    }

    override invokeMoveToSuccess(me: PlayerBot): EventDesiredResult<PlayerBot> {
        this.recomputeSeekPath(me);
        return this.tryContinue();
    }

    override invokeMoveToFailure(me: PlayerBot): EventDesiredResult<PlayerBot> {
        this.recomputeSeekPath(me);
        return this.tryContinue();
    }

    protected recomputeSeekPath(me: PlayerBot): void {
        this._goalArea = this.chooseGoalArea(me);

        if (this._goalArea !== undefined) {
            this._path.computeToPos(
                me,
                this._goalArea.center,
                makePathCost(me, RouteType.Safest)
            );
        } else {
            this._path.invalidate();
        }
    }

    protected chooseGoalArea(me: PlayerBot): NavArea | undefined {
        // TODO improve this, this just makes the bot wander
        // that's not _bad_ per se, but maybe we can tell the bot to visit hotspots?
        return pickRandomInArray(me.game.map.navMesh.navAreas.filter(a => !a.isWater && !a.isBlocked));
    }

    override getName(): string { return "SeekAndDestroy"; }
}
