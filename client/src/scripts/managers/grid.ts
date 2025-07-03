import { Grid } from "@common/utils/grid";
import type { ObjectMapping } from "../objects/gameObject";

export class ClientGrid extends Grid<ObjectMapping> {
    clear(): void {
        // @ts-expect-error cleanup code
        this.width = 0;
        // @ts-expect-error cleanup code
        this.height = 0;

        for (const object of this.pool) {
            object.destroy();
        }

        this.pool.clear();
        this._objectsCells.clear();

        this._grid.length = 0;
    }
}
