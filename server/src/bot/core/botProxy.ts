import { Angle } from "@common/utils/math";
import { type Vector } from "@common/utils/vector";
import type { Player } from "../../objects/player";
import type { Game } from "../../game";
import type { Timeout } from "@common/utils/misc";

/* eslint-disable @typescript-eslint/unified-signatures */

/**
 * Acts as a low-level wrapper around a {@link Player} class, simplifying its
 * interface for usage as a controllable actor
 */
export class BasePlayerProxy {
    readonly game: Game; // === this.player.game, provided for convenience

    constructor(public readonly player: Player) {
        this.game = player.game;
    }

    lookAt(point: Vector): void;
    lookAt(direction: number): void;
    lookAt(pointOrDir: Vector | number): void {
        this.player.rotation = typeof pointOrDir === "number"
            ? pointOrDir
            : Angle.betweenPoints(pointOrDir, this.player.position);
        this.player.setPartialDirty();
    }

    attackReleaseTimeout?: Timeout;
    pressFireButton(duration = -1): void {
        const wasAttacking = this.player.attacking;

        this.player.attacking = true;
        this.player.startedAttacking ||= !wasAttacking;

        if (duration >= 0) {
            this.attackReleaseTimeout?.kill();
            this.attackReleaseTimeout = this.game.addTimeout(() => {
                const wasAttacking = this.player.attacking;

                this.player.attacking = false;
                this.player.stoppedAttacking ||= wasAttacking;
            }, duration);
        }
    }

    update(): void {
        //
    }

    destroy(): void {
        this.attackReleaseTimeout?.kill();
        this.attackReleaseTimeout = undefined;
    }
}
