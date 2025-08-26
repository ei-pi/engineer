import { Explosions } from "@common/definitions/explosions";
import { Geometry } from "@common/utils/math";
import { randomFloat } from "@common/utils/random";
import { areFriendlyPlayers, areFriendlyTeams } from "@common/utils/tfTeam";
import type { GameObject } from "../../objects/gameObject";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import type { PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { CountdownTimer } from "../util/countdownTimer";
import { HoldPosition } from "./holdPosition";
import { RetreatToCover } from "./retreatToCover";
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
                    ent.isObsolete()
                    || areFriends(owner, ent.target)
                ) continue;

                if (Geometry.distanceSquared(ent.lastKnownPosition, position) < sqBlastRadius) {
                    me.pressC4Button();
                    return;
                }
            }
        }
    }

    override onSuspend(interruptingAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this.actor.downtime.invalidateIfTerminated("interrupted");
        return this.Continue();
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const intent = me.getIntentionInterface();

        const ent = me.player;
        const currentThreat = me.getVisionInterface().getPrimaryThreat();

        const { defend: shouldDefend, retreat: shouldRetreat } = intent.shouldBeDefensive(me);
        if (shouldRetreat === QueryResult.Yes) {
            return this.SuspendFor(
                new RetreatToCover(
                    me,
                    { hideFrom: currentThreat?.lastKnownPosition }
                ),
                "Retreating…"
            );
        } else if (
            ent.inventory.getWeapon(0)?.ammoEmpty() !== false
            && ent.inventory.getWeapon(1)?.ammoEmpty() !== false
            && shouldRetreat !== QueryResult.No
        ) {
            return this.SuspendFor(
                new RetreatToCover(
                    me,
                    { hideFrom: me.getVisionInterface().getPrimaryKnownThreat()?.lastKnownPosition }
                ),
                "All our guns are empty! Retreating to cover to reload"
            );
        }

        if (shouldDefend === QueryResult.Yes) {
            return this.SuspendFor(
                new HoldPosition(me, { scanRange: 50 }),
                "Need to be defensive"
            );
        }

        const isAvailable = me.getIntentionInterface().shouldHurry(me) !== QueryResult.Yes
            && currentThreat === undefined; // < we only manage passive downtime; active downtime is managed by things like BotAttack, etc

        if (isAvailable && this._maintainTimer.isElapsed()) {
            this._maintainTimer.start(randomFloat(300, 500));

            if (me.downtime.invalidateIfTerminated()) {
                me.downtime.startNextHandle("Downtime from tactical monitor");
            }
        } else {
            me.downtime.invalidateIfDone();
        }

        this.monitorArmedC4();
        me.updateDelayedThreatNotices();

        if (me.getSquad()?.isLeader(me) && me.getSquad()?.shouldSquadLeaderWaitForFormation()) {
            return this.SuspendFor(new WaitForOopSquadmate(me), "Waiting for squadmates to get back in formation");
        }

        return this.Continue();
    }

    override getName(): string { return "TacticalMonitor"; }

    override destroy(): void {
        super.destroy();

        // @ts-expect-error destructor
        this._maintainTimer = undefined;
        // @ts-expect-error destructor
        this._c4CheckTimer = undefined;
    }
}
