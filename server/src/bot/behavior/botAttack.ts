import { Numeric } from "@common/utils/math";
import { random } from "@common/utils/random";
import { ChasePath } from "@nav/path/chasePath";
import { makePathCost } from "@nav/path/functors";
import { PathFollower } from "@nav/path/pathFollow";
import { RetreatPath } from "@nav/path/retreatPath";
import { RouteType } from "@nav/pathfind";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import { Difficulty, type PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { LookAtPriorityType } from "../interfaces/botBody";
import { CountdownTimer } from "../util/countdownTimer";
import { MeleeAttack } from "./meleeAttack";
import { RetreatReason, RetreatToCover } from "./retreatToCover";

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

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;
        const ent = me.player;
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

        let aggressiveReload = false;
        if (
            ent.inventory.getWeapon(0)?.ammoEmpty() !== false
            && ent.inventory.getWeapon(1)?.ammoEmpty() !== false
        ) {
            if (me.getIntentionInterface().shouldRetreat(me) !== QueryResult.No) {
                return this.SuspendFor(
                    new RetreatToCover(
                        me,
                        {
                            hideFrom: me.getVisionInterface().getPrimaryKnownThreat()?.lastKnownPosition,
                            reason: RetreatReason.Reload
                        }
                    ),
                    "All our guns are empty! Retreating to cover to reload"
                );
            }

            // reload whilst chasing
            aggressiveReload = true;
        }

        const threatEnt = threat.target;
        const position = threatEnt?.position;

        const visibleRecently = threat.isVisibleRecently();
        const distToTarget = me.getRangeTo(position);
        const tooFar = distToTarget > Numeric.min(
            me.getVisionInterface().getMaxVisionRange(),
            me.getDesiredAttackRange(combatWeapon)
        );
        const noLos = !me.isLosClearToTarget(threatEnt);

        // conditions to repath/move
        if (
            !visibleRecently
            || tooFar
            || noLos
        ) {
            this._retreatPath.invalidate();

            const notHealing = !ent.isUsingHealingItem();

            if (!attackingHindrance && notHealing) {
                // downtime (we are repathing/have lost the target)
                // take the downtime to reload (we can cancel anyways)

                if (combatWeapon === ent.activeItem) {
                    // the item we have out right now is ideal
                    // check if it needs reloading
                    if (combatWeapon.isGun && combatWeapon.ammoNotFull()) {
                        me.pressReloadButton();
                    } else {
                        // if the target is far enough away, check if anything else needs reloading
                        if (aggressiveReload || distToTarget > (noLos ? 30 : 50)) {
                            const reload = me.findNonFullGun("reload-time");

                            if (tooFar && reload !== undefined) {
                                me.switchTo(reload);
                                me.pressReloadButton();
                            } else {
                                me.releaseFireButton();
                                me.switchTo(combatWeapon);
                            }
                        }
                    }
                } else {
                    // either we're reloading the 'ideal' item or
                    // we should switch to it
                    if (!ent.isReloading()) {
                        me.releaseFireButton();
                        me.switchTo(combatWeapon);
                    }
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
                        { mult: 1.25 }
                    )
                );
            } else {
                this._chasePath.invalidate();

                if (me.isRangeLessThan(threat.lastKnownPosition, 2)) {
                    me.getVisionInterface().forgetEntity(threatEnt);
                    return this.Done("Lost target");
                }

                if (me.isRangeLessThan(threat.lastKnownPosition, me.getMaxAttackRange())) {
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
                        makePathCost(me, cwIsCloseRange ? RouteType.Safest : RouteType.Default)
                    );
                }
            }
        } else {
            if (!attackingHindrance) {
                me.switchTo(combatWeapon);
            }

            if (
                combatWeapon.isMelee
                && threat.isVisibleRecently()
                && me.isRangeLessThan(threat.lastKnownPosition, 1.1 * me.getDesiredAttackRange())
            ) {
                return this.ChangeTo(new MeleeAttack(me), "We're actually trying to melee the target");
            }

            if (me.isRangeLessThan(threat.target?.position, me.getMinAttackRange())) {
                if (!this._tooCloseTimer.hasStarted() || this._tooCloseTimer.isElapsed()) {
                    if (
                        me.isCheating
                        || Math.random() < BotAttack.meleeCollapseChance(me)
                    ) {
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
