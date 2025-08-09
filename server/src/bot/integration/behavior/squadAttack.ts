import { ChasePath } from "@nav/path/chasePath";
import { makePathCost } from "@nav/path/functors";
import { PathFollower } from "@nav/path/pathFollow";
import { RouteType } from "@nav/pathfind";
import { Action } from "../../core/action";
import type { ActionResult, EventDesiredResult } from "../../core/behavior";
import type { AbstractBot } from "../../core/bot";
import { QueryResult } from "../../core/contextQuery";
import { nb_squad_radius } from "../../core/debugControl";
import type { GameplayEntity } from "../../core/knownEntity";
import { CountdownTimer } from "../../core/util/countdownTimer";
import type { PlayerBot } from "../playerBot";

export class SquadAttack extends Action<PlayerBot> {
    protected _victim: GameplayEntity | undefined;
    protected _victimConsider: CountdownTimer;
    protected _path: PathFollower;
    protected _chasePath: ChasePath;

    constructor(actor: PlayerBot) {
        super(actor);

        this._victimConsider = new CountdownTimer(actor.game);
        this._path = new PathFollower(actor.game.map.navMesh);
        this._chasePath = new ChasePath(actor.game.map.navMesh);
        this._victim = undefined;
    }

    override onStart(priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._victim = undefined;
        return this.Continue();
    }

    override update(interval: number): ActionResult<PlayerBot> {
        const me = this.actor;

        if (!me.isInASquad()) {
            return this.Done("Not in a squad");
        }

        const leader = this.getSquadLeader(me);
        const leaderEnt = leader?.getEntity();

        if (this._victim === undefined || this._victimConsider.isElapsed()) {
            this._victimConsider.start(3e3);
            // TODO pick new victim
        }

        if (this._victim !== undefined) {
            const iAmLeader = me === leader;

            const cost = makePathCost(me, RouteType.Fastest);

            if (
                me.isRangeGreaterThan(this._victim.position, 46)
                || !me.getVisionInterface().isAbleToSee(this._victim)
            ) {
                if (
                    iAmLeader
                    || me.isRangeLessThan(this._victim, nb_squad_radius)
                ) {
                    // update chase path
                    this._chasePath.update(me, this._victim, cost);
                }
            }

            if (
                !iAmLeader
                && me.isRangeGreaterThan(leaderEnt, 1.25 * nb_squad_radius)
            ) {
                // return to leader
                this._chasePath.update(me, leader?.getEntity(), cost);
            }
        }

        return this.Continue();
    }

    protected getSquadLeader(me: PlayerBot): PlayerBot | undefined {
        let leader: PlayerBot | undefined;
        let leaderSpeed = Infinity;

        const squad = me.getSquad();
        if (squad === undefined) return;

        for (const member of squad.getMembers()) {
            const speed = member.getLocomotionInterface().getRunSpeed();

            if (speed < leaderSpeed) {
                leaderSpeed = speed;
                leader = member;
            }
        }

        return leader;
    }

    override onResume(interruptingAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._path.invalidate();
        return this.Continue();
    }

    override invokeStuck(): EventDesiredResult<PlayerBot> {
        this._path.invalidate();
        return this.tryContinue();
    }

    override shouldRetreat(me: AbstractBot): QueryResult { return QueryResult.No; }
    override getName(): string { return "SquadAttack"; }
}
