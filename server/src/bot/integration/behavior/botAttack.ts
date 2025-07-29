import { Numeric } from "@common/utils/math";
import { random, randomBoolean, randomFloat } from "@common/utils/random";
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
import type { PlayerBot } from "../playerBot";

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
        this._chasePath = new ChasePath(me.game.map.navMesh);
        this._retreatPath = new RetreatPath(me.game.map.navMesh);
        this._repathTimer = new CountdownTimer(me.game);

        return super.invokeOnStart(me, behavior, priorAction, buriedUnderMeAction);
    }

    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        const ent = me.getEntity();
        const myWeapon = ent.activeItem;

        const isCloseRangeWeapon = myWeapon.isMelee;
        const threat = me.getVisionInterface().getPrimaryKnownThreat();

        if (
            threat === undefined
            || threat.isObsolete()
            || me.getIntentionInterface().shouldAttack(me, threat) === QueryResult.No
        ) {
            return this.Done("No threat");
        }

        const activeItem = me.equipBestWeaponForThreat(threat);

        if (
            isCloseRangeWeapon
            && threat.isVisibleRecently()
            && me.isRangeLessThan(threat.lastKnownPosition, 1.1 * me.getDesiredAttackRange())
        ) {
            if (randomFloat(0, 3) < 0.5) {
                me.pressLeftButton();
            } else {
                me.pressRightButton();
            }
        }

        const threatEnt = threat.target;
        const position = threatEnt?.position;

        // conditions to repath
        if (
            !threat.isVisibleRecently() // not recently visible
            || me.isRangeGreaterThan(
                position,
                Numeric.min(me.getVisionInterface().getMaxVisionRange(), me.getDesiredAttackRange())
            ) // too far away
            || !me.isLosClearToTarget(threatEnt) // no line of sight
        ) {
            this._retreatPath.invalidate();

            // downtime (we are repathing/have lost the target)
            // take the downtime to reload (we can cancel anyways)
            if (activeItem.isGun && activeItem.ammoNotFull()) {
                me.pressReloadButton();
            }

            if (threat.isVisibleRecently()) {
                this._chasePath.update(
                    me,
                    threatEnt,
                    makePathCost(me, isCloseRangeWeapon ? RouteType.Safest : RouteType.Default)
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

                    if (isCloseRangeWeapon) {
                        this._path.computeToPos(
                            me,
                            threat.lastKnownPosition,
                            makePathCost(me, RouteType.Safest)
                        );
                    } else {
                        this._path.computeToPos(
                            me,
                            threat.lastKnownPosition,
                            makePathCost(me, RouteType.Default)
                        );
                    }
                }
            }
        } else {
            if (me.isRangeLessThan(threat.target?.position, me.getMinAttackRange())) {
                // too close, get away from me!
                this._retreatPath.update(me, threat.target);
            } else if (randomBoolean()) { // prevent bots from standing totally still while shooting
                // either move towards the target or in a random direction
                if (Math.random() > 0.3) {
                    me.pressRandomMovementKey(false, random(1e30, 2.5e3));
                } else {
                    this._chasePath.update(
                        me,
                        threatEnt,
                        makePathCost(me, isCloseRangeWeapon ? RouteType.Safest : RouteType.Default)
                    );
                }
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
