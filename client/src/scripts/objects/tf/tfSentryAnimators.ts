import { ZIndexes } from "@common/constants";
import { EaseFunctions, Numeric, π, τ } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";
import { Container } from "pixi.js";
import { Game } from "../../game";
import { DebugRenderer } from "../../utils/debugRenderer";
import { SuroiSprite } from "../../utils/pixi";
import type { TFSentry } from "../tfBuilding";
import { pivots, reloadFrames, TFSentryCommonAdapter, TFSentryRocketLauncherFrames } from "./tfSentryAdapters";
import { TFToolbox } from "./tfToolbox";

// Adapters specifically made to animate Sentry level changes

// no multiple inheritance be like:
export abstract class TFSentryUpgradeAnimator extends TFSentryCommonAdapter {
    private readonly _bound: () => void;

    lastUpgradeUpdate: [time: number, progress: number, length: number];

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        if (owner.lastUpgradeUpdate === undefined) {
            this.lastUpgradeUpdate = [Date.now(), 0, owner.definition.constructionTime];
            console.warn(`Created an upgrade animator (${new.target.name}) for a Sentry whose 'lastUpgradeUpdate' field is undefined`);
        } else {
            this.lastUpgradeUpdate = owner.lastUpgradeUpdate;
        }

        Game.pixi.ticker.add(
            this._bound = () => this.animTicker(this.lastUpgradeUpdate[1] + ((Date.now() - this.lastUpgradeUpdate[0]) / this.lastUpgradeUpdate[2]))
        );
    }

    protected animTicker(interp: number): void {
        if (this !== this.owner._adapter) {
            console.warn(`Possible sentry gun resource leak: I am a ${this.constructor.name}, but my owner's adapter is a ${this.owner._adapter.constructor.name}; destroying myself`);
            this.destroy();
            return;
        }
    }

    override disable(): void {
        this.disabled = true;
    }

    override enable(): void {
        this.disabled = false;
    }

    protected override playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        console.error(`Firing animation called on sentry upgrade adapter (${this.constructor.name})`);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error(`Rocket firing animation called on sentry upgrade adapter (${this.constructor.name})`);
    }

    override updateDebugGraphics(): void {
        const sentry = this.owner;
        if (sentry.specificData.aimPoint !== undefined) {
            DebugRenderer.addCircle(0.3, sentry.specificData.aimPoint)
                .addLine(
                    Vec.add(
                        sentry.position,
                        Vec.rotate(this.def.spawnLocation, sentry.specificData.angle + sentry.rotation)
                    ),
                    sentry.specificData.aimPoint
                );
        }
    }

    destroy(): void {
        super.destroy();
        Game.pixi.ticker.remove(this._bound);
    }
}

export class TFSentryConstructor extends TFSentryUpgradeAnimator {
    toolbox: TFToolbox;

    baseContainer: Container;
    base: SuroiSprite;
    legLhs: SuroiSprite;
    legRhs: SuroiSprite;
    footLhs: SuroiSprite;
    footRhs: SuroiSprite;

    holder: SuroiSprite;
    chassis: SuroiSprite;
    barrel: SuroiSprite;

    protected ownsConstructorResources = true;

    isMini = false;
    readonly miniScale: number;

    override bodyRestPosition = Vec.create(26.5, 0);

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean,
        isMini = false
    ) {
        super(owner, ancestor, takeOwnership);

        this.isMini = isMini;
        this.miniScale = isMini ? 0.75 : 1;

        if (takeOwnership && ancestor instanceof TFSentryConstructor) {
            ancestor.ownsConstructorResources = false;

            this.toolbox = ancestor.toolbox;
            this.toolbox.tbContainer.position.copyFrom(owner.container.position);
            this.toolbox.tbContainer.rotation = owner.container.rotation;

            this.baseContainer = ancestor.baseContainer;
            this.base = ancestor.base;
            this.legLhs = ancestor.legLhs;
            this.legRhs = ancestor.legRhs;
            this.footLhs = ancestor.footLhs;
            this.footRhs = ancestor.footRhs;

            this.holder = ancestor.holder;
            this.chassis = ancestor.chassis;
            this.barrel = ancestor.barrel;
        } else {
            this.toolbox = new TFToolbox(this.owner.tfTeam, owner.container.position, owner.container.rotation);

            this.baseContainer = new Container();
            this.base = new SuroiSprite();
            this.legLhs = new SuroiSprite();
            this.legRhs = new SuroiSprite();
            this.footLhs = new SuroiSprite();
            this.footRhs = new SuroiSprite();

            this.holder = new SuroiSprite();
            this.chassis = new SuroiSprite();
            this.barrel = new SuroiSprite();
        }

        this.toolbox.tbContainer.pivot.x = this.miniScale * 22.16;
        this.toolbox.tbContainer.zIndex = ZIndexes.DeadObstacles + 1;
        owner.containers.push(this.toolbox.tbContainer);
        owner.updateLayer(true);

        this.baseContainer.position.x = -17.41;
        this.baseContainer.visible = false;

        this.base
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_base_0"))
            .setZIndex(1);

        this.legLhs
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_leg"))
            .setZIndex(1)
            .setScale(1, 0)
            .setAnchor(Vec.create(0.5, 1))
            .setPos(this.miniScale * -31.65, this.miniScale * -30.74);

        this.legRhs
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_leg"))
            .setZIndex(1)
            .setScale(1, 0)
            .setAnchor(Vec.create(0.5, 1))
            .setPos(this.miniScale * -31.65, this.miniScale * 30.74);

        this.footLhs
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_foot"))
            .setZIndex(2)
            .setPos(this.miniScale * -16.93, this.miniScale * -39.34);

        this.footRhs
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_foot"))
            .setZIndex(2)
            .setScale(1, -1)
            .setPos(this.miniScale * -16.93, this.miniScale * 39.34);

        this.body
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_vertical"))
            .setPivot(this.bodyRestPosition)
            .setScale(0.8)
            .setVisible(false)
            .setZIndex(5);

        this.holder
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_holder_0"))
            .setZIndex(2)
            .setVisible(false);

        this.chassis
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_chassis"))
            .setZIndex(4)
            .setPivot(Vec.create(0.42 * this.miniScale, 0))
            .setVisible(false);

        this.barrel
            .setFrame(this.withMiniTeam("tf_sentry_ua_0_barrel"))
            .setZIndex(3)
            .setPivot(Vec.create(-33.36 * this.miniScale, 12.32))
            .setVisible(false);

        this.baseContainer.addChild(
            this.base,
            this.legLhs,
            this.legRhs,
            this.footLhs,
            this.footRhs
        );

        this.bodyContainer.addChild(
            this.baseContainer,
            this.holder,
            this.chassis,
            this.barrel
        );

        this.owner.image.visible = false;
    }

    mini(frame: string): string {
        return `${frame}${this.isMini ? "_mini" : ""}`;
    }

    withMiniTeam(frame: string): string {
        return this.withTeamName(this.mini(frame));
    }

    protected _partiallyOpenToolbox = true;
    protected _fullyOpenToolbox = true;
    protected _rotateBase = true;
    protected _rotateFeet = true;
    protected _partiallyGround = true;
    protected _fullyGround = true;
    protected _extendRear0 = true;
    protected _extendRear1 = true;
    protected _extendRear2 = true;
    protected _finishExtendRear = true;
    protected _finishBodyRotation = true;
    protected _flattenBody0 = true;
    protected _tiltBodyUp = true;
    protected _flattenBody1 = true;
    protected _jerkBody = true;
    protected _startExtendChassis = true;
    protected _finishExtendChassis = true;
    protected _backUpBody = true;
    protected _startCloseHolder = true;
    protected _finishCloseHolder = true;
    protected _finishBuild = true;

    protected override animTicker(interp: number): void {
        super.animTicker(interp);
        if (interp > 1) {
            return;
        }

        if (interp < 0.028) return;

        if (this._partiallyOpenToolbox) {
            this._partiallyOpenToolbox = false;

            this.body.visible = true;
            this.baseContainer.visible = true;
        }

        if (interp < 0.055) {
            const bodyScale = Numeric.remap(interp, 0.028, 0.055, 0.8, 0.9);
            this.body.scale = bodyScale;
            this.toolbox.update(interp / 0.055);
            return;
        }

        if (this._fullyOpenToolbox) {
            this._fullyOpenToolbox = false;
            this.toolbox.update(1);
            this.body.scale = 0.9;
        }

        if (interp < 0.172) {
            const rotateInterp = Numeric.remap(interp, 0.055, 0.172, 0, 1);
            const rotation = rotateInterp * π;
            const x = this.miniScale * Numeric.lerp(-16.93, -29.99, rotateInterp);
            const y = this.miniScale * Numeric.lerp(39.94, 83.21, rotateInterp);
            const bodyScale = Numeric.lerp(0.9, 1, rotateInterp);

            this.baseContainer.rotation = -rotation;
            this.body.scale = bodyScale;

            this.footLhs
                .setPos(x, -y)
                .rotation = rotation;

            this.footRhs
                .setPos(x, y)
                .rotation = -rotation;

            this.legLhs.scale.y = rotateInterp;
            this.legRhs.scale.y = -rotateInterp;
            return;
        }

        if (this._rotateBase) {
            this._rotateBase = false;

            this.baseContainer.rotation = -π;
            this.body.scale = this.legLhs.scale.y = 1;
            this.legRhs.scale.y = -1;

            this.footLhs
                .setPos(this.miniScale * -29.99, this.miniScale * -83.21)
                .rotation = π;

            this.footRhs
                .setPos(this.miniScale * -29.99, this.miniScale * 83.21)
                .rotation = -π;
        }

        if (interp < 0.207) return;

        if (interp < 0.258) {
            const rotateInterp = Numeric.remap(interp, 0.207, 0.258, 0, 1);
            const rotation = Numeric.lerp(π, τ, rotateInterp);
            this.footLhs.anchor.y = 0.82;

            this.footRhs.anchor.y = this.miniScale * 0.82;
            this.footLhs.position.y = this.miniScale * -90.985;
            this.footRhs.position.y = this.miniScale * 90.985;

            this.footLhs.rotation = rotation;
            this.footRhs.rotation = -rotation;
            return;
        }

        if (this._rotateFeet) {
            this._rotateFeet = false;
            this.footLhs.anchor.y = 0.5;
            this.footRhs.anchor.y = 0.5;

            this.footLhs
                .setRotation(0)
                .position.y = this.miniScale * -98.76;

            this.footRhs
                .setRotation(0)
                .position.y = this.miniScale * 98.76;
        }

        if (interp < 0.284) {
            const x = Numeric.clamp(Numeric.remap(interp, 0.258, 0.284, -1, 1), 0, 1);
            this.body.pivot.x = Numeric.lerp(26.5, -0.92, x);
            return;
        }
        if (this._partiallyGround) {
            this._partiallyGround = false;

            this.baseContainer.rotation = 0;
            this.baseContainer.position.x = 0;

            this.base
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_base_1"))
                .pivot.x = -14.27;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_1"))
                .pivot.x = this.miniScale * -0.92;

            this.legLhs.visible = false;
            this.legRhs.visible = false;
            this.footLhs.visible = false;
            this.footRhs.visible = false;
        }

        if (interp < 0.318) return;
        if (this._fullyGround) {
            this._fullyGround = false;

            this.base
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_base_2"))
                .pivot.x = this.miniScale * -13.51;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_2"))
                .pivot.x = this.miniScale * 18.05;
        }

        if (interp < 0.353) {
            const x = Numeric.clamp(Numeric.remap(interp, 0.318, 0.353, -1, 1), 0, 1);
            this.body.pivot.x = this.miniScale * Numeric.lerp(-1.95, -19.69, x);
            return;
        }
        if (this._extendRear0) {
            this._extendRear0 = false;

            this.base
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_base_3"))
                .pivot.x = -13.51;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_3"))
                .pivot.x = this.miniScale * -39.69;
        }

        if (interp < 0.389) {
            const x = Numeric.remap(interp, 0.353, 0.389, 0, 1);
            this.body.pivot.x = this.miniScale * Numeric.lerp(-19.69, -47.9, x);
            return;
        }
        if (this._extendRear1) {
            this._extendRear1 = false;

            this.base
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_base_4"))
                .pivot.x = -13.51;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_4"))
                .pivot.x = this.miniScale * -67.9;
        }

        if (interp < 0.431) {
            const x = Numeric.clamp(Numeric.remap(interp, 0.389, 0.431, 0, 2), 0, 2);
            this.body.pivot.x = this.miniScale * Numeric.lerp(-47.9, -57.37, 1 - Math.abs(x - 1));
            return;
        }
        if (this._extendRear2) {
            this._extendRear2 = false;

            this.base
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_base_5"))
                .pivot.x = 3.98;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_vertical"))
                .pivot.x = this.miniScale * -12.37;
        }

        if (interp < 0.475) {
            this.body
                .setScale(
                    Numeric.lerp(
                        1,
                        1.1,
                        1 - Math.abs(Numeric.remap(interp, 0.431, 0.475, 0, 2) - 1) ** 2
                    )
                )
                .pivot.x = this.miniScale * Numeric.remap(interp, 0.431, 0.475, -12.37, 7.63);
            return;
        }
        if (this._finishExtendRear) {
            this._finishExtendRear = false;
            this.base
                .setFrame(this.withTeamName(this.isMini ? "tf_mini_sentry_base" : "tf_sentry_0_base"))
                .setScale(1)
                .pivot.x = 13.98;

            this.body
                .pivot.x = this.miniScale * 7.63;
        }

        if (interp < 0.517) return;

        if (interp < 0.689) {
            this.holder.visible = true;
            this.body.rotation = this.holder.rotation = Numeric.remap(interp, 0.517, 0.689, 0, -τ);
            return;
        }

        if (this._finishBodyRotation) {
            this.holder.setFrame(this.withMiniTeam("tf_sentry_ua_0_holder_1"));
            this._finishBodyRotation = false;
            this.body.rotation = this.holder.rotation = 0;
        }

        if (interp < 0.727) {
            const frameInterp = Numeric.remap(interp, 0.689, 0.727, 0, 1);
            const frame = ~~Numeric.lerp(4, 8, frameInterp);
            if (frame !== 4) {
                this.body
                    .setFrame(this.withMiniTeam(`tf_sentry_ua_0_body_${frame}`));
            }

            this.body
                .pivot.x = this.miniScale * Numeric.lerp(7.63, 62.38, frameInterp);

            return;
        }

        if (this._flattenBody0) {
            this._flattenBody0 = false;
            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_8"))
                .pivot.x = this.miniScale * 62.38;
        }

        if (interp < 0.747) {
            const frameInterp = Numeric.remap(interp, 0.727, 0.747, 0, 2);

            if (this._tiltBodyUp && frameInterp >= 1) {
                this._tiltBodyUp = false;

                this.body
                    .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_9"));
            }

            this.body
                .pivot.x = this.miniScale * Numeric.lerp(62.38, 76.32, 1 - Math.abs(frameInterp - 1));

            return;
        }

        if (this._flattenBody1) {
            this._flattenBody1 = false;
            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_8"))
                .pivot.x = this.miniScale * 62.38;
        }

        if (interp < 0.759) {
            const frameInterp = Numeric.remap(interp, 0.747, 0.759, 0, 1);
            const frame = ~~Numeric.lerp(9, 11, frameInterp);

            if (frame !== 9) {
                this.body
                    .setFrame(this.withMiniTeam(`tf_sentry_ua_0_body_${frame}`));
            }

            this.body
                .pivot.x = this.miniScale * Numeric.lerp(62.38, 15.14, frameInterp);

            return;
        }

        if (this._jerkBody) {
            this._jerkBody = false;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_11"))
                .pivot.x = this.miniScale * 15.14;
        }

        if (interp < 0.8) {
            if (this._startExtendChassis) {
                this._startExtendChassis = false;
                this.chassis.visible = true;
                this.barrel.visible = true;
            }

            const extendInterp = Numeric.remap(interp, 0.759, 0.8, 0, 1);

            this.body.pivot.x = this.miniScale * Numeric.lerp(15.14, 35.83, extendInterp);
            this.chassis.pivot.x = this.miniScale * Numeric.lerp(0.72, -44.46, extendInterp);

            if (interp >= 0.78) {
                this.barrel
                    .pivot.x = this.miniScale * Numeric.remap(interp, 0.78, 0.8, -33.36, -80.46);
            }
            return;
        }

        if (this._finishExtendChassis) {
            this._finishExtendChassis = false;

            this.body.pivot.x = this.miniScale * 35.83;
            this.chassis.pivot.x = this.miniScale * -44.46;
            this.barrel.pivot.x = this.miniScale * -80.46;
        }

        if (interp < 0.875) {
            const backUpInterp = Numeric.remap(interp, 0.8, 0.875, 0, 1);

            this.body.pivot.x = this.miniScale * Numeric.lerp(35.83, 70.49, backUpInterp);
            this.chassis.pivot.x = this.miniScale * Numeric.lerp(-44.46, -9.8, backUpInterp);
            this.barrel.pivot.x = this.miniScale * Numeric.lerp(-80.46, -45.8, backUpInterp);

            return;
        }

        if (this._backUpBody) {
            this._backUpBody = false;

            this.body.pivot.x = this.miniScale * 70.49;
            this.chassis.pivot.x = this.miniScale * -9.8;
            this.barrel.pivot.x = this.miniScale * -45.8;
        }

        if (interp < 0.9) return;

        if (this._startCloseHolder) {
            this._startCloseHolder = false;

            this.holder.setFrame(this.withMiniTeam("tf_sentry_ua_0_holder_2"));
        }

        if (interp < 0.95) return;
        if (this._finishCloseHolder) {
            this._finishCloseHolder = false;

            this.barrel.visible = false;
            this.chassis.visible = false;
            this.holder.visible = false;

            this.body
                .setFrame(this.withTeamName(this.isMini ? "tf_mini_sentry_body_disabled" : "tf_sentry_0_disabled"))
                .pivot.x = this.miniScale * 39.14;
        }

        if (interp < 0.975) return;
        if (this._finishBuild) {
            this._finishBuild = false;

            this.body
                .setFrame(this.withMiniTeam("tf_sentry_ua_0_body_final"))
                .pivot.x = this.miniScale * 26.97;
        }
    };

    protected override playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        console.error("Firing animation called on 'single -> gatling' adapter");
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket firing animation called on 'single -> gatling' adapter");
    }

    override destroy(): void {
        super.destroy();

        if (this.ownsConstructorResources) {
            this.toolbox.destroy();
            this.baseContainer.destroy();
            this.base.destroy();
            this.legLhs.destroy();
            this.legRhs.destroy();
            this.footLhs.destroy();
            this.footRhs.destroy();
            this.holder.destroy();
            this.chassis.destroy();
            this.barrel.destroy();
        }
        this.owner.image.visible = true;
    }
}

const sgCapFrameCount = 12;
const sgHousingFrames = 5;
const sgWiringPivots = [
    Vec.create(33.09, 13.24),
    Vec.create(68.89, -3.46),
    Vec.create(70.01, -3.46)
];
const sgBottomBeltXPivots = [
    20.81,
    39.01
];

export class TFSentrySingleToGatlingAdapter extends TFSentryUpgradeAnimator {
    barrel: SuroiSprite;
    backBody: SuroiSprite;
    cap: SuroiSprite;

    housingLhs: SuroiSprite;
    housingRhs: SuroiSprite;

    barrelLhs: SuroiSprite;
    barrelRhs: SuroiSprite;

    beltLhs: SuroiSprite;
    beltRhs: SuroiSprite;

    bottomBelt: SuroiSprite;

    wiring: SuroiSprite;

    protected ownsTransitoryResources = true;

    override bodyRestPosition = Vec.create(14.08, 0);

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.owner.image
            .setFrame(this.withTeamName("tf_sentry_0_base"))
            .setPos(-13.98, 0)
            .visible = true;
        this.body
            .setFrame(this.withTeamName("tf_sentry_ua_support_1_0"))
            .setPivot(this.bodyRestPosition)
            .setZIndex(-2);

        if (takeOwnership && ancestor instanceof TFSentrySingleToGatlingAdapter) {
            ancestor.ownsTransitoryResources = false;

            this.backBody = ancestor.backBody;
            this.cap = ancestor.cap;
            this.barrel = ancestor.barrel;
            this.housingLhs = ancestor.housingLhs;
            this.housingRhs = ancestor.housingRhs;
            this.wiring = ancestor.wiring;
            this.bottomBelt = ancestor.bottomBelt;

            this.barrelLhs = ancestor.barrelLhs;
            this.barrelRhs = ancestor.barrelRhs;
            this.beltLhs = ancestor.beltLhs;
            this.beltRhs = ancestor.beltRhs;
        } else {
            this.barrel = new SuroiSprite();
            this.wiring = new SuroiSprite();
            this.bottomBelt = new SuroiSprite();
            this.backBody = new SuroiSprite();
            this.cap = new SuroiSprite();
            this.housingLhs = new SuroiSprite();
            this.housingRhs = new SuroiSprite();

            this.barrelLhs = new SuroiSprite();
            this.barrelRhs = new SuroiSprite();
            this.beltLhs = new SuroiSprite();
            this.beltRhs = new SuroiSprite();
        }

        this.backBody
            .setFrame(this.withTeamName("tf_sentry_ua_body_1_0"))
            .setPivot(Vec.create(87.09, 0))
            .setZIndex(1);
        this.cap
            .setFrame(this.withTeamName("tf_sentry_ua_cap_0"))
            .setPivot(Vec.create(91.82, 0))
            .setZIndex(3)
            .setVisible(false);
        this.barrel
            .setFrame(this.withTeamName("tf_sentry_0_barrel"))
            .setPivot(Vec.create(-78.01, 12.32))
            .setZIndex(1);

        // used as the initial unified housing, then swapped to become the top half of the split
        this.housingLhs
            .setFrame(this.withTeamName("tf_sentry_ua_housing_1"))
            .setPivot(Vec.create(-17.89, 0))
            .setZIndex(2);

        this.housingRhs
            .setFrame(this.withTeamName("tf_sentry_ua_housing_half_1_0"))
            .setScale(1, -1)
            .setPivot(Vec.create(-17.89, 32.48))
            .setVisible(false)
            .setZIndex(2);

        this.wiring
            .setFrame("tf_sentry_ua_wires_1_0")
            .setPivot(Vec.create(33.09, 0))
            .setZIndex(2)
            .setVisible(false);

        this.bottomBelt
            .setFrame(this.withTeamName("tf_sentry_ua_belt_1_0"))
            .setPivot(Vec.create(20.81, 0))
            .setZIndex(-2)
            .setVisible(false);

        const barrel = (sprt: SuroiSprite, sign: 1 | -1): void => {
            sprt.setFrame(this.withTeamName("tf_sentry_gatling_0"))
                .setAnchor(Vec.create(0, 0.5))
                .setPivot(Vec.create(52.575, sign * 70.76))
                .setZIndex(-1)
                .setVisible(false);
        };

        const belt = (sprt: SuroiSprite, sign: 1 | -1): void => {
            sprt.setFrame(this.withTeamName("tf_sentry_belt_0"))
                .setScale(1, sign)
                .setAnchor(Vec.create(24.19 / 40.99, 1))
                .setVPos(Vec.create(-1.27, -sign * 79.08))
                .setZIndex(3)
                .setVisible(false);
        };

        barrel(this.barrelLhs, 1);
        barrel(this.barrelRhs, -1);

        belt(this.beltLhs, 1);
        belt(this.beltRhs, -1);

        this.bodyContainer.addChild(
            this.barrel,
            this.backBody,
            this.cap,
            this.housingLhs,
            this.housingRhs,
            this.barrelLhs,
            this.barrelRhs,
            this.wiring,
            this.beltLhs,
            this.beltRhs,
            this.bottomBelt
        );
    }

    // animation progress variables to make sure we only do stuff once
    protected _retractBarrel = true;
    protected _changeBase = true;
    protected _changeBaseFinal = true;
    protected _ejectCap = true;
    protected _deleteCap = true;
    protected _doWiring = true;
    protected _finishWiring = true;
    protected _splitHousing = true;
    protected _finishSplit = true;
    protected _startBarrelExtendLhs = true;
    protected _startBarrelExtendRhs = true;
    protected _finishBarrelExtendLhs = true;
    protected _finishBarrelExtendRhs = true;
    protected _startSmallBelt = true;
    protected _finishSmallBelt = true;
    protected _startBottomBelt = true;
    protected _finishBottomBelt = true;

    protected override animTicker(interp: number): void {
        super.animTicker(interp);
        if (interp > 1) {
            return;
        }

        if (interp < 0.1) {
            this.barrel.position.x = Numeric.remap(interp, 0, 0.1, 0, -35.28);
        } else if (this._retractBarrel) {
            this._retractBarrel = false;
            this.barrel.visible = false;
        }

        if (interp >= 0.15) {
            if (this._ejectCap) {
                this._ejectCap = false;
                this.cap.visible = true;
                this.backBody
                    .setFrame(this.withTeamName("tf_sentry_ua_body_1_1"))
                    .pivot.x = 82.76;
            }
        }

        if (interp >= 0.2) {
            if (interp < 0.3) {
                if (this._changeBase) {
                    this._changeBase = false;
                    this.owner.image
                        .setFrame(this.withTeamName("tf_sentry_ua_base_1"));
                }
            } else if (interp >= 0.3) {
                if (this._changeBaseFinal) {
                    this._changeBaseFinal = false;
                    this.owner.image
                        .setFrame(this.withTeamName("tf_sentry_1_base"));
                }
            }

            if (interp < 0.35) {
                const capInterp = Numeric.remap(interp, 0.2, 0.35, 0, 1);
                this.cap.position.x = EaseFunctions.circOut(capInterp) * -160;
                this.cap
                    .setFrame(
                        this.withTeamName(`tf_sentry_ua_cap_${~~(EaseFunctions.cubicOut(capInterp) * (1.5 * sgCapFrameCount + 1)) % sgCapFrameCount}`)
                    )
                    .setScale(
                        Numeric.lerp(1, 0.8, EaseFunctions.circOut(capInterp))
                    );

                this.backBody.pivot.x = Numeric.lerp(82.76, 102.16, capInterp);
            } else {
                if (this._doWiring) {
                    this._doWiring = false;
                    this.wiring.visible = true;
                }

                if (this._deleteCap) {
                    this._deleteCap = true;
                    this.backBody.pivot.x = 102.16;
                    this.cap.visible = false;
                }

                if (interp < 0.5) {
                    const frameIndex = ~~Numeric.remap(interp, 0.35, 0.5, 0, sgWiringPivots.length);
                    this.wiring
                        .setFrame(`tf_sentry_ua_wires_1_${frameIndex}`)
                        .setPivot(sgWiringPivots[frameIndex]);
                } else if (this._finishWiring) {
                    this._finishWiring = false;
                    const last = sgWiringPivots.length - 1;
                    this.wiring
                        .setFrame(`tf_sentry_ua_wires_1_${last}`)
                        .setPivot(sgWiringPivots[last]);
                }
            }
        }

        if (interp >= 0.25) {
            if (this._splitHousing) {
                this._splitHousing = false;

                this.housingLhs
                    .setFrame(this.withTeamName("tf_sentry_ua_housing_half_1_0"))
                    .setPivot(Vec.create(-17.89, 32.48));
                this.housingRhs.setVisible(true);
            }

            if (interp < 0.4) {
                const splitInterp = Numeric.remap(interp, 0.25, 0.4, 0, 1);
                const targetX = Numeric.lerp(-17.89, 19, EaseFunctions.cubicIn(splitInterp));
                const targetY = Numeric.lerp(32.48, 70.76, splitInterp);

                this.housingLhs.pivot.x = this.housingRhs.pivot.x = targetX;
                this.housingLhs.pivot.y = this.housingRhs.pivot.y = targetY;

                const frame = this.withTeamName(`tf_sentry_ua_housing_half_1_${~~(splitInterp * sgHousingFrames)}`);
                this.housingLhs.setFrame(frame);
                this.housingRhs.setFrame(frame);
            } else if (this._finishSplit) {
                this._finishSplit = false;

                this.body.setFrame(this.withTeamName("tf_sentry_ua_support_1_1"));
                this.housingLhs.pivot.x = this.housingRhs.pivot.x = 19;
                this.housingLhs.pivot.y = this.housingRhs.pivot.y = 70.76;
                const frame = this.withTeamName(`tf_sentry_ua_housing_half_1_${sgHousingFrames - 1}`);
                this.housingLhs.setFrame(frame);
                this.housingRhs.setFrame(frame);
            }
        }

        if (interp >= 0.5) {
            if (this._startBarrelExtendLhs) {
                this._startBarrelExtendLhs = false;

                this.barrelLhs
                    .setVisible(true)
                    .setScale(88.64 / 125.85, 1);
            }

            if (interp < 0.7) {
                // mostly straight line that has a bump for 0.9 ≤ x ≤ 1
                // passes through (0, 0) and (1, 1)
                const customInterp = (n: number): number => n - 0.75 * Math.sin(τ * (n - 1)) * Math.exp(-40 * (n - 1) ** 2);

                if (interp < 0.65) {
                    const extensionInterpLeft = Numeric.remap(interp, 0.5, 0.65, 0, 1);
                    const scaleLeft = Numeric.lerp(88.64 / 125.85, 1, customInterp(extensionInterpLeft));
                    const positionLeft = Numeric.lerp(52.575, -33.065, EaseFunctions.quadraticOut(extensionInterpLeft));

                    this.barrelLhs.scale.x = scaleLeft;
                    this.barrelLhs.pivot.x = positionLeft;
                } else if (this._finishBarrelExtendLhs) {
                    this._finishBarrelExtendLhs = true;
                    this.barrelLhs.scale.x = 1;
                    this.barrelLhs.pivot.x = -33.065;
                }

                if (interp >= 0.55) {
                    if (this._startBarrelExtendRhs) {
                        this._startBarrelExtendRhs = false;
                        this.barrelRhs
                            .setVisible(true)
                            .setScale(88.64 / 125.85, 1);
                    }

                    const extensionInterpRight = Numeric.remap(interp, 0.55, 0.7, 0, 1);
                    const scaleRight = Numeric.lerp(88.64 / 125.85, 1, customInterp(extensionInterpRight));
                    const positionRight = Numeric.lerp(52.575, -33.065, EaseFunctions.quadraticOut(extensionInterpRight));

                    this.barrelRhs.scale.x = scaleRight;
                    this.barrelRhs.pivot.x = positionRight;
                }
            } else if (interp < 0.8) {
                if (this._finishBarrelExtendRhs) {
                    this._finishBarrelExtendRhs = true;
                    this.barrelRhs.scale.x = 1;
                    this.barrelRhs.pivot.x = -33.065;
                }

                if (this._startSmallBelt) {
                    this._startSmallBelt = true;
                    this.beltLhs.visible = this.beltRhs.visible = true;
                    this.beltLhs.scale.y = this.beltRhs.scale.y = 0;
                }

                this.beltRhs.scale.y = -(this.beltLhs.scale.y = Numeric.remap(interp, 0.7, 0.8, 0, 1));
            } else if (interp < 0.95) {
                if (this._finishSmallBelt) {
                    this._finishSmallBelt = true;
                    this.beltRhs.scale.y = -(this.beltLhs.scale.y = 1);
                }

                if (this._startBottomBelt) {
                    this._startBottomBelt = true;
                    this.bottomBelt.visible = true;
                }

                const frameIndex = ~~Numeric.remap(interp, 0.8, 0.95, 0, sgBottomBeltXPivots.length);
                this.bottomBelt.setFrame(this.withTeamName(`tf_sentry_ua_belt_1_${frameIndex}`));
                this.bottomBelt.pivot.x = sgBottomBeltXPivots[frameIndex];
            } else {
                if (this._finishBottomBelt) {
                    this._finishBottomBelt = true;
                    const last = sgBottomBeltXPivots.length - 1;
                    this.bottomBelt.setFrame(this.withTeamName(
                        `tf_sentry_ua_belt_1_${last}`
                    ));
                    this.bottomBelt.pivot.x = sgBottomBeltXPivots[last];
                }
            }
        }
    };

    override destroy(): void {
        super.destroy();

        if (!this.ownsTransitoryResources) return;

        this.barrel.destroy();
        this.cap.destroy();
        this.backBody.destroy();

        this.housingLhs.destroy();
        this.housingRhs.destroy();
        this.barrelLhs.destroy();
        this.barrelRhs.destroy();
        this.beltLhs.destroy();
        this.beltRhs.destroy();
        this.bottomBelt.destroy();
        this.wiring.destroy();
    }
}

const grBaseFrames = 4;
const grBasePos = [-3.02, -7.71, -11.03, -20.4, -29.51];
const grChassisFrames = 5;
const grChassisPos = [81.84, 80.62, 78.63, 66.47, 64.51];
const grWirePos = [70.07, 76.42, 84.74, 93.09, 95.98];

export class TFSentryGatlingToRocketAdapter extends TFSentryUpgradeAnimator {
    protected ownsTransitoryResources = true;

    override bodyRestPosition = Vec.create(3.43, 0);

    chassis: SuroiSprite;
    lowerBody: SuroiSprite;
    wires: SuroiSprite;
    rocketLauncher: SuroiSprite;

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.owner.image
            .setFrame(this.withTeamName("tf_sentry_1_base"))
            .setPos(-13.85, 0)
            .visible = true;
        this.body
            .setFrame(this.withTeamName("tf_sentry_ua_body_2_0"))
            .setPivot(this.bodyRestPosition)
            .setZIndex(1);

        if (takeOwnership && ancestor instanceof TFSentryGatlingToRocketAdapter) {
            ancestor.ownsTransitoryResources = false;
            this.chassis = ancestor.chassis;
            this.lowerBody = ancestor.lowerBody;
            this.wires = ancestor.wires;
            this.rocketLauncher = ancestor.rocketLauncher;
        } else {
            this.chassis = new SuroiSprite();
            this.lowerBody = new SuroiSprite();
            this.wires = new SuroiSprite();
            this.rocketLauncher = new SuroiSprite();
        }

        this.chassis
            .setFrame(this.withTeamName("tf_sentry_ua_chassis_2_0"))
            .setVisible(false)
            .setPivot(Vec.create(grChassisPos[0], 0))
            .setZIndex(0);

        this.lowerBody
            .setFrame(this.withTeamName("tf_sentry_ua_body_lower_2"))
            .setVisible(false)
            .setPivot(Vec.create(31.32, 0))
            .setZIndex(-2);

        this.wires
            .setFrame("tf_sentry_ua_wires_2_0")
            .setVisible(false)
            .setPivot(Vec.create(grWirePos[0], 0))
            .setZIndex(2);

        this.rocketLauncher
            .setFrame(this.withTeamName("tf_sentry_2_rocket_launcher_reload_4"))
            .setVisible(false)
            .setPivot(Vec.create(101.13, 0))
            .setZIndex(2);

        this.bodyContainer.addChild(
            this.chassis,
            this.lowerBody,
            this.wires,
            this.rocketLauncher
        );
    }

    protected _changeBaseFinal = true;
    protected _tiltBodyDown = true;
    protected _resetBody = true;
    protected _finishChassisTilt = true;

    protected override animTicker(interp: number): void {
        super.animTicker(interp);
        if (interp > 1) {
            return;
        }

        if (interp < 0.4) {
            const frameIdx = Math.round(Numeric.remap(interp, 0, 0.4, -1, grBaseFrames));

            if (frameIdx >= 0) {
                let frame = `tf_sentry_ua_base_2_${frameIdx}`;
                if (frameIdx === grBaseFrames) {
                    frame = "tf_sentry_2_base";
                }

                if (frameIdx >= 1 && this._tiltBodyDown) {
                    this._tiltBodyDown = false;
                    this.body
                        .setFrame(this.withTeamName("tf_sentry_1_disabled"))
                        .pivot.x = 6.48;
                }

                this.owner.image
                    .setFrame(this.withTeamName(frame))
                    .position.x = grBasePos[frameIdx];
            }
        } else if (this._changeBaseFinal) {
            this._changeBaseFinal = false;
            this.owner.image
                .setFrame(this.withTeamName("tf_sentry_2_base"))
                .position.x = -29.51;
        }

        if (interp > 0.45) {
            if (this._resetBody) {
                this._resetBody = false;

                this.body
                    .setFrame(this.withTeamName("tf_sentry_ua_body_2_1"))
                    .pivot.x = -44.02;

                this.chassis.visible = true;
                this.wires.visible = true;
                this.lowerBody.visible = true;
            }

            if (interp < 0.55) {
                const frameIdx = Math.round(Numeric.remap(interp, 0.45, 0.55, 0, grChassisFrames - 1));

                this.chassis
                    .setFrame(this.withTeamName(`tf_sentry_ua_chassis_2_${frameIdx}`))
                    .pivot.x = grChassisPos[frameIdx];

                this.wires
                    .setFrame(`tf_sentry_ua_wires_2_${frameIdx}`)
                    .pivot.x = grWirePos[frameIdx];

                if (frameIdx === grChassisFrames - 1) {
                    this.rocketLauncher.visible = true;
                }
            } else {
                if (interp < 0.9) {
                    const frameIdx = Math.round(Numeric.lerp(4, reloadFrames, Numeric.remap(interp, 0.55, 0.9, 0, 1) ** 2));

                    if (frameIdx === reloadFrames) {
                        this.rocketLauncher
                            .setFrame(this.withTeamName(TFSentryRocketLauncherFrames.Idle))
                            .pivot.x = 73.96;
                    } else {
                        this.rocketLauncher
                            .setFrame(
                                this.withTeamName(`${TFSentryRocketLauncherFrames.Reload}_${frameIdx}`)
                            )
                            .pivot.x = pivots[frameIdx];
                    }
                }
            }
        }
    };

    override updateDebugGraphics(): void {
        const sentry = this.owner;

        if (sentry.specificData.aimPoint !== undefined) {
            const spawnLocationLhs = Vec.clone(this.def.spawnLocation);
            const spawnLocationRhs: Vector = { x: spawnLocationLhs.x, y: -spawnLocationLhs.y };

            DebugRenderer.addCircle(0.3, sentry.specificData.aimPoint)
                .addLine(
                    Vec.add(
                        sentry.position,
                        Vec.rotate(spawnLocationLhs, sentry.specificData.angle + sentry.rotation)
                    ),
                    sentry.specificData.aimPoint
                )
                .addLine(
                    Vec.add(
                        sentry.position,
                        Vec.rotate(spawnLocationRhs, sentry.specificData.angle + sentry.rotation)
                    ),
                    sentry.specificData.aimPoint
                );
        }
    }

    override destroy(): void {
        super.destroy();

        if (!this.ownsTransitoryResources) return;

        this.chassis.destroy();
        this.lowerBody.destroy();
        this.wires.destroy();
        this.rocketLauncher.destroy();
    }
}
