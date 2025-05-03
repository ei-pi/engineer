import type { TFTeamObj } from "@common/utils/tfTeam";
import { Container } from "pixi.js";
import { SuroiSprite } from "../../utils/pixi";
import { withTeamName } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { CameraManager } from "../../managers/cameraManager";
import { Numeric } from "@common/utils/math";

export class TFToolbox {
    tbContainer: Container;
    tbBase: SuroiSprite;
    tbFrontFlap: SuroiSprite;
    tbTopFlap: SuroiSprite;
    tbBottomFlap: SuroiSprite;
    tbCover: SuroiSprite;

    constructor(readonly tfTeam: TFTeamObj, position?: Vector, rotation?: number) {
        this.tbContainer = new Container();
        this.tbBase = new SuroiSprite();
        this.tbFrontFlap = new SuroiSprite();
        this.tbTopFlap = new SuroiSprite();
        this.tbBottomFlap = new SuroiSprite();
        this.tbCover = new SuroiSprite();

        if (position !== undefined) this.tbContainer.position.copyFrom(position);
        if (rotation !== undefined) this.tbContainer.rotation = rotation;

        this.tbBase
            .setFrame(this.withTeamName("tf_toolbox"))
            .setZIndex(-1);

        this.tbFrontFlap
            .setFrame(this.withTeamName("tf_toolbox_front_flap"))
            .setZIndex(-2)
            .setVisible(false)
            .setAnchor(Vec.create(0, 0.5))
            .setPos(4.67, 0);

        this.tbTopFlap
            .setFrame(this.withTeamName("tf_toolbox_side_flap"))
            .setZIndex(-2)
            .setAnchor(Vec.create(0.5, 1))
            .setVisible(false)
            .setPos(-22.17, -52.2);

        this.tbBottomFlap
            .setFrame(this.withTeamName("tf_toolbox_side_flap"))
            .setScale(1, -1)
            .setAnchor(Vec.create(0.5, 1))
            .setZIndex(-2)
            .setVisible(false)
            .setPos(-22.17, 52.2);

        this.tbCover
            .setFrame(this.withTeamName("tf_toolbox_cover_0"))
            .setZIndex(0)
            .setVisible(false)
            .setPivot(Vec.create(81.89, 0));

        this.tbContainer.addChild(
            this.tbBase,
            this.tbFrontFlap,
            this.tbTopFlap,
            this.tbBottomFlap,
            this.tbCover
        );

        CameraManager.addObject(this.tbContainer);
    }

    protected _partiallyOpenToolbox = true;
    protected _fullyOpenToolbox = true;

    update(interp: number): void {
        if (interp < 0.51) return;

        if (this._partiallyOpenToolbox) {
            this._partiallyOpenToolbox = false;

            this.tbBase
                .setFrame(this.withTeamName("tf_toolbox_base_0"))
                .setPivot(Vec.create(35.91, 0));

            this.tbFrontFlap
                .setVisible(true)
                .scale.x = 0.25;

            this.tbTopFlap
                .setVisible(true)
                .scale.y = 0.25;

            this.tbCover.visible = true;

            this.tbBottomFlap
                .setVisible(true)
                .scale.y = -0.25;
        }

        if (interp < 1) {
            const tbInterp = Numeric.remap(interp, 0.51, 1, 0, 1);
            const flapScale = Numeric.lerp(0.25, 1, tbInterp);

            this.tbFrontFlap.scale.x = flapScale;
            this.tbTopFlap.scale.y = flapScale;
            this.tbBottomFlap.scale.y = -flapScale;

            this.tbCover.pivot.x = Numeric.lerp(81.89, 123.99, tbInterp);
            return;
        }

        if (this._fullyOpenToolbox) {
            this._fullyOpenToolbox = false;

            this.tbBase
                .setFrame(this.withTeamName("tf_toolbox_base_1"))
                .setPivot(Vec.create(22.69, 0));

            this.tbFrontFlap.visible = false;
            this.tbTopFlap.visible = false;
            this.tbBottomFlap.visible = false;

            this.tbCover
                .setFrame(this.withTeamName("tf_toolbox_cover_1"))
                .pivot.x = 161.11;
        }
    }

    protected withTeamName(name: string): string {
        return withTeamName(name, this.tfTeam);
    }

    destroy(): void {
        this.tbContainer.destroy();
        this.tbBase.destroy();
        this.tbFrontFlap.destroy();
        this.tbTopFlap.destroy();
        this.tbBottomFlap.destroy();
        this.tbCover.destroy();
    }
}
