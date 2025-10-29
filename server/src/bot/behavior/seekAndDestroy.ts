import { Logger } from "@common/utils/logging";
import { pickRandomInArray } from "@common/utils/random";
import type { NavArea } from "@nav/navArea";
import { makePathCost } from "@nav/path/functors";
import type { MoveToFailureReason, Path } from "@nav/path/path";
import { PathFollower } from "@nav/path/pathFollow";
import { RouteType } from "@nav/pathfind";
import { Action } from "../action";
import type { ActionResult, EventDesiredResult } from "../behavior";
import { Difficulty, type PlayerBot } from "../bot";
import { nb_debug_path } from "../debugControl";
import { CountdownTimer } from "../util/countdownTimer";
import { BotAttack } from "./botAttack";
import { LeaveGas } from "./leaveGas";

export class SeekAndDestroy extends Action<PlayerBot> {
    protected _giveUpTimer: CountdownTimer;

    protected _goalArea: NavArea | undefined;

    protected _path: PathFollower;
    protected _repathTimer: CountdownTimer;

    constructor(actor: PlayerBot, duration = -1) {
        super(actor);

        this._goalArea = undefined;
        this._path = new PathFollower(actor.game.map.navMesh);
        this._giveUpTimer = new CountdownTimer(actor.game);
        this._repathTimer = new CountdownTimer(actor.game);

        if (duration > 0) {
            this._giveUpTimer.start(duration);
        }
    }

    override onStart(): ActionResult<PlayerBot> {
        this.recomputeSeekPath("start");

        if (this._giveUpTimer.hasStarted()) {
            this._giveUpTimer.reset();
        }

        return this.Continue();
    }

    static getEngageRange(me: PlayerBot): number {
        switch (me.difficulty) {
            case Difficulty.Easy:
            case Difficulty.Normal: return 90;
            case Difficulty.Hard: return 150;
            case Difficulty.Expert: return 180;
            case Difficulty.Cheating: return Infinity;
        }
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;

        if (this._giveUpTimer.hasStarted() && this._giveUpTimer.isElapsed()) {
            return this.Done("Behavior duration elapsed");
        }

        const threat = me.getVisionInterface().getPrimaryKnownThreat();
        if (threat !== undefined) {
            const engageRange = SeekAndDestroy.getEngageRange(me);

            if (
                me.isCheating
                || me.isRangeLessThan(threat.lastKnownPosition, engageRange)
            ) {
                return this.SuspendFor(new BotAttack(me), "Going after an enemy");
            }
        }

        this._path.update(me);

        const stuckDuration = me.getLocomotionInterface().getStuckDuration();
        if (
            stuckDuration > 1e3
            || (!this._path.isValid() && this._repathTimer.isElapsed())
        ) {
            this._repathTimer.start(1e3);

            if (stuckDuration > 2e3) {
                me.pressRandomMovementKey();
            }
            this.recomputeSeekPath("path invalid, repath timer elapsed, or stuck for too long");
        }

        if (me.game.gas.isInGas(me.position)) {
            this._path.invalidate();
            this._repathTimer.invalidate();
            return this.SuspendFor(new LeaveGas(me), "Moving to safe zone");
        }

        return this.Continue();
    }

    override onResume(): ActionResult<PlayerBot> {
        this.recomputeSeekPath("resumed");
        return this.Continue();
    }

    override invokeStuck(): EventDesiredResult<PlayerBot> {
        this.recomputeSeekPath("stuck");
        return this.tryContinue();
    }

    override invokeMoveToSuccess(): EventDesiredResult<PlayerBot> {
        this.recomputeSeekPath("move-to success");
        return this.tryContinue();
    }

    override invokeMoveToFailure(path: Path, reason: MoveToFailureReason): EventDesiredResult<PlayerBot> {
        this.recomputeSeekPath(`move-to failure (${reason})`);
        return this.tryContinue();
    }

    protected recomputeSeekPath(why?: string): void {
        const me = this.actor;
        this._goalArea = SeekAndDestroy.chooseGoalArea(me);

        if (this._goalArea !== undefined) {
            if (nb_debug_path) {
                Logger.log(`${me.game.now}: ${me.botId} repath from s&d (${why})`);
            }

            this._path.computeToPos(
                me,
                this._goalArea.center,
                makePathCost(me, RouteType.Safest, { allowIndestructibles: false })
            );
        } else {
            if (nb_debug_path) {
                Logger.log(`${me.game.now}: ${me.botId} repath from s&d FAILED (${why})`);
            }

            this._path.invalidate();
        }
    }

    protected static chooseGoalArea(me: PlayerBot): NavArea | undefined {
        const game = me.game;

        // TODO improve this, this just makes the bot wander
        // that's not _bad_ per se, but maybe we can tell the bot to visit hotspots?
        const areas = game.map.navMesh.navAreas
            .filter(a => {
                if (a.isWater || a.isBlocked) return false;

                return !game.gas.isInGas(a.center);
            });
        return pickRandomInArray(areas);
    }

    override getName(): string { return "SeekAndDestroy"; }

    override destroy(): void {
        super.destroy();

        // @ts-expect-error destructor
        this._giveUpTimer = undefined;
        this._goalArea = undefined;
        this._path.destroy();

        // @ts-expect-error destructor
        this._path = undefined;

        // @ts-expect-error destructor
        this._repathTimer = undefined;
    }
}
