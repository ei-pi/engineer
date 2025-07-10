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

    destroy(): void {
        // add this back if i ever decide to make destructors for server entities
        // for (const object of this.pool) {
        //     object.destroy();
        // }

        this.pool.clear();
        this._objectsCells.clear();

        for (const row of this._grid) {
            for (const map of row) {
                map?.clear();
            }

            row.length = 0;
        }
        this._grid.length = 0;
    }
}
