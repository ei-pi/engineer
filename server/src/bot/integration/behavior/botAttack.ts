import { randomFloat } from "@common/utils/random";
import { Action } from "../../core/action";
import type { ActionResult } from "../../core/behavior";
import type { PlayerBot } from "../playerBot";
import { LookAtPriorityType } from "../../core/interfaces/botBody";

export class BotAttack extends Action<PlayerBot> {
    override update(me: PlayerBot, interval: number): ActionResult<PlayerBot> {
        const ent = me.getEntity();
        const myWeapon = ent.activeItem;

        const isCloseRangeWeapon = myWeapon.isMelee;
        const threat = me.getVisionInterface().getPrimaryKnownThreat();

        if (
            threat === undefined
            || threat.isObsolete()
            || !me.getIntentionInterface().shouldAttack(me, threat)
        ) {
            return this.Done("No threat");
        }

        me.equipBestWeaponForThreat(threat);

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
        if (
            !threat.isVisibleRecently()
            || me.isRangeGreaterThan(position, me.getDesiredAttackRange())
            || !me.isLineOfFireClear(position)
        ) {
            if (threat.isVisibleRecently()) {
                // TODO pathing
            } else {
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

                // this.path.update(me);

                // repath
            }
        }

        return this.Continue();
    }

    override getName(): string { return "BotAttack"; }
}
