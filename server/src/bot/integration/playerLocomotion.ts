import { Vec, type Vector } from "@common/utils/vector";
import type { Player } from "../../objects/player";
import type { AbstractBot } from "../core/bot";
import { LookAtPriorityType } from "../core/interfaces/botBody";
import { BotLocomotion } from "../core/interfaces/botLocomotion";
import { dynamicCast } from "../core/util/misc";
import { isExtendedPlayerInput, isSimplePlayerInput, type ExtendedPlayerInput, type SimplePlayerInput } from "./playerBot";

export class PlayerLocomotion extends BotLocomotion {
    private readonly _player: Player; // not owned; proxy

    get velocity(): Vector { return this._player.velocity; }

    private _desiredSpeed: number;

    constructor(bot: AbstractBot) {
        super(bot);

        this._player = bot.getEntity();
        this._desiredSpeed = 0;
    }

    override reset(): void {
        super.reset();

        this._desiredSpeed = 0;
    }

    override approach(goal: Vector, goalWeight?: number): void {
        super.approach(goal, goalWeight);
        this.run();

        let buttons: SimplePlayerInput | ExtendedPlayerInput | undefined;
        let useExtended = true;

        buttons = dynamicCast(isExtendedPlayerInput)<ExtendedPlayerInput>(this.bot);
        if (buttons === undefined) {
            buttons = dynamicCast(isSimplePlayerInput)<SimplePlayerInput>(this.bot);
            useExtended = false;

            if (buttons === undefined) {
                console.error("PlayerLocomotion.approach: bot lacks player input methods");
                return;
            }
        }

        const player = this._player;

        const to = Vec.sub(goal, player.position);
        const dir = Vec.normalizeSafe(to);

        const epsilon = 0.1;
        if (dir.y > epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideDownButton();
            } else {
                buttons.pressDownButton();
            }
        } else if (dir.y < -epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideUpButton();
            } else {
                buttons.pressUpButton();
            }
        }

        if (dir.x > epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideRightButton();
            } else {
                buttons.pressRightButton();
            }
        } else if (dir.x < -epsilon) {
            if (useExtended) {
                (buttons as ExtendedPlayerInput).overrideLeftButton();
            } else {
                buttons.pressLeftButton();
            }
        }
    }

    override driveTo(pos: Vector): void {
        super.driveTo(pos);
        this.approach(pos);
    }

    override getDesiredSpeed(): number { return this._desiredSpeed; }
    override setDesiredSpeed(speed: number): void { this._desiredSpeed = speed; }

    override run(): void { this._desiredSpeed = this._player.calculateSpeed(); }
    override stop(): void { this._desiredSpeed = 0; }

    override isMoving(): boolean { return Vec.squaredLength(this.velocity) > 1e-8; }

    override faceTowards(target: Vector): void {
        this.bot.getBodyInterface().aimTowards(
            target,
            LookAtPriorityType.Boring,
            0.1,
            undefined,
            "body facing"
        );
    }
}
