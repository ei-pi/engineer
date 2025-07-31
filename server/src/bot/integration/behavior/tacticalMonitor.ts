import { Explosions } from "@common/definitions/explosions";
import { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { Geometry, Numeric } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { Action } from "../../core/action";
import type { ActionResult, Behavior } from "../../core/behavior";
import { QueryResult } from "../../core/contextQuery";
import { CountdownTimer } from "../../core/util/countdownTimer";
import { PlayerBot } from "../playerBot";
import { RetreatReason, RetreatToCover } from "./retreatToCover";
import { ScenarioMonitor } from "./scenarioMonitor";
import { WaitForOopSquadmate } from "./waitForOopSquadmate";

export class TacticalMonitor extends Action<PlayerBot> {
    protected _maintainTimer!: CountdownTimer;

    protected _c4CheckTimer!: CountdownTimer;

    protected monitorArmedC4(me: PlayerBot): void {
        if (!this._c4CheckTimer.isElapsed()) return;

        this._c4CheckTimer.start(randomFloat(300, 1e3));
        const c4s = [...me.getEntity().c4s];

        if (c4s.length === 0) return;
        const knownVector = me.getVisionInterface().collectKnownEntities();

        // const areFriends = (a: GameObject, b: GameObject): boolean => {
        //     if (a.isPlayer && b.isPlayer) return areFriendlyPlayers(a, b);
        //     if ("tfTeam" in a && "tfTeam" in b) return areFriendlyTeams(a.tfTeam, b.tfTeam);
        //     return true;
        // };

        let sqBlastRadius: number;
        {
            const explosionDef = Explosions.fromStringSafe(c4s[0].definition.detonation.explosion ?? "");

            if (explosionDef !== undefined) {
                sqBlastRadius = (explosionDef.radius.min + explosionDef.radius.max) ** 2 / 4;
            } else {
                // pick something random but reasonable
                sqBlastRadius = 15 ** 2;
            }
        }

        for (const { /* owner, */ position } of c4s) {
            for (const ent of knownVector) {
                if (
                    ent.target === undefined
                    || ent.isObsolete()
                    // || areFriends(owner, ent.target)
                ) continue;

                if (Geometry.distanceSquared(ent.lastKnownPosition, position) < sqBlastRadius) {
                    me.pressC4Button();
                    return;
                }
            }
        }
    }

    override invokeOnStart(
        me: PlayerBot,
        behavior: Behavior<PlayerBot>,
        priorAction?: Action<PlayerBot>,
        buriedUnderMeAction?: Action<PlayerBot>
    ): ActionResult<PlayerBot> {
        this._c4CheckTimer = new CountdownTimer(me.game);
        this._maintainTimer = new CountdownTimer(me.game);

        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined {
        return new ScenarioMonitor();
    }

    onStart(me: PlayerBot, priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        return this.Continue();
    }

    update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        const intent = me.getIntentionInterface();
        const shouldRetreat = intent.shouldRetreat(me);

        const ent = me.getEntity();
        if (shouldRetreat === QueryResult.Yes) {
            return this.SuspendFor(
                new RetreatToCover({
                    hideFrom: me.getVisionInterface().getPrimaryThreat()?.lastKnownPosition,
                    maxRange: 300,
                    reason: PlayerBot.getStrength(ent) < 0.2
                        ? RetreatReason.Urgency
                        : RetreatReason.None
                }),
                "Retreating…"
            );
        }

        const isAvailable = me.getIntentionInterface().shouldHurry(me) !== QueryResult.Yes;

        // use adrenaline items unless we're in a hurry
        if (isAvailable && this._maintainTimer.isElapsed()) {
            this._maintainTimer.start(randomFloat(300, 500));

            // const adren = UseAdrenalineItem.getBestAdrenalineItem(me);
            // if (adren !== undefined) {
            //     return this.SuspendFor(new UseAdrenalineItem(), "Topping off adrenaline");
            // }
        }

        this.monitorArmedC4(me);
        me.updateDelayedThreatNotices();

        if (me.getSquad()?.isLeader(me) && me.getSquad()?.shouldSquadLeaderWaitForFormation()) {
            return this.SuspendFor(new WaitForOopSquadmate(), "Waiting for squadmates to get back in formation");
        }

        return this.Continue();
    }

    override shouldRetreat(me: PlayerBot): QueryResult {
        const threat = me.getVisionInterface().getPrimaryThreat();
        const threatEnt = threat?.target;

        if (threat === undefined || threatEnt === undefined) return QueryResult.Undefined;
        if (threatEnt.isTFBuilding) {
            if (me.isImmediateThreat(threat)) {
                return QueryResult.Yes;
            }

            return threatEnt.tag === TFBuildingType.Sentry
                ? QueryResult.Undefined
                : QueryResult.No;
        }

        if (PlayerBot.getStrength(me.getEntity()) < 0.1) return QueryResult.Yes; // too weak

        const aggression = Numeric.clamp(me.aggressionVsTarget(threatEnt) * me.aggression, 0, 1);

        if (aggression < 0.2) return QueryResult.Yes;
        if (aggression > 0.8) return QueryResult.No;

        return QueryResult.Undefined;
    }

    override getName(): string { return "TacticalMonitor"; }
}
