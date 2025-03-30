import { ObjectCategory } from "@common/constants";
import { RectangleHitbox } from "@common/utils/hitbox";
import type { FullData } from "@common/utils/objectsSerializations";
import { BaseGameObject } from "./gameObject";
import type { Player } from "./player";

export class DeathMarker extends BaseGameObject.derive(ObjectCategory.DeathMarker) {
    override readonly fullAllocBytes = 1;
    override readonly partialAllocBytes = 12;
    override readonly hitbox: RectangleHitbox;

    static readonly fadeTime = 20e3;

    isNew = true;

    constructor(
        readonly player: Player,
        layer: number
    ) {
        super(player.game, player.position);
        this.layer = layer;
        this.hitbox = RectangleHitbox.fromRect(5, 5, player.position);

        this.game.addTimeout(() => {
            this.isNew = false;
            this.setPartialDirty();
        }, 100);

        this.game.addTimeout(() => { this.game.removeObject(this); }, DeathMarker.fadeTime);
    }

    override get data(): FullData<ObjectCategory.DeathMarker> {
        return {
            position: this.position,
            isNew: this.isNew,
            playerID: this.player.id,
            layer: this.layer
        };
    }

    override damage(): void { /* can't damage a death marker */ }
}
