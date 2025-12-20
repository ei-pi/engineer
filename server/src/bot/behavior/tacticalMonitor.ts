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
import { DelegationManager } from "./delegationManager";

export class TacticalMonitor extends Action<PlayerBot> {
    protected _maintainTimer: CountdownTimer;
    protected _c4CheckTimer: CountdownTimer;

    protected _delegator: DelegationManager<PlayerBot>;
    protected _currentDelegate?: DelegateTypes;

    constructor(actor: PlayerBot) {
        super(actor);

        this._c4CheckTimer = new CountdownTimer(actor.game);
        this._maintainTimer = new CountdownTimer(actor.game);
        this._delegator = new DelegationManager(actor);
        this._currentDelegate = undefined;
    }

    override initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined { return new ScenarioMonitor(me); }

    protected monitorArmedC4(): void {
        if (!this._c4CheckTimer.isElapsed()) return;
        const me = this.actor;

        this._c4CheckTimer.start(randomFloat(300, 1e3));
        const c4s = me.c4s;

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

    override onSuspend(): ActionResult<PlayerBot> {
        this.actor.downtime.invalidateIfTerminated("interrupted");
        return this.Continue();
    }

    override onResume(
        interruptingAction?: Action<PlayerBot>
    ): ActionResult<PlayerBot> {
        if (
            interruptingAction?.isGrounded === true
            && this._currentDelegate !== undefined
        ) {
            this._delegator.addFailedDelegate(this._currentDelegate);
            this._currentDelegate = undefined;
        }

        return this.Continue();
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const currentThreat = me.getVisionInterface().getPrimaryThreat();

        this._delegator.releaseExpiredFailures();

        const defensiveAction = this.pickDefensiveAction(me);

        if (defensiveAction !== undefined) {
            return defensiveAction;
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

    private pickDefensiveAction(
        bot: PlayerBot
    ): ActionResult<PlayerBot> | undefined {
        const currentThreat = bot.getVisionInterface().getPrimaryThreat();
        const { defend: shouldDefend, retreat: shouldRetreat } = bot.getIntentionInterface().shouldBeDefensive(bot);

        if (
            shouldRetreat === QueryResult.Yes
            && this._delegator.delegateAvailable(DelegateTypes.Retreat)
        ) {
            this._currentDelegate = DelegateTypes.Retreat;
            return this.SuspendFor(
                new RetreatToCover(
                    bot,
                    { hideFrom: currentThreat?.lastKnownPosition }
                ),
                "Retreating…"
            );
        } else if (
            bot.inventory.getWeapon(0)?.ammoEmpty() !== false
            && bot.inventory.getWeapon(1)?.ammoEmpty() !== false
            && shouldRetreat !== QueryResult.No
            && this._delegator.delegateAvailable(DelegateTypes.Reload)
        ) {
            this._currentDelegate = DelegateTypes.Reload;
            return this.SuspendFor(
                new RetreatToCover(
                    bot,
                    { hideFrom: bot.getVisionInterface().getPrimaryKnownThreat()?.lastKnownPosition }
                ),
                "All our guns are empty! Retreating to cover to reload"
            );
        }

        if (
            shouldDefend === QueryResult.Yes
            && this._delegator.delegateAvailable(DelegateTypes.HoldPos)
        ) {
            this._currentDelegate = DelegateTypes.HoldPos;
            return this.SuspendFor(
                new HoldPosition(bot, { scanRange: 50 }),
                "Need to be defensive"
            );
        }
    }

    override getName(): string { return "TacticalMonitor"; }

    override destroy(): void {
        super.destroy();

        // @ts-expect-error destructor
        this._maintainTimer = undefined;
        // @ts-expect-error destructor
        this._c4CheckTimer = undefined;

        this._delegator.destroy();
    }
}

enum DelegateTypes {
    Retreat,
    Reload,
    HoldPos
}
