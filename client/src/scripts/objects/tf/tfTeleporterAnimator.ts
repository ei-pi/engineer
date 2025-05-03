import { ZIndexes } from "@common/constants";
import type { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { getEffectiveZIndex } from "@common/utils/layer";
import { HALF_PI, Numeric, π } from "@common/utils/math";
import type { TFTeamObj } from "@common/utils/tfTeam";
import { Container } from "pixi.js";
import { Game } from "../../game";
import { SuroiSprite } from "../../utils/pixi";
import { type TFBuildingForType, type TFTeleporter } from "../tfBuilding";
import { withTeamName } from "@common/utils/tfTeam";
import { TFBuildingAnimator } from "./tfAnimator";
import { TFToolbox } from "./tfToolbox";
import { Vec } from "@common/utils/vector";

export class TFTeleporterConstructor<Type extends TFBuildingType.TeleEntrance | TFBuildingType.TeleExit> extends TFBuildingAnimator<Type> {
    toolbox: TFToolbox;

    frame: Container;
    center: SuroiSprite;
    spokeN: TFTeleporterSpoke;
    spokeE: TFTeleporterSpoke;
    spokeS: TFTeleporterSpoke;
    spokeW: TFTeleporterSpoke;

    legTL: SuroiSprite;
    legTR: SuroiSprite;
    legBL: SuroiSprite;
    legBR: SuroiSprite;

    protected ownsConstructorResources = true;

    constructor(
        owner: TFTeleporter<Type>,
        ancestor?: TFTeleporterConstructor<TFBuildingType.TeleEntrance | TFBuildingType.TeleExit>,
        takeOwnership?: boolean
    ) {
        super(owner as unknown as TFBuildingForType<Type>);

        if (takeOwnership && ancestor instanceof TFTeleporterConstructor) {
            ancestor.ownsConstructorResources = false;

            this.toolbox = ancestor.toolbox;
            this.toolbox.tbContainer.position.copyFrom(owner.container.position);
            this.toolbox.tbContainer.rotation = owner.container.rotation;

            this.frame = ancestor.frame;
            this.center = ancestor.center;

            this.spokeN = ancestor.spokeN;
            this.spokeE = ancestor.spokeE;
            this.spokeS = ancestor.spokeS;
            this.spokeW = ancestor.spokeW;

            this.legTL = ancestor.legTL;
            this.legTR = ancestor.legTR;
            this.legBL = ancestor.legBL;
            this.legBR = ancestor.legBR;
        } else {
            this.toolbox = new TFToolbox(owner.tfTeam, owner.container.position, owner.container.rotation);

            this.frame = new Container();
            this.center = new SuroiSprite();
            this.spokeN = new TFTeleporterSpoke(owner.tfTeam);
            this.spokeE = new TFTeleporterSpoke(owner.tfTeam);
            this.spokeS = new TFTeleporterSpoke(owner.tfTeam);
            this.spokeW = new TFTeleporterSpoke(owner.tfTeam);

            this.legTL = new SuroiSprite();
            this.legTR = new SuroiSprite();
            this.legBL = new SuroiSprite();
            this.legBR = new SuroiSprite();
        }

        this.legTL
            .setFrame(this.withTeamName("tf_teleporter_ua_0_leg_base"))
            .setAngle(-45)
            .setPos(-14.38, -14.38)
            .setZIndex(-1)
            .setVisible(false);

        this.legTR
            .setFrame(this.withTeamName("tf_teleporter_ua_0_leg_base"))
            .setAngle(45)
            .setPos(14.38, -14.38)
            .setZIndex(-1)
            .setVisible(false);

        this.legBL
            .setFrame(this.withTeamName("tf_teleporter_ua_0_leg_base"))
            .setAngle(-135)
            .setPos(-14.38, 14.38)
            .setZIndex(-1)
            .setVisible(false);

        this.legBR
            .setFrame(this.withTeamName("tf_teleporter_ua_0_leg_base"))
            .setAngle(135)
            .setPos(14.38, 14.38)
            .setZIndex(-1)
            .setVisible(false);

        this.toolbox.tbContainer.zIndex = getEffectiveZIndex(ZIndexes.DeadObstacles + 1, owner.layer, Game.layer);

        this.owner.image
            .setVisible(false)
            .setFrame(this.withTeamName("tf_teleporter_ua_0_base"));

        this.center
            .setFrame(this.withTeamName("tf_teleporter_ua_0_center"))
            .zIndex = 1;

        this.spokeN.container.position.y = -10.76;
        this.spokeN.container.rotation = 0;
        this.spokeE.container.position.x = -10.76;
        this.spokeE.container.rotation = -HALF_PI;
        this.spokeS.container.position.y = 10.76;
        this.spokeS.container.rotation = π;
        this.spokeW.container.position.x = 10.76;
        this.spokeW.container.rotation = HALF_PI;

        this.frame.visible = false;
        this.frame.angle = -45;

        this.frame.addChild(
            this.center,
            this.spokeN.container,
            this.spokeE.container,
            this.spokeS.container,
            this.spokeW.container
        );

        this.owner.container.addChild(
            this.frame,
            this.legTL,
            this.legTR,
            this.legBL,
            this.legBR
        );
    }

    protected _partiallyOpenToolbox = true;
    protected _fullyOpenToolbox = true;
    protected _extendBase = true;
    protected _rotateCenter = true;
    protected _mergeFrame = true;

    override animTicker(interp: number): void {
        if (interp > 1) return;

        if (interp < 0.29 / 21) return;

        if (this._partiallyOpenToolbox) {
            this._partiallyOpenToolbox = false;
            this.owner.image.visible
                = this.frame.visible
                = this.legTL.visible
                = this.legTR.visible
                = this.legBL.visible
                = this.legBR.visible = true;
        }

        if (interp < 0.58 / 21) {
            this.toolbox.update(interp / (0.58 / 21));
            return;
        }

        if (this._fullyOpenToolbox) {
            this._fullyOpenToolbox = false;
            this.toolbox.update(1);
        }

        if (interp < 2 / 21) return;
        if (interp < 9 / 21) {
            if (interp < 4.5 / 21) {
                this.legTR.position.x = -(this.legTR.position.y = Numeric.remap(interp, 2 / 21, 4.5 / 21, -14.38, -44.38));
            }

            if (interp < 3 / 21) return;
            if (interp < 5.5 / 21) {
                this.legTL.position.x = this.legTL.position.y = Numeric.remap(interp, 3 / 21, 5.5 / 21, -14.38, -44.38);
            }

            if (interp < 4 / 21) return;
            if (interp < 6.5 / 21) {
                this.legBL.position.x = -(this.legBL.position.y = Numeric.remap(interp, 4 / 21, 6.5 / 21, 14.38, 44.38));
            }

            if (interp < 5 / 21) return;
            if (interp < 7.5 / 21) {
                this.legBR.position.x = this.legBR.position.y = Numeric.remap(interp, 5 / 21, 7.5 / 21, 14.38, 44.38);
            }
            return;
        }

        if (this._extendBase) {
            this._extendBase = false;

            this.legTL
                .setPos(-44.38, -44.38);
            this.legTR
                .setPos(44.38, -44.38);
            this.legBL
                .setPos(-44.38, 44.38);
            this.legBR
                .setPos(44.38, 44.38);
        }

        if (interp < 8 / 21) return;
        if (interp < 11 / 21) {
            this.frame.angle = Numeric.remap(interp, 9 / 21, 11 / 21, -45, 180);
            return;
        }

        if (this._rotateCenter) {
            this._rotateCenter = false;
            this.frame.rotation = 0;
        }

        if (interp < 19 / 21) {
            if (interp < 15.5 / 21) {
                this.spokeN.animTicker(Numeric.remap(interp, 13 / 21, 15.5 / 21, 0, 1));
            }

            if (interp < 14 / 21) return;
            if (interp < 16.5 / 21) {
                this.spokeE.animTicker(Numeric.remap(interp, 14 / 21, 16.5 / 21, 0, 1));
            }

            if (interp < 15 / 21) return;
            if (interp < 17.5 / 21) {
                this.spokeS.animTicker(Numeric.remap(interp, 15 / 21, 17.5 / 21, 0, 1));
            }

            if (interp < 16 / 21) return;
            if (interp < 18.5 / 21) {
                this.spokeW.animTicker(Numeric.remap(interp, 16 / 21, 18.5 / 21, 0, 1));
            }
            return;
        }

        if (this._mergeFrame) {
            this._mergeFrame = false;
            this.spokeN.frame
                .setFrame(this.withTeamName("tf_teleporter_ua_0_frame_full"))
                .position.y += 6.41;

            this.spokeE.frame
                .setFrame(this.withTeamName("tf_teleporter_ua_0_frame_full"))
                .position.y += 6.41;

            this.spokeS.frame
                .setFrame(this.withTeamName("tf_teleporter_ua_0_frame_full"))
                .position.y += 6.41;

            this.spokeW.frame
                .setFrame(this.withTeamName("tf_teleporter_ua_0_frame_full"))
                .position.y += 6.41;

            this.spokeN.miniFrameLhs.visible
            = this.spokeN.miniFrameRhs.visible

            = this.spokeE.miniFrameLhs.visible
            = this.spokeE.miniFrameRhs.visible

            = this.spokeS.miniFrameLhs.visible
            = this.spokeS.miniFrameRhs.visible

            = this.spokeW.miniFrameLhs.visible
            = this.spokeW.miniFrameRhs.visible
            = false;
        }

        if (interp < 20.5 / 21) {
            const displacement = Numeric.remap(interp, 19 / 21, 20.5 / 21, 0, 15);

            this.spokeN.container.position.y = -10.76 + displacement;
            this.spokeE.container.position.x = -10.76 + displacement;
            this.spokeS.container.position.y = 10.76 - displacement;
            this.spokeW.container.position.x = 10.76 - displacement;
        }
    }

    override destroy(): void {
        super.destroy();

        if (this.ownsConstructorResources) {
            this.toolbox.destroy();

            this.frame.destroy();
            this.center.destroy();

            this.spokeN.destroy();
            this.spokeE.destroy();
            this.spokeS.destroy();
            this.spokeW.destroy();

            this.legTL.destroy();
            this.legTR.destroy();
            this.legBL.destroy();
            this.legBR.destroy();
        }
    }
}

export class TFTeleporterSpoke {
    container: Container;
    stalk: SuroiSprite;
    frame: SuroiSprite;
    miniFrameLhs: SuroiSprite;
    miniFrameRhs: SuroiSprite;

    constructor(tfTeam: TFTeamObj) {
        this.container = new Container();

        this.stalk = new SuroiSprite();
        this.frame = new SuroiSprite();
        this.miniFrameLhs = new SuroiSprite();
        this.miniFrameRhs = new SuroiSprite();

        const t = (name: string): string => withTeamName(name, tfTeam);

        this.stalk
            .setFrame(t("tf_teleporter_ua_0_spoke"))
            .setScale(1, 4 / 5)
            .setPos(0, 5);

        this.frame
            .setFrame(t("tf_teleporter_ua_0_frame"))
            .setZIndex(2)
            .position.y = -22.36;

        this.miniFrameLhs
            .setFrame(t("tf_teleporter_ua_0_frame_small"))
            // .setAnchor(Vec.create(0.5, 38.05 / 18.07))
            .setPos(0, 8.06)
            .setPivot(Vec.create(0, 32.11))
            .setZIndex(1)
            .setAngle(11.25);

        this.miniFrameRhs
            .setFrame(t("tf_teleporter_ua_0_frame_small"))
            // .setAnchor(Vec.create(0.5, 38.05 / 18.07))
            .setPos(0, 8.06)
            .setPivot(Vec.create(0, 32.11))
            .setZIndex(1)
            .setAngle(-11.25);

        this.container.addChild(
            this.stalk,
            this.frame,
            this.miniFrameLhs,
            this.miniFrameRhs
        );
    }

    protected _extendStalk = true;

    animTicker(interp: number): void {
        if (interp < 0.3) {
            const displacement = (interp / 0.3) * -46;
            const scale = Numeric.remap(interp, 0, 0.3, 0.8, 1);
            this.stalk.position.y = displacement;
            this.stalk.scale.y = scale;
            this.frame.position.y = -22.36 + displacement;
            this.miniFrameLhs.pivot.y = 32.11 - displacement;
            this.miniFrameRhs.pivot.y = 32.11 - displacement;
            return;
        }

        if (this._extendStalk) {
            this._extendStalk = false;
            this.stalk.position.y = -46;
            this.stalk.scale.y = 1;
            this.frame.position.y = -68.36;
            this.miniFrameLhs.pivot.y = 78.11;
            this.miniFrameRhs.pivot.y = 78.11;
        }

        if (interp < 0.6) return;

        if (interp < 0.9) {
            const angle = Numeric.remap(interp, 0.6, 0.9, 11.25, 33.75);
            this.miniFrameLhs.angle = angle;
            this.miniFrameRhs.angle = -angle;
            return;
        }
    }

    destroy(): void {
        this.container.destroy();
        this.stalk.destroy();
        this.frame.destroy();
        this.miniFrameLhs.destroy();
        this.miniFrameRhs.destroy();
    }
}
