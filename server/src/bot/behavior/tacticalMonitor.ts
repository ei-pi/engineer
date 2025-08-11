import { Explosions } from "@common/definitions/explosions";
import { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { Geometry, Numeric } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { areFriendlyPlayers, areFriendlyTeams } from "@common/utils/tfTeam";
import type { GameObject } from "../../objects/gameObject";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import { PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { CountdownTimer } from "../util/countdownTimer";
import { getBestAdrenalineItem } from "./healingHelper";
import { RetreatReason, RetreatToCover } from "./retreatToCover";
import { ScenarioMonitor } from "./scenarioMonitor";
import { WaitForOopSquadmate } from "./waitForOopSquadmate";

export class TacticalMonitor extends Action<PlayerBot> {
    protected _maintainTimer: CountdownTimer;
    protected _c4CheckTimer: CountdownTimer;

    constructor(actor: PlayerBot) {
        super(actor);

        this._c4CheckTimer = new CountdownTimer(actor.game);
        this._maintainTimer = new CountdownTimer(actor.game);
    }

    override initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined { return new ScenarioMonitor(me); }

    protected monitorArmedC4(): void {
        if (!this._c4CheckTimer.isElapsed()) return;
        const me = this.actor;

        this._c4CheckTimer.start(randomFloat(300, 1e3));
        const c4s = me.player.c4s;

        if (c4s.size === 0) return;
        const knownVector = me.getVisionInterface().collectKnownEntities();

        const areFriends = (a: GameObject, b: GameObject): boolean => {
            if (a.isPlayer && b.isPlayer) return areFriendlyPlayers(a, b);
            if ("tfTeam" in a && "tfTeam" in b) return areFriendlyTeams(a.tfTeam, b.tfTeam);
            return true;
        };

        let sqBlastRadius: number;
        {
            const explosionDef = Explosions.fromStringSafe(c4s.values().next().value?.definition.detonation.explosion ?? "");

            if (explosionDef !== undefined) {
                sqBlastRadius = (explosionDef.radius.min + explosionDef.radius.max) ** 2 / 4;
            } else {
                // pick something random but reasonable
                sqBlastRadius = 15 ** 2;
            }
        }

        for (const { owner, position } of c4s) {
            for (const ent of knownVector) {
                if (
                    ent.target === undefined
                    || ent.isObsolete()
                    || areFriends(owner, ent.target)
                ) continue;

                if (Geometry.distanceSquared(ent.lastKnownPosition, position) < sqBlastRadius) {
                    me.pressC4Button();
                    return;
                }
            }
        }
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const intent = me.getIntentionInterface();

        const ent = me.player;
        const currentThreat = me.getVisionInterface().getPrimaryThreat();
        if (intent.shouldRetreat(me) === QueryResult.Yes) {
            const urgent = PlayerBot.getStrength(ent) < 0.2;
            return this.SuspendFor(
                new RetreatToCover(
                    me,
                    {
                        hideFrom: currentThreat?.lastKnownPosition,
                        maxRange: 100,
                        reason: urgent
                            ? RetreatReason.Urgency
                            : RetreatReason.Spacing
                    }
                ),
                `Retreating…${urgent ? " (urgent!)" : ""}`
            );
        }

        const isAvailable = me.getIntentionInterface().shouldHurry(me) !== QueryResult.Yes && !me.hasThreat();

        // use adrenaline items if we can, unless we're in a hurry
        if (isAvailable && this._maintainTimer.isElapsed()) {
            this._maintainTimer.start(randomFloat(300, 500));

            if (
                !ent.tfIsHauling
                && !ent.tfChargingShot
                && !ent.tfPdaActive
                && !ent.tfEurekaEffectTeleporting
                && !ent.isUsingHealingItem()
            ) {
                const adren = getBestAdrenalineItem(me, "sustain", false);
                if (adren !== undefined) {
                    me.useHealingItem(adren);
                }
            }
        }

        if (
            currentThreat !== undefined
            && ent.isUsingHealingItem()
            && me.isImmediateThreat(currentThreat)
        ) {
            ent.action?.cancel();
        }

        this.monitorArmedC4();
        me.updateDelayedThreatNotices();

        if (me.getSquad()?.isLeader(me) && me.getSquad()?.shouldSquadLeaderWaitForFormation()) {
            return this.SuspendFor(new WaitForOopSquadmate(me), "Waiting for squadmates to get back in formation");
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

        const out = { selfStrength: -1 };
        const aggression = Numeric.clamp(me.aggressionVsTarget(threatEnt, out) * me.aggression, 0, 1);

        if (out.selfStrength < 0.1) return QueryResult.Yes; // too weak

        if (aggression < 0.2) return QueryResult.Yes;
        if (aggression > 0.8) return QueryResult.No;

        return QueryResult.Undefined;
    }

    override getName(): string { return "TacticalMonitor"; }
}
