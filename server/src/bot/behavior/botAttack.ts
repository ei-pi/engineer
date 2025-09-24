import { Numeric } from "@common/utils/math";
import { random } from "@common/utils/random";
import { ChasePath } from "@nav/path/chasePath";
import { makePathCost } from "@nav/path/functors";
import { PathFollower } from "@nav/path/pathFollow";
import { RetreatPath } from "@nav/path/retreatPath";
import { RouteType } from "@nav/pathfind";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import { Difficulty, PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { LookAtPriorityType } from "../interfaces/botBody";
import { CountdownTimer } from "../util/countdownTimer";
import { DowntimeActionType } from "../util/downtime/downtimeManager";
import { DthRetryResult } from "../util/downtime/handlePool";
import { MeleeAttack } from "./meleeAttack";

export class BotAttack extends Action<PlayerBot> {
    _path: PathFollower;
    _chasePath: ChasePath;
    _retreatPath: RetreatPath;
    _repathTimer: CountdownTimer;
    _tooCloseTimer: CountdownTimer;

    constructor(actor: PlayerBot) {
        super(actor);

        this._path = new PathFollower(actor.game.map.navMesh);
        this._chasePath = new ChasePath(actor.game.map.navMesh, actor.difficulty >= Difficulty.Normal);
        this._retreatPath = new RetreatPath(actor.game.map.navMesh);
        this._repathTimer = new CountdownTimer(actor.game);
        this._tooCloseTimer = new CountdownTimer(actor.game);
    }

    override onEnd(nextAction?: Action<PlayerBot>): void {
        this.actor.releaseFireButton();

        return super.onEnd(nextAction);
    }

    override onSuspend(interruptingAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._path.invalidate();
        this._chasePath.invalidate();
        this._retreatPath.invalidate();
        return super.onSuspend(interruptingAction);
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const ent = me;
        const threat = me.getVisionInterface().getPrimaryKnownThreat();

        if (
            threat === undefined
            || threat.isObsolete()
            || me.getIntentionInterface().shouldAttack(me, threat) === QueryResult.No
        ) {
            return this.Done("No threat");
        }

        const attackingHindrance = me.isAttackingHindrance();
        const combatWeapon = attackingHindrance ? ent.activeItem : me.chooseBestWeaponForThreat(threat);

        const threatEnt = threat.target;
        const position = threatEnt?.position;

        const visibleRecently = threat.isVisibleRecently();
        const distToTarget = me.getRangeTo(position);
        const tooFar = distToTarget > Numeric.min(
            me.getVisionInterface().getMaxVisionRange(),
            PlayerBot.getDesiredRangeForWeapon(combatWeapon)
        );
        const noLos = !me.isLosClearToTarget(threatEnt);

        // conditions to repath/move
        if (
            !visibleRecently
            || tooFar
            || noLos
        ) {
            this._retreatPath.invalidate();

            if (
                !attackingHindrance
                && distToTarget > (noLos ? 30 : PlayerBot.getDesiredRangeForWeapon(ent.activeItem))
            ) {
                if (me.downtime.currentHandle === undefined) {
                    if (me.downtime.startNextHandle("Downtime from pathing", h => h.type === DowntimeActionType.Reload).handle !== undefined) {
                        return this.Continue();
                    }
                } else if (me.downtime.currentHandle.valid) {
                    if (me.downtime.currentHandle.retryIfStalled("Downtime from pathing, retrying") === DthRetryResult.WasntStalled) {
                        me.downtime.invalidateIfDone();
                    }
                } else {
                    me.switchTo(combatWeapon);
                }
            }

            const cwIsCloseRange = combatWeapon.isMelee;

            if (visibleRecently) {
                this._chasePath.update(
                    me,
                    threatEnt,
                    makePathCost(
                        me,
                        cwIsCloseRange ? RouteType.Safest : RouteType.Default,
                        { mult: 1.25, allowIndestructibles: false }
                    )
                );
            } else {
                this._chasePath.invalidate();

                if (me.isRangeLessThan(threat.lastKnownPosition, 2)) {
                    me.getVisionInterface().forgetEntity(threatEnt);
                    return this.Done("Lost target");
                }

                if (me.isRangeLessThan(threat.lastKnownPosition, me.getMaxRangeForWeapon())) {
                    me.getBodyInterface()
                        .aimTowards(
                            threat.lastKnownPosition,
                            LookAtPriorityType.Important,
                            200,
                            undefined,
                            "Looking towards where we lost sight of our target"
                        );
                }

                this._path.update(me);

                if (this._repathTimer.hasStarted() && this._repathTimer.isElapsed()) {
                    this._repathTimer.start(random(3e3, 5e3));

                    this._path.computeToPos(
                        me,
                        threat.lastKnownPosition,
                        makePathCost(me, cwIsCloseRange ? RouteType.Safest : RouteType.Default, { allowIndestructibles: false })
                    );
                }
            }
        } else {
            if (me.downtime.currentHandle?.isStarted()) {
                if (
                    me.downtime.currentHandle.type !== DowntimeActionType.Reload
                    || distToTarget < PlayerBot.getDesiredRange(threatEnt)
                ) {
                    me.downtime.currentHandle.cancel("It's time to fight");
                }
            }

            if (!attackingHindrance) {
                me.switchTo(combatWeapon);
            }

            if (
                combatWeapon.isMelee
                && threat.isVisibleRecently()
                && me.isRangeLessThan(threat.lastKnownPosition, 1.1 * me.getDesiredRangeForWeapon())
            ) {
                me.downtime.invalidateDispatched("Switching to melee");
                return this.ChangeTo(new MeleeAttack(me), "We're actually trying to melee the target");
            }

            if (me.isRangeLessThan(threat.target?.position, me.getMinRangeForWeapon())) {
                if (!this._tooCloseTimer.hasStarted() || this._tooCloseTimer.isElapsed()) {
                    if (
                        me.isCheating
                        || Math.random() < BotAttack.meleeCollapseChance(me)
                    ) {
                        me.downtime.invalidateDispatched("Switching to melee");
                        // melee time
                        return this.ChangeTo(new MeleeAttack(me), "Target too close for guns");
                    }

                    this._tooCloseTimer.start(random(300, 500));
                }

                // too close, get away from me!
                this._retreatPath.update(me, threat.target, 20);
            }
        }

        return this.Continue();
    }

    /**
     * Determines the chance that a bot, when presented with a target
     * deemed 'too close' for guns, will resort to starting a melee attack
     */
    static meleeCollapseChance(bot: PlayerBot): number {
        switch (bot.difficulty) {
            case Difficulty.Easy: return 0; // too stupid to melee
            case Difficulty.Normal: return 0.25;
            case Difficulty.Hard: return 0.5;
            case Difficulty.Expert: return 0.75;
            case Difficulty.Cheating: return 1;
        }

        return 0.5;
    }

    override getName(): string { return "BotAttack"; }

    override destroy(): void {
        super.destroy();

        this._path?.destroy();
        // @ts-expect-error destructor
        this._path = undefined;

        this._chasePath?.destroy();
        // @ts-expect-error destructor
        this._chasePath = undefined;

        this._retreatPath?.destroy();
        // @ts-expect-error destructor
        this._retreatPath = undefined;

        // @ts-expect-error destructor
        this._repathTimer = undefined;

        // @ts-expect-error destructor
        this._tooCloseTimer = undefined;
    }
}
