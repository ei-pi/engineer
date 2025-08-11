import { Geometry } from "@common/utils/math";
import { Vec } from "@common/utils/vector";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import type { PlayerBot } from "../bot";

export class SeekNavArea extends Action<PlayerBot> {
    target = Vec.create(0, 0);

    override onStart(): ActionResult<PlayerBot> {
        const me = this.actor;
        const selfEnt = me.player;
        const selfPos = selfEnt.position;
        const navMesh = selfEnt.game.map.navMesh;

        const areaList = navMesh.areasAtWorldPos(selfPos);

        const targetCand = Vec.create(0, 0);
        const closestTarget = Vec.clone(targetCand);
        let closestSqDist = Number.MAX_VALUE;

        for (let i = 0; i < areaList.length; ++i) {
            const area = areaList[i];

            if (area.contains(selfPos)) {
                selfEnt.lastNavArea = area;
                return this.Done("We are in a nav area");
            }

            area.getClosestPointOnArea(selfPos, targetCand);
            const sqDist = Geometry.distanceSquared(selfPos, targetCand);

            if (sqDist < closestSqDist) {
                closestSqDist = sqDist;
                Vec.copyInto(closestTarget, targetCand);
            }
        }

        // if, by some insane misfortune, areaList is empty, then closestTarget will be (0, 0)
        // which isn't really a big deal? it would only be problematic if (0, 0) has no nav area,
        // or if the bot is already trying (and failing) to go there
        this.target = closestTarget;

        return this.Continue();
    }

    override update(): ActionResult<PlayerBot> {
        this.actor.getLocomotionInterface().approach(this.target, 1e10);

        const selfEnt = this.actor.player;

        if (
            selfEnt.lastNavArea !== undefined
            || selfEnt.game.map.navMesh.getClosestNavArea(selfEnt.position)
        ) return this.Done("Back in the nav mesh");

        return this.Continue();
    }

    override destroy(): void {
        super.destroy();
    }

    override getName(): string { return "SeekNavArea"; }
}
