import type { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { withTeamName } from "@common/utils/tfTeam";
import { Game } from "../../game";
import { type TFBuildingForType } from "../tfBuilding";

/**
 * Class responsible for animating something about a building
 */
export abstract class TFBuildingAnimator<Owner extends TFBuildingType> {
    private readonly _bound: () => void;

    lastUpgradeUpdate: [time: number, progress: number, length: number];

    constructor(readonly owner: TFBuildingForType<Owner>) {
        if (owner.lastUpgradeUpdate === undefined) {
            this.lastUpgradeUpdate = [Date.now(), 0, owner.definition.constructionTime];
            console.warn(`Created an animator (${new.target.name}) for a building ('${owner.definition.idString}') whose 'lastUpgradeUpdate' field is undefined`);
        } else {
            this.lastUpgradeUpdate = owner.lastUpgradeUpdate;
        }

        Game.pixi.ticker.add(
            this._bound = () => this.animTicker(
                this.lastUpgradeUpdate[1] + ((Date.now() - this.lastUpgradeUpdate[0]) / this.lastUpgradeUpdate[2])
            )
        );
    }

    protected withTeamName(name: string): string {
        return withTeamName(name, this.owner.tfTeam);
    }

    /**
     * Method responsible for updating the animation
     * @param interp The 0-1 factor determining how far the animation is
     */
    abstract animTicker(interp: number): void;

    /**
     * Destroys this animation object, releasing its resources.
     * This is called by the owning `TFBuilding`—do not call
     * `TFBuilding.destroy()` in this method
     */
    destroy(): void {
        Game.pixi.ticker.remove(this._bound);
    }
}
