import { Grid } from "@common/utils/grid";
import type { ObjectMapping } from "../objects/gameObject";

export class ClientGrid extends Grid<ObjectMapping> {
    reset(): void {
        // @ts-expect-error cleanup code
        this.width = 0;
        // @ts-expect-error cleanup code
        this.height = 0;

        for (const object of this.pool) {
            object.destroy();
        }

        this.pool.clear();
        this._objectsCells.clear();

        for (let i = 0; i < this.width; ++i) {
            const row = this._grid[i];

            for (let j = 0; j < this.height; ++j) {
                row[j]?.clear();
                row[j] = undefined;
            }

            row.length = 0;
            this._grid[i] = [];
        }
    }
}
