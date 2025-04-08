import { ZIndexes } from "@common/constants";
import type { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { getEffectiveZIndex } from "@common/utils/layer";
import { Numeric } from "@common/utils/math";
import { TFTeam, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec } from "@common/utils/vector";
import { Game } from "../../game";
import { SuroiSprite } from "../../utils/pixi";
import { type TFDispenser } from "../tfBuilding";
import { TFBuildingAnimator } from "./tfAnimator";
import { TFToolbox } from "./tfToolbox";

export class TFDispenserConstructor extends TFBuildingAnimator<TFBuildingType.Dispenser> {
    toolbox: TFToolbox;

    sidePanelLhs0: SuroiSprite;
    sidePanelRhs0: SuroiSprite;
    sidePanelLhs1: SuroiSprite;
    sidePanelRhs1: SuroiSprite;
    sidePanelLhs2: SuroiSprite;
    sidePanelRhs2: SuroiSprite;
    topsideLhs: SuroiSprite;
    topsideRhs: SuroiSprite;
    canisterHolderLhs: SuroiSprite;
    canisterHolderRhs: SuroiSprite;
    trayLhs: SuroiSprite;
    trayRhs: SuroiSprite;

    ammoHolder: SuroiSprite;
    canister: SuroiSprite;
    ammoBelt0: SuroiSprite;
    ammoBelt1: SuroiSprite;

    protected ownsConstructorResources = true;

    constructor(
        owner: TFDispenser,
        ancestor?: TFDispenserConstructor,
        takeOwnership?: boolean
    ) {
        super(owner);

        if (takeOwnership && ancestor instanceof TFDispenserConstructor) {
            ancestor.ownsConstructorResources = false;

            this.toolbox = ancestor.toolbox;
            this.toolbox.tbContainer.position.copyFrom(owner.container.position);
            this.toolbox.tbContainer.rotation = owner.container.rotation;

            this.sidePanelLhs0 = ancestor.sidePanelLhs0;
            this.sidePanelRhs0 = ancestor.sidePanelRhs0;
            this.sidePanelLhs1 = ancestor.sidePanelLhs1;
            this.sidePanelRhs1 = ancestor.sidePanelRhs1;
            this.sidePanelLhs2 = ancestor.sidePanelLhs2;
            this.sidePanelRhs2 = ancestor.sidePanelRhs2;
            this.topsideLhs = ancestor.topsideLhs;
            this.topsideRhs = ancestor.topsideRhs;
            this.canisterHolderLhs = ancestor.canisterHolderLhs;
            this.canisterHolderRhs = ancestor.canisterHolderRhs;
            this.trayLhs = ancestor.trayLhs;
            this.trayRhs = ancestor.trayRhs;
            this.ammoHolder = ancestor.ammoHolder;
            this.canister = ancestor.canister;
            this.ammoBelt0 = ancestor.ammoBelt0;
            this.ammoBelt1 = ancestor.ammoBelt1;
        } else {
            this.toolbox = new TFToolbox(owner.tfTeam, owner.container.position, owner.container.rotation);

            this.sidePanelLhs0 = new SuroiSprite();
            this.sidePanelRhs0 = new SuroiSprite();
            this.sidePanelLhs1 = new SuroiSprite();
            this.sidePanelRhs1 = new SuroiSprite();
            this.sidePanelLhs2 = new SuroiSprite();
            this.sidePanelRhs2 = new SuroiSprite();
            this.topsideLhs = new SuroiSprite();
            this.topsideRhs = new SuroiSprite();
            this.canisterHolderLhs = new SuroiSprite();
            this.canisterHolderRhs = new SuroiSprite();
            this.trayLhs = new SuroiSprite();
            this.trayRhs = new SuroiSprite();
            this.ammoHolder = new SuroiSprite();
            this.canister = new SuroiSprite();
            this.ammoBelt0 = new SuroiSprite();
            this.ammoBelt1 = new SuroiSprite();
        }

        this.toolbox.tbContainer.pivot.x = -7;
        this.toolbox.tbContainer.zIndex = getEffectiveZIndex(ZIndexes.DeadObstacles + 1, owner.layer, Game.layer);

        this.owner.image
            .setFrame(this.withTeamName("tf_dispenser_ua_0_top"))
            .visible = false;

        const pair = (cb: (sprt: SuroiSprite) => void, lhs: SuroiSprite, rhs: SuroiSprite): void => {
            rhs.setScale(-1, 1);
            lhs.zIndex = rhs.zIndex = -1;
            lhs.visible = rhs.visible = false;
            cb(lhs);
            cb(rhs);
            rhs.position.x *= -1;
            rhs.angle *= -1;
        };

        pair(sprt =>
            sprt.setFrame(this.withTeamName("tf_dispenser_ua_0_side"))
                .setPivot(Vec.create(-12.17, 0))
                .setZIndex(-4),
        this.sidePanelLhs0, this.sidePanelRhs0);

        pair(sprt =>
            sprt.setFrame(this.withTeamName("tf_dispenser_ua_0_side"))
                .setPivot(Vec.create(-12.17, 0))
                .setZIndex(-3),
        this.sidePanelLhs1, this.sidePanelRhs1);

        pair(sprt =>
            sprt.setFrame(this.withTeamName("tf_dispenser_ua_0_side"))
                .setPivot(Vec.create(-12.17, 0))
                .setZIndex(-2),
        this.sidePanelLhs2, this.sidePanelRhs2);

        pair(sprt =>
            sprt.setFrame(this.withTeamName("tf_dispenser_ua_0_topside")),
        this.topsideLhs, this.topsideRhs);

        this.ammoHolder
            .setFrame(this.withTeamName("tf_dispenser_ua_0_ammoholder"))
            .setVisible(false)
            .setZIndex(-5)
            .setPos(0, 55.29);

        pair(sprt =>
            sprt.setFrame(this.withTeamName("tf_dispenser_ua_0_canister_holder"))
                .setAnchor(Vec.create(9.29 / 26.99, 39.4 / 42.87))
                .setPos(7.04, -21.29)
                .setAngle(-15)
                .setZIndex(-5),
        this.canisterHolderLhs, this.canisterHolderRhs);

        this.canister
            .setFrame(this.withTeamName("tf_dispenser_ua_0_canister_0"))
            .setVisible(false)
            .setZIndex(-6)
            .setAnchor(Vec.create(0.5, 1))
            .setScale(1, 0.85)
            .setPos(0, 66.85);

        this.ammoBelt0
            .setFrame(this.withTeamName("tf_dispenser_ua_0_ammo_0"))
            .setVisible(false)
            .setZIndex(-6)
            .setAnchor(Vec.create(0.5, 0))
            .setScale(1, 0)
            .setPos(0, 69.24);

        this.ammoBelt1
            .setFrame(this.withTeamName("tf_dispenser_ua_0_ammo_1"))
            .setVisible(false)
            .setZIndex(-4)
            .setAnchor(Vec.create(0.5, 0))
            .setScale(1, 0)
            .setPos(0, 80.22);

        pair(sprt =>
            sprt.setFrame(this.withTeamName("tf_dispenser_ua_0_tray"))
                .setPos(-12.74, 0)
                .setZIndex(-7),
        this.trayLhs, this.trayRhs);

        owner.container.addChild(
            this.sidePanelLhs0,
            this.sidePanelRhs0,
            this.sidePanelLhs1,
            this.sidePanelRhs1,
            this.sidePanelLhs2,
            this.sidePanelRhs2,
            this.topsideLhs,
            this.topsideRhs,
            this.canisterHolderLhs,
            this.canisterHolderRhs,
            this.trayLhs,
            this.trayRhs,
            this.ammoHolder,
            this.canister,
            this.ammoBelt0,
            this.ammoBelt1
        );
    }

    protected _partiallyOpenToolbox = true;
    protected _fullyOpenToolbox = true;
    protected _extendStage0 = true;
    protected _showStage1 = true;
    protected _extendStage1 = true;
    protected _showStage2 = true;
    protected _extendStage2 = true;
    protected _showTopside = true;
    protected _extendTopside = true;
    protected _extendAmmoHolder = true;
    protected _extendCanister = true;
    protected _swivelCanister = true;
    protected _secureCanister = true;
    protected _extendAmmoBelt0 = true;
    protected _extendAmmoBelt1 = true;
    protected _extendTray = true;

    override animTicker(interp: number): void {
        if (interp > 1) return;

        if (interp < 0.0138) return;

        if (this._partiallyOpenToolbox) {
            this._partiallyOpenToolbox = false;
            this.owner.image.visible = this.sidePanelLhs0.visible = this.sidePanelRhs0.visible = true;
        }

        if (interp < 0.0275) {
            this.toolbox.update(interp / 0.0275);
            return;
        }

        if (this._fullyOpenToolbox) {
            this._fullyOpenToolbox = false;
            this.toolbox.update(1);
        }

        if (interp < 0.0714) return;

        if (interp < 0.1429) {
            this.sidePanelLhs0.pivot.x = this.sidePanelRhs0.pivot.x = Numeric.remap(interp, 0.0714, 0.1429, -12.17, -28.17);
            return;
        }

        if (this._extendStage0) {
            this._extendStage0 = false;
            this.sidePanelLhs0.pivot.x = this.sidePanelRhs0.pivot.x = -28.17;
        }

        if (interp < 0.1786) return;

        if (this._showStage1) {
            this._showStage1 = false;
            this.sidePanelLhs1.visible = this.sidePanelRhs1.visible = true;
        }

        if (interp < 0.2143) return;

        if (interp < 0.2857) {
            this.sidePanelLhs1.pivot.x = this.sidePanelRhs1.pivot.x = Numeric.remap(interp, 0.2143, 0.2857, -12.17, -23.17);
            return;
        }

        if (this._extendStage1) {
            this._extendStage1 = false;
            this.sidePanelLhs1.pivot.x = this.sidePanelRhs1.pivot.x = -23.17;
        }

        if (interp < 0.3214) return;

        if (this._showStage2) {
            this._showStage2 = false;
            this.sidePanelLhs2.visible = this.sidePanelRhs2.visible = true;
        }

        if (interp < 0.3571) return;

        if (interp < 0.4286) {
            this.sidePanelLhs2.pivot.x = this.sidePanelRhs2.pivot.x = Numeric.remap(interp, 0.3571, 0.4286, -12.17, -17.17);
            return;
        }

        if (this._extendStage2) {
            this._extendStage2 = false;
            this.sidePanelLhs2.pivot.x = this.sidePanelRhs2.pivot.x = -17.17;
        }

        if (interp < 0.4643) return;

        if (this._showTopside) {
            this._showTopside = false;
            this.topsideLhs.visible = this.topsideRhs.visible = true;
        }

        if (interp < 0.5476) {
            this.topsideLhs.pivot.x = this.topsideRhs.pivot.x = Numeric.remap(interp, 0.4643, 0.5476, 0, -32.67);
            return;
        }

        if (this._extendTopside) {
            this._extendTopside = false;
            this.topsideLhs.pivot.x = this.topsideRhs.pivot.x = -32.67;

            this.sidePanelLhs0.visible = this.sidePanelRhs0.visible
            = this.sidePanelLhs1.visible = this.sidePanelRhs1.visible
            = this.sidePanelLhs2.visible = this.sidePanelRhs2.visible = false;

            this.ammoHolder.visible = true;
            this.canisterHolderLhs.visible = this.canisterHolderRhs.visible = true;
            this.canister.visible = true;
        }

        if (interp >= 0.5714 && interp < 0.619) {
            const canisterInterp = Numeric.remap(interp, 0.5714, 0.619, 0, 1);
            this.canisterHolderLhs.position.y = this.canisterHolderRhs.position.y = Numeric.lerp(-21.29, -63.91, canisterInterp);
            this.canister.position.y = Numeric.lerp(66.85, -66.85, canisterInterp);
            this.canister.scale.y = Numeric.lerp(0.85, 1, canisterInterp);
        }

        if (interp < 0.5952) {
            this.ammoHolder.position.y = Numeric.remap(interp, 0.5476, 0.5952, 55.29, 78.41);
            return;
        }

        if (this._extendAmmoHolder) {
            this._extendAmmoHolder = false;
            this.ammoHolder.position.y = 78.41;
        }

        if (this._extendCanister && interp >= 0.619) {
            this._extendCanister = false;

            this.canisterHolderLhs.position.y = this.canisterHolderRhs.position.y = -63.91;
            this.canister.position.y = -66.85;
            this.canister.scale.y = 1;
        }

        if (interp < 0.6667) {
            const swivelInterp = Numeric.remap(interp, 0.619, 0.6667, 0, 1);
            const holderInterp = Numeric.min(1, 2 * swivelInterp);
            const frame = Math.round(Numeric.lerp(0, 3, swivelInterp));

            this.canisterHolderRhs.angle = -(this.canisterHolderLhs.angle = Numeric.lerp(-15, 15, holderInterp));
            this.canister.setFrame(this.withTeamName(`tf_dispenser_ua_0_canister_${frame}`));
            return;
        }

        if (this._swivelCanister) {
            this._swivelCanister = false;

            this.canisterHolderLhs.angle = 15;
            this.canisterHolderRhs.angle = -15;
            this.canister
                .setFrame(this.withTeamName("tf_dispenser_ua_0_canister_3"))
                .setZIndex(-4);
        }

        if (interp < 0.7143) return;

        if (interp < 0.7619) {
            this.canisterHolderRhs.angle = -(this.canisterHolderLhs.angle = Numeric.remap(interp, 0.7143, 0.7619, 15, 0));
        }

        if (this._secureCanister) {
            this._secureCanister = false;
            this.canisterHolderLhs.angle = this.canisterHolderRhs.angle = 0;
        }

        if (interp < 0.8095) return;
        if (interp < 0.8571) {
            this.ammoBelt0.visible = true;
            this.ammoBelt0.scale.y = Numeric.remap(interp, 0.8095, 0.8571, 0, 1);
            return;
        }

        if (this._extendAmmoBelt0) {
            this._extendAmmoBelt0 = false;
            this.ammoBelt0.scale.y = 1;

            this.ammoBelt1.visible = true;
        }

        if (interp < 0.9048) {
            this.ammoBelt1.scale.y = Numeric.remap(interp, 0.8571, 0.9048, 0, 1);
            return;
        }

        if (this._extendAmmoBelt1) {
            this._extendAmmoBelt1 = false;
            this.ammoBelt1.scale.y = 1;

            this.trayLhs.visible = this.trayRhs.visible = true;
        }

        if (interp < 0.9762) {
            this.trayLhs.position.x = -(this.trayRhs.position.x = Numeric.remap(interp, 0.9048, 0.9762, -12.74, -32.74));
            return;
        }

        if (this._extendTray) {
            this._extendTray = false;

            this.trayLhs.position.x = -(this.trayRhs.position.x = -32.74);
        }
    }

    override destroy(): void {
        super.destroy();

        if (this.ownsConstructorResources) {
            this.toolbox.destroy();

            this.sidePanelLhs0.destroy();
            this.sidePanelRhs0.destroy();
            this.sidePanelLhs1.destroy();
            this.sidePanelRhs1.destroy();
            this.sidePanelLhs2.destroy();
            this.sidePanelRhs2.destroy();
            this.topsideLhs.destroy();
            this.topsideRhs.destroy();
            this.canisterHolderLhs.destroy();
            this.canisterHolderRhs.destroy();
            this.trayLhs.destroy();
            this.trayRhs.destroy();
            this.ammoHolder.destroy();
            this.canister.destroy();
            this.ammoBelt0.destroy();
            this.ammoBelt1.destroy();
        }
    }
}

interface ImageAlignments {
    readonly parent: number
    readonly baseBottom: number
    readonly baseTop: number
    readonly trayBottom: number
    readonly trayTop: number
    readonly buttonsBottom: number
    readonly buttonsTop: number
}

const alignments: Record<TFTeamObj["imgSuffix"], ImageAlignments> = {
    [TFTeam.RED.imgSuffix]: {
        parent: 2.41,
        baseBottom: -14.55,
        baseTop: 28.92,
        trayBottom: -9.36,
        trayTop: 6.31,
        buttonsBottom: -12.03,
        buttonsTop: -16.84
    },
    [TFTeam.BLU.imgSuffix]: {
        parent: 0.73,
        baseBottom: -18.05,
        baseTop: 31.52,
        trayBottom: -5.3,
        trayTop: 9.38,
        buttonsBottom: -13.78,
        buttonsTop: -15.09
    },
    [TFTeam.NEUTRAL.imgSuffix]: {
        parent: -1.32,
        baseBottom: -15.75,
        baseTop: 28.54,
        trayBottom: -7.21,
        trayTop: 6.92,
        buttonsBottom: -15.75,
        buttonsTop: -13.12
    }
};

export class TFDispenserUpgrader_01 extends TFBuildingAnimator<TFBuildingType.Dispenser> {
    baseBottom: SuroiSprite;
    baseTop: SuroiSprite;
    trayBottom: SuroiSprite;
    trayTop: SuroiSprite;
    buttonsBottom: SuroiSprite;
    buttonsTop: SuroiSprite;

    alignments: ImageAlignments;

    constructor(owner: TFDispenser) {
        super(owner);

        this.alignments = alignments[owner.tfTeam.imgSuffix];

        const {
            parent,
            baseBottom,
            baseTop,
            trayBottom,
            trayTop,
            buttonsBottom,
            buttonsTop
        } = this.alignments;

        this.owner
            .image
            .setFrame(this.withTeamName("tf_dispenser_ua_1_top"))
            .setVisible(true)
            .position.x = parent;

        this.baseBottom = new SuroiSprite();
        this.baseTop = new SuroiSprite();
        this.trayBottom = new SuroiSprite();
        this.trayTop = new SuroiSprite();
        this.buttonsBottom = new SuroiSprite();
        this.buttonsTop = new SuroiSprite();

        this.baseBottom
            .setFrame(this.withTeamName("tf_dispenser_ua_1_base_bottom"))
            .setZIndex(-3)
            .position.x = baseBottom;

        this.baseTop
            .setFrame(this.withTeamName("tf_dispenser_ua_1_base_top"))
            .setZIndex(-3)
            .position.x = baseTop;

        this.trayBottom
            .setFrame(this.withTeamName("tf_dispenser_ua_1_tray_bottom"))
            .setZIndex(-2)
            .position.x = trayBottom;

        this.trayTop
            .setFrame(this.withTeamName("tf_dispenser_ua_1_tray_top"))
            .setZIndex(-2)
            .position.x = trayTop;

        this.buttonsBottom
            .setFrame(this.withTeamName("tf_dispenser_ua_1_buttons"))
            .setZIndex(-1)
            .setScale(-1, 1)
            .pivot.x = buttonsBottom;

        this.buttonsTop
            .setFrame(this.withTeamName("tf_dispenser_ua_1_buttons"))
            .setZIndex(-1)
            .pivot.x = buttonsTop;

        this.owner.container.addChild(
            this.baseBottom, this.baseTop,
            this.trayBottom, this.trayTop,
            this.buttonsBottom, this.buttonsTop
        );
    }

    protected _finishExpandBase = true;
    protected _finishDeployTray = true;
    protected _finishDeployButtons = true;

    override animTicker(interp: number): void {
        const alignments = this.alignments;

        if (interp < 0.3) {
            const displacement = 10 * (interp / 0.3);

            this.baseBottom.position.x = alignments.baseBottom - displacement;
            this.baseTop.position.x = alignments.baseTop + displacement;
        } else {
            if (this._finishExpandBase) {
                this._finishExpandBase = false;
                this.baseBottom.position.x = alignments.baseBottom - 10;
                this.baseTop.position.x = alignments.baseTop + 10;
            }

            if (interp < 0.6) {
                const displacement = Numeric.remap(interp, 0.3, 0.6, 0, 23);

                this.trayBottom.position.x = alignments.trayBottom - displacement;
                this.trayTop.position.x = alignments.trayTop + displacement;
            } else {
                if (this._finishDeployTray) {
                    this._finishDeployTray = false;
                    this.trayBottom.position.x = alignments.trayBottom - 23;
                    this.trayTop.position.x = alignments.trayTop + 23;
                }

                if (interp < 0.9) {
                    const displacement = Numeric.remap(interp, 0.6, 0.9, 0, 15);

                    this.buttonsTop.pivot.x = alignments.buttonsTop - displacement;
                    this.buttonsBottom.pivot.x = alignments.buttonsBottom - displacement;
                } else {
                    if (this._finishDeployButtons) {
                        this._finishDeployButtons = false;
                        this.buttonsTop.pivot.x = alignments.buttonsTop - 15;
                        this.buttonsBottom.pivot.x = alignments.buttonsBottom - 15;
                    }
                }
            }
        }
    };

    override destroy(): void {
        super.destroy();

        this.baseBottom.destroy();
        this.baseTop.destroy();
        this.trayBottom.destroy();
        this.trayTop.destroy();
        this.buttonsBottom.destroy();
        this.buttonsTop.destroy();
    }
}

const coverAlignments: Record<TFTeamObj["imgSuffix"], readonly [number, number]> = {
    [TFTeam.RED.imgSuffix]: [-30.67, 2.41],
    [TFTeam.BLU.imgSuffix]: [-32.35, 0.73],
    [TFTeam.NEUTRAL.imgSuffix]: [-33.08, 0]
};
export class TFDispenserUpgrader_12 extends TFBuildingAnimator<TFBuildingType.Dispenser> {
    mysteryRect: SuroiSprite;
    cover: SuroiSprite;

    coverAlignment: readonly [number, number];

    constructor(
        owner: TFDispenser
    ) {
        super(owner);

        this.mysteryRect = new SuroiSprite();
        this.cover = new SuroiSprite();

        this.owner.image
            .setFrame(this.withTeamName("tf_dispenser_1"));

        this.mysteryRect
            .setFrame(this.withTeamName("tf_dispenser_ua_2_mysteryrect"))
            .setZIndex(2)
            .setScale(1, 0)
            .position.x = ({
                [TFTeam.RED.imgSuffix]: 2.41,
                [TFTeam.BLU.imgSuffix]: 0.73,
                [TFTeam.NEUTRAL.imgSuffix]: -1.32
            })[owner.tfTeam.imgSuffix];

        this.coverAlignment = coverAlignments[owner.tfTeam.imgSuffix];

        this.cover
            .setFrame(this.withTeamName("tf_dispenser_ua_2_cover"))
            .setZIndex(1)
            .position.x = this.coverAlignment[0];

        owner.container.addChild(this.mysteryRect, this.cover);
    }

    protected _expandedRect = true;
    protected _retractedCover = true;

    override animTicker(interp: number): void {
        if (interp < 0.5) {
            this.mysteryRect.scale.y = 2 * interp;
        } else {
            if (this._expandedRect) {
                this._expandedRect = false;
                this.owner.image
                    .setFrame(this.withTeamName("tf_dispenser_2"));
            }

            if (interp < 0.9) {
                this.cover.position.x = Numeric.remap(interp, 0.5, 0.9, this.coverAlignment[0], this.coverAlignment[1]);
            } else if (this._retractedCover) {
                this._retractedCover = false;
                this.cover.position.x = -2.41;
            }
        }
    };

    override destroy(): void {
        super.destroy();

        this.mysteryRect.destroy();
        this.cover.destroy();
    }
}
