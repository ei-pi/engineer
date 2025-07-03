import { ObjectCategory } from "@common/constants";
import { Grid } from "@common/utils/grid";

import type { Game } from "../game";
import type { GameObject, ObjectMapping } from "../objects/gameObject";

/**
 * A Grid to filter collision detection of game objects
 */
export class ServerGrid extends Grid<ObjectMapping> {
    constructor(
        public readonly game: Game,
        width: number,
        height: number
    ) {
        super(width, height);
    }

    override addObject(object: GameObject): boolean {
        const res = super.addObject(object);

        if (!res) {
            this.game.warn(`[Grid] Tried to add object ${ObjectCategory[object.type]} again`);
        }

        this.game.updateObjects = true;

        return res;
    }
}
