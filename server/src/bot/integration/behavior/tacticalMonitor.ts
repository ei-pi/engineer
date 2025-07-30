import { Explosions } from "@common/definitions/explosions";
import { Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { Action } from "../../core/action";
import type { ActionResult, Behavior } from "../../core/behavior";
import { QueryResult } from "../../core/contextQuery";
import { CountdownTimer } from "../../core/util/countdownTimer";
import { Difficulty, type PlayerBot } from "../playerBot";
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
        const shouldRetreat = me.getIntentionInterface().shouldRetreat(me);

        const ent = me.getEntity();
        if (shouldRetreat !== QueryResult.No) {
            if (!ent.invulnerable) {
                if (me.difficulty >= Difficulty.Hard) {
                    const activeWeapon = ent.inventory.activeWeapon;
                    if (
                        activeWeapon.isGun
                        && activeWeapon.ammo <= 1
                        && (activeWeapon.definition.shotsPerReload !== undefined || !activeWeapon.definition.reloadFullOnEmpty)
                    ) {
                        // we have a mag-fed gun that's low on ammo, we should retreat to reload
                        // TODO or at higher level AI, place a higher focus on dodging enemy fire
                        return this.SuspendFor(
                            new RetreatToCover({
                                hideFrom: me.getVisionInterface().getPrimaryKnownThreat()?.lastKnownPosition,
                                maxRange: 300,
                                reason: RetreatReason.Reload
                            }),
                            "Retreating to cover to reload"
                        );
                    }
                }
            }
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

    override getName(): string { return "TacticalMonitor"; }
}
