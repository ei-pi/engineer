import { Numeric } from "@common/utils/math";
import { random, randomFloat } from "@common/utils/random";
import { ChasePath } from "../../../navigation/path/chasePath";
import { makePathCost } from "../../../navigation/path/functors";
import { PathFollower } from "../../../navigation/path/pathFollow";
import { RetreatPath } from "../../../navigation/path/retreatPath";
import { RouteType } from "../../../navigation/pathfind";
import { Action } from "../../core/action";
import type { ActionResult, Behavior } from "../../core/behavior";
import { QueryResult } from "../../core/contextQuery";
import { LookAtPriorityType } from "../../core/interfaces/botBody";
import { CountdownTimer } from "../../core/util/countdownTimer";
import { Difficulty, type PlayerBot } from "../playerBot";
import { RetreatReason, RetreatToCover } from "./retreatToCover";

export class BotAttack extends Action<PlayerBot> {
    _path!: PathFollower;
    _chasePath!: ChasePath;
    _retreatPath!: RetreatPath;
    _repathTimer!: CountdownTimer;

    override invokeOnStart(
        me: PlayerBot,
        behavior: Behavior<PlayerBot>,
        priorAction?: Action<PlayerBot>,
        buriedUnderMeAction?: Action<PlayerBot>
    ): ActionResult<PlayerBot> {
        this._path = new PathFollower(me.game.map.navMesh);
        this._chasePath = new ChasePath(me.game.map.navMesh, me.difficulty >= Difficulty.Normal);
        this._retreatPath = new RetreatPath(me.game.map.navMesh);
        this._repathTimer = new CountdownTimer(me.game);

        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        const ent = me.getEntity();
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
                    new RetreatToCover({
                        hideFrom: me.getVisionInterface().getPrimaryKnownThreat()?.lastKnownPosition,
                        reason: RetreatReason.Reload
                    }),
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
        const losToTarget = me.isLosClearToTarget(threatEnt);

        // conditions to repath/move
        if (
            !visibleRecently
            || tooFar
            || !losToTarget
        ) {
            this._retreatPath.invalidate();

            if (!attackingHindrance) {
                // downtime (we are repathing/have lost the target)
                // take the downtime to reload (we can cancel anyways)

                if (combatWeapon === ent.activeItem) {
                    // the item we have out right now is ideal
                    // check if it needs reloading
                    if (combatWeapon.isGun && combatWeapon.ammoNotFull()) {
                        me.pressReloadButton();
                    } else {
                        // if the target is far enough away, check if anything else needs reloading
                        if (aggressiveReload || distToTarget > (losToTarget ? 50 : 30)) {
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
                if (randomFloat(0, 3) < 0.5) {
                    me.pressLeftButton();
                } else {
                    me.pressRightButton();
                }
            }

            if (me.isRangeLessThan(threat.target?.position, me.getMinAttackRange())) {
                // too close, get away from me!
                this._retreatPath.update(me, threat.target, 20);
            }
        }

        return this.Continue();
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
    }
}
