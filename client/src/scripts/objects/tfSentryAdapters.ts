import { ZIndexes } from "@common/constants";
import type { TFBuildingLevelData } from "@common/definitions/tf/tfBuildings";
import { type TFBuildingType, TFConstants, TFSentryAnimation, TFSentryConstants, TFSentryState } from "@common/definitions/tf/tfConstants";
import { getEffectiveZIndex } from "@common/utils/layer";
import { EaseFunctions, Geometry, Numeric, τ } from "@common/utils/math";
import type { Timeout } from "@common/utils/misc";
import { randomBoolean, randomFloat, randomSign } from "@common/utils/random";
import { type Vector, Vec } from "@common/utils/vector";
import { Container } from "pixi.js";
import { Game } from "../game";
import { CameraManager } from "../managers/cameraManager";
import { ParticleManager } from "../managers/particleManager";
import { PIXI_SCALE } from "../utils/constants";
import { DebugRenderer } from "../utils/debugRenderer";
import { SuroiSprite } from "../utils/pixi";
import type { Tween } from "../utils/tween";
import { type TFSentry, withTeamName } from "./tfBuilding";

/**
 * An adapter in this context is a class responsible for animating a sentry gun's various functions
 * for example: turning, shooting, its wrangler laser, etc
 *
 * Adapters also implement the concept of *ownership*, and the ability to transfer it—since a single
 * sentry somewhat frequently changes adapters, it's a good idea to implement functionality for an
 * old handler to transfer its data to a new handler. This is split into two parts: the
 * {@link _performHandoff()} method, and the {@code takeOwnership} flag. The first part is a method
 * responsible for copying data between adapters, whilst the second is responsible for transferring
 * ownership of managed resources.
 *
 * Typically, only subclasses of {@linkcode Container} (such as {@linkcode SuroiSprite}) are transferred;
 * other classes that need to be managed/cleaned up, such as {@link Timeout}, usually aren't
 * transferred. Check the documentation of the subclass in question for an indication to the contrary.
 *
 * @note The implementation currently only attempts to transfer fields 1:1 between two adapters of the
 * same type. A more judicious implementation would use some sort of object pool.
 */
export abstract class TFSentryCommonAdapter {
    readonly owner: TFSentry;
    bodyContainer: Container;
    body: SuroiSprite;
    wranglerShield: SuroiSprite;
    wranglerLaser: SuroiSprite;
    wranglerSpot: SuroiSprite;

    wranglerTargetSpot?: Vector;

    abstract bodyRestPosition: Vector;

    def: TFBuildingLevelData<TFBuildingType.Sentry>;

    protected ownsCommonResources = true;

    /**
     * @param owner         The Sentry to which this adapter belongs
     * @param ancestor      The ancestor to this adapter, if applicable
     * @param takeOwnership If an ancestor is specified, this controls whether to
     *                      assume ownership of that adapter's resources, or to create new versions.
     */
    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        takeOwnership = (takeOwnership ?? false) && (ancestor !== undefined);

        this.owner = owner;
        this.def = owner.specificData.isMini
        // validated on sentry creation
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            ? owner.definition.mini!
            : owner.levelData;

        // takeOwnership is set to false if ancestor is undefined
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const _ancestor = ancestor!;

        if (takeOwnership) {
            const selfName = new.target.name;
            const ancestorName = _ancestor.constructor.name;
            if (owner !== _ancestor?.owner) {
                console.warn(
                    `Adapter '${selfName}' was instructed to take ownership of other adapter '${ancestorName}', `
                    + "but the two adapters belong to different sentries. Ownership transfer cancelled."
                );
                takeOwnership = false;
            }
        }

        if (takeOwnership) {
            _ancestor.ownsCommonResources = false;

            this.bodyContainer = _ancestor.bodyContainer;
            this.bodyContainer.removeChildren();
            this.body = _ancestor.body;
            // HACK taking ownership of smth makes it impossible to use
            //      _performHandoff on it because it gets reset, replacing
            //      the data that _performHandoff would have used

            // this.wranglerShield = _ancestor.wranglerShield;
            // this.wranglerLaser = _ancestor.wranglerLaser;
            // this.wranglerSpot = _ancestor.wranglerSpot;
        } else {
            this.bodyContainer = new Container();
            this.body = new SuroiSprite();
        }
        this.wranglerShield = new SuroiSprite();
        this.wranglerLaser = new SuroiSprite();
        this.wranglerSpot = new SuroiSprite();

        this.wranglerShield
            .setFrame(this.withTeamName("tf_wrangler_shield"))
            .setZIndex(5)
            .setVisible(false);

        this.wranglerLaser
            .setFrame(this.withTeamName("tf_wrangler_laser"))
            .setZIndex(3)
            .setVisible(false)
            .setAnchor(Vec.create(0, 0.5))
            .setVPos(Vec.scale(this.def.laserSpot, PIXI_SCALE));

        this.wranglerSpot
            .setFrame(this.withTeamName("tf_wrangler_spot"))
            .setZIndex(3)
            .setVisible(false);

        this.body
            .setFrame(this.withTeamName(`tf_sentry_${this.owner.level}_body`))
            .setZIndex(2);

        this.bodyContainer.position.copyFrom(this.owner.container.position);

        this.bodyContainer
            .addChild(this.body/* , this.wranglerShield, this.wranglerLaser, this.wranglerSpot */);

        if (!takeOwnership) {
            CameraManager.addObject(this.bodyContainer);
        }
        this.bodyContainer
            .addChild(this.wranglerShield, this.wranglerLaser, this.wranglerSpot);

        if (this.owner.dead) {
            this.bodyContainer.visible = false;
        }

        if (ancestor !== undefined) {
            this._performHandoff(ancestor, takeOwnership);
        }

        ancestor?.wranglerShield.destroy();
        ancestor?.wranglerLaser.destroy();
        ancestor?.wranglerSpot.destroy();
    }

    /**
     * A method called on construction (after all other fields have been initialized,
     * either thru transfer of ownership or from fresh instances) used to transfer state
     * between an old adapter and a new one. No assumptions are made about either
     * handler's specific identity; it is the implementor's job to identify the subclasses
     * and act as they see fit
     * @param old           The old adapter to adapt data from. Will not have been destroyed by
     *                      the time this method is called, but likely will be
     * @param tookOwnership Whether this adapter has taken ownership of the other adapter's
     *                      (specifically, `old`'s) fields as part of its construction process.
     *                      This usually implies that there is no need to copy over data.
     */
    protected _performHandoff(old: TFSentryCommonAdapter, tookOwnership: boolean): void {
        this.wranglerShield.alpha = old.wranglerShield.alpha;
        this.wranglerShield.visible = old.wranglerShield.visible;

        this.wranglerLaser.scale.x = old.wranglerLaser.scale.x;
        this.wranglerLaser.visible = old.wranglerLaser.visible;
        this.wranglerLaser.rotation = old.wranglerLaser.rotation;

        this.wranglerSpot.alpha = old.wranglerSpot.alpha;
        this.wranglerSpot.visible = old.wranglerSpot.visible;
        this.wranglerSpot.position.copyFrom(old.wranglerSpot.position);

        this.wranglerTargetSpot = old.wranglerTargetSpot;

        // compensate for the fact that the laser's origin shifts
        if (this.owner.specificData.isWrangled) {
            this._aimLaser();
        }
    }

    protected withTeamName(name: string): string {
        return withTeamName(name, this.owner.tfTeam);
    }

    disabled = false;
    delayedWranglerLaser = false;
    wranglerShieldFadeOut?: Tween<SuroiSprite>;
    startWrangle(): void {
        this.wranglerShield.visible = true;
        this.wranglerShield.alpha = 1;
        this.wranglerShieldFadeOut?.kill();
        this.wranglerShieldFadeOut = undefined;
        this.delayedWranglerLaser = this.owner.upgrading;
        this.wranglerLaser.visible = !this.delayedWranglerLaser;
        this.wranglerSpot.visible = !this.delayedWranglerLaser;
    }

    endWrangle(): void {
        this.wranglerShieldFadeOut = Game.addTween({
            target: this.wranglerShield,
            to: { alpha: 0 },
            ease: EaseFunctions.circIn,
            duration: TFSentryConstants.wranglerDisableTime,
            onComplete: () => {
                this.killWranglerFX();
            }
        });
        this.delayedWranglerLaser = false;
        this.wranglerLaser.visible = false;
        this.wranglerSpot.visible = false;
    }

    killWranglerFX(): void {
        this.wranglerShieldFadeOut = undefined;
        this.wranglerShield.alpha = 1;
        this.wranglerShield.visible = false;
        this.wranglerLaser.visible = false;
        this.wranglerSpot.visible = false;
    }

    update(): void {
        if (this.owner.state === TFSentryState.Disabled) {
            this.disable();
        } else {
            if (this.disabled) {
                this.enable();
            }

            if (!this.owner.upgrading) {
                this.wranglerTargetSpot = this.owner.specificData.aimPoint;
            }
            this._aimLaser();
        }
    }

    protected _aimLaser(): void {
        const owner = this.owner;
        if (this.wranglerTargetSpot === undefined) return;

        const laserOrigin = Vec.add(
            owner.position,
            Vec.rotate(owner.levelData.laserSpot, owner.specificData.angle + owner.rotation)
        );
        const aimPoint = this.wranglerTargetSpot;

        this.wranglerLaser.scale.x = Geometry.distance(
            laserOrigin,
            aimPoint
        ) * PIXI_SCALE / 100;

        this.wranglerLaser.rotation = Math.atan2(
            aimPoint.y - laserOrigin.y,
            aimPoint.x - laserOrigin.x
        ) - this.owner.specificData.angle - this.owner.rotation;

        this.wranglerSpot.setVPos(
            Vec.scale(
                Vec.rotate(
                    Vec.sub(aimPoint, owner.position),
                    -owner.specificData.angle - owner.rotation
                ),
                PIXI_SCALE
            )
        );
    }

    disable(): void {
        this.disabled = true;
        this.body.setFrame(
            this.withTeamName(`tf_sentry_${this.owner.level}_disabled`)
        );
    }

    enable(): void {
        this.disabled = false;
        this.body.setFrame(
            this.withTeamName(`tf_sentry_${this.owner.level}_body`)
        ).setPivot(this.bodyRestPosition);
    }

    playAnimation(anim: TFSentryAnimation): void {
        switch (anim) {
            case TFSentryAnimation.Firing:
            case TFSentryAnimation.DryFiring:
            case TFSentryAnimation.FiringAlt:
            case TFSentryAnimation.DryFiringAlt: {
                const isDry = anim === TFSentryAnimation.DryFiring || anim === TFSentryAnimation.DryFiringAlt;
                const isAlt = anim === TFSentryAnimation.FiringAlt || anim === TFSentryAnimation.DryFiringAlt;

                this.playFiringAnimation(isDry, isAlt);
                break;
            }
            case TFSentryAnimation.RocketFire:
            case TFSentryAnimation.DryRocketFire: {
                this.playRocketAnimation(anim === TFSentryAnimation.DryRocketFire);
            }
        }
    }

    protected abstract playFiringAnimation(isDry: boolean, isAlt: boolean): void;
    protected abstract playRocketAnimation(isDry: boolean): void;

    onDeath(): void {
        this.bodyContainer.visible = false;
    }

    updateZIndex(doOverlay: boolean): void {
        this.bodyContainer.zIndex = getEffectiveZIndex(
            doOverlay
                ? ZIndexes.ObstaclesLayer1
                : ZIndexes.ObstaclesLayer3,
            this.owner.layer,
            Game.layer
        );
    }

    abstract updateDebugGraphics(): void;

    destroy(): void {
        if (!this.ownsCommonResources) return;

        this.wranglerShieldFadeOut?.kill();
        this.wranglerShieldFadeOut = undefined;
        this.bodyContainer.destroy();
        this.body.destroy();
        this.wranglerShield.destroy();
        this.wranglerLaser.destroy();
        this.wranglerSpot.destroy();
    }
}

export class TFSentrySingleAdapter extends TFSentryCommonAdapter {
    barrel!: SuroiSprite;
    muzzleFlash!: SuroiSprite;

    override bodyRestPosition = Vec.create(44.61, 0);

    readonly anims: {
        muzzleFlash?: Tween<SuroiSprite>
        muzzleRecoil?: Tween<SuroiSprite>
    } = {};

    protected ownsSingleResources = true;

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.owner.image.setPos(-13.98, 0);
        this.body.setPivot(this.bodyRestPosition);

        if (takeOwnership && ancestor instanceof TFSentrySingleAdapter) {
            ancestor.ownsSingleResources = false;

            this.barrel = ancestor.barrel;
            this.muzzleFlash = ancestor.muzzleFlash;
        } else {
            this.barrel = new SuroiSprite();
            this.muzzleFlash = new SuroiSprite();
        }

        this.barrel
            .setFrame(this.withTeamName(`tf_sentry_${this.owner.level}_barrel`))
            .setPivot(Vec.create(-78.01, 12.32))
            .setZIndex(1);

        this.muzzleFlash
            .setFrame("tf_sentry_flash_0")
            .setVisible(false)
            .setAnchor(Vec.create(0, 0.5))
            .setZIndex(3);

        this.bodyContainer.addChild(this.barrel, this.muzzleFlash);
    }

    override disable(): void {
        super.disable();
        this.barrel.setVisible(false);
        this.body.setPivot(Vec.create(39.14, 0));
    }

    override enable(): void {
        super.enable();
        this.barrel.setVisible(true);
    }

    protected playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        if (isAlt) {
            console.warn("Alt fire animation dispatched to Single adapter");
        }

        const recoilAmount = 5;
        const sentry = this.owner;
        const duration = (this.def.fireDelay * (this.owner.specificData.activeWranglerShield ? TFSentryConstants.wranglerFireSpeedMult : 1)) / 2;
        const start = Date.now();

        if (isDry) {
            sentry.playSound(
                "gun_click",
                {
                    falloff: 0.9,
                    maxRange: 300
                }
            );
        } else {
            const muzzleFlash = this.muzzleFlash;
            muzzleFlash.setFrame("tf_sentry_flash_0");

            const initial = this.def.spawnLocation.x * PIXI_SCALE;
            muzzleFlash.x = initial;
            muzzleFlash.y = (isAlt ? -1 : 1) * this.def.spawnLocation.y * PIXI_SCALE;
            muzzleFlash.setVisible(true).setAlpha(1);
            muzzleFlash.scale = Vec.create(
                randomFloat(0.75, 1.25),
                randomFloat(0.5, 1.5) * (randomBoolean() ? 1 : -1)
            );

            this.anims.muzzleFlash?.kill();
            this.anims.muzzleFlash = Game.addTween({
                target: muzzleFlash,
                to: { x: initial - recoilAmount, alpha: 0 },
                duration: duration * 2,
                onUpdate: () => {
                    if (Date.now() - start >= duration) {
                        muzzleFlash.setFrame("tf_sentry_flash_1");
                    }
                },
                onComplete: () => {
                    muzzleFlash.setVisible(false);
                    muzzleFlash.x = initial;
                }
            });
        }

        this.anims.muzzleRecoil?.kill();
        const barrel = this.barrel;
        const initial = barrel.x = 0;
        this.anims.muzzleRecoil = Game.addTween({
            target: barrel,
            to: { x: initial - recoilAmount },
            duration,
            yoyo: true,
            onComplete: () => {
                barrel.x = initial;
                this.anims.muzzleRecoil = undefined;
            }
        });
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(-16.07, 1.23);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket animation called on Single adapter");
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

    override destroy(): void {
        super.destroy();

        if (this.ownsSingleResources) {
            this.barrel.destroy();
            this.muzzleFlash.destroy();
        }

        this.anims.muzzleRecoil?.kill();
        this.anims.muzzleRecoil = undefined;
        this.anims.muzzleFlash?.kill();
        this.anims.muzzleFlash = undefined;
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

export class TFSentrySingleToGatlingAdapter extends TFSentryCommonAdapter {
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
    readonly startTime: number;

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.startTime = owner.upgradeStart ?? Date.now();
        if (owner.upgradeStart === undefined) {
            console.warn("Created a 'single -> gatling' adapter for a Sentry whose 'upgradeStart' field is undefined");
        }

        this.owner.image.setPos(-13.98, 0);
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
        Game.pixi.ticker.add(this._animTicker);
    }

    override disable(): void {
        this.disabled = true;
    }

    override enable(): void {
        this.disabled = false;
    }

    protected override playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        console.error("Firing animation called on 'single -> gatling' adapter");
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket firing animation called on 'single -> gatling' adapter");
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

    // TFSentryCommonAdapter#update() is called whenever TFSentry#updateFromData() is called
    // normally, this is every tick, since sentries always send some animation data
    // however, when upgrading, they exceptionally don't
    // thus, we use this method and hook it to the pixi ticker
    protected readonly _animTicker = (): void => {
        const interp = (Date.now() - this.startTime) / TFConstants.upgradeAnimTime;
        if (interp > 1) {
            Game.pixi.ticker.remove(this._animTicker);
            return;
        }

        if (interp < 0.1) {
            this.barrel.position.x = Numeric.remap(interp, 0, 0.1, 0, -35.28);
        } else if (this._retractBarrel) {
            this._retractBarrel = false;
            this.barrel.destroy();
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
                    this.owner
                        .image
                        .setFrame(this.withTeamName("tf_sentry_ua_base_1"));
                }
            } else if (interp >= 0.3) {
                if (this._changeBaseFinal) {
                    this._changeBaseFinal = false;
                    this.owner
                        .image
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
                    this.cap.destroy();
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

    override destroy(): void {
        super.destroy();
        Game.pixi.ticker.remove(this._animTicker);

        if (!this.ownsTransitoryResources) return;

        this.barrelLhs.destroy();
        this.barrelRhs.destroy();
        this.housingLhs.destroy();
        this.housingRhs.destroy();
        this.backBody.destroy();
        this.cap.destroy();
        this.barrel.destroy();
        this.wiring.destroy();
    }
}

export class TFSentryMiniAdapter extends TFSentrySingleAdapter {
    alarm: SuroiSprite;
    creationTime = Date.now();

    protected ownsMiniResources = true;

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        if (takeOwnership && ancestor instanceof TFSentryMiniAdapter) {
            ancestor.ownsMiniResources = false;

            this.alarm = ancestor.alarm;
        } else {
            this.alarm = new SuroiSprite();
        }

        this.alarm
            .setFrame(this.withTeamName("tf_mini_sentry_siren"))
            .setPos(-68.84, 0)
            .setZIndex(2);

        this.bodyContainer.addChild(this.alarm);

        this.owner.image.setPos(-13.98 * 0.75, 0);
        {
            const { x, y } = this.owner.fire.position;
            this.owner.fire.setPos(0.75 * x, 0.75 * y);
        }

        this.bodyRestPosition = Vec.create(44.61 * 0.75, 0);

        this.body
            .setFrame(this.withTeamName("tf_mini_sentry_body"))
            .setPivot(this.bodyRestPosition);

        this.wranglerShield.scale = 0.75;

        this.barrel
            .setFrame(this.withTeamName("tf_mini_sentry_barrel"))
            .setPivot(Vec.create(-78.01 * 0.75, 12.32 * 0.75));

        this.muzzleFlash
            .setFrame("tf_sentry_flash_0").setScale(0.75);
    }

    override update(): void {
        super.update();

        this.alarm.setRotation(0.005 * (Date.now() - this.creationTime));
    }

    override disable(): void {
        super.disable();
        this.body
            .setFrame(
                this.withTeamName("tf_mini_sentry_body_disabled")
            )
            .setPivot(Vec.create(31.77, 0));
        this.alarm.visible = false;
    }

    override enable(): void {
        super.enable();
        this.body
            .setFrame(
                this.withTeamName("tf_mini_sentry_body")
            );
        this.alarm.visible = true;
    }

    override destroy(): void {
        super.destroy();

        if (!this.ownsMiniResources) return;
        this.alarm.destroy();
    }
}

export class TFSentryGatlingAdapter extends TFSentryCommonAdapter {
    barrelLhs: SuroiSprite;
    barrelRhs: SuroiSprite;
    beltLhs: SuroiSprite;
    beltRhs: SuroiSprite;
    muzzleFlashLhs: SuroiSprite;
    muzzleFlashRhs: SuroiSprite;

    protected ownsGatlingResources = true;

    override bodyRestPosition = Vec.create(66.45, 0);

    readonly anims: {
        muzzleFlashLhs?: Tween<SuroiSprite>
        muzzleFlashRhs?: Tween<SuroiSprite>
        cycleLhs?: Timeout
        cycleRhs?: Timeout
    } = {};

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.owner.image.setPos(-13.85, 0);
        this.body.setPivot(this.bodyRestPosition);

        if (takeOwnership && ancestor instanceof TFSentryGatlingAdapter) {
            ancestor.ownsGatlingResources = false;

            this.barrelLhs = ancestor.barrelLhs;
            this.barrelRhs = ancestor.barrelRhs;
            this.beltLhs = ancestor.beltLhs;
            this.beltRhs = ancestor.beltRhs;
            this.muzzleFlashLhs = ancestor.muzzleFlashLhs;
            this.muzzleFlashRhs = ancestor.muzzleFlashRhs;
        } else {
            this.barrelLhs = new SuroiSprite();
            this.barrelRhs = new SuroiSprite();
            this.beltLhs = new SuroiSprite();
            this.beltRhs = new SuroiSprite();
            this.muzzleFlashLhs = new SuroiSprite();
            this.muzzleFlashRhs = new SuroiSprite();
        }

        const barrel = (sprt: SuroiSprite, sign: 1 | -1): void => {
            sprt.setFrame(this.withTeamName("tf_sentry_gatling_0"))
                .setPivot(Vec.create(-98.99, sign * 70.76))
                .setZIndex(1);
        };

        const belt = (sprt: SuroiSprite, sign: 1 | -1): void => {
            sprt.setFrame(this.withTeamName("tf_sentry_belt_0"))
                .setScale(1, sign)
                .setPivot(Vec.create(5.96, 110.4))
                .setZIndex(3);
        };

        const flash = (sprt: SuroiSprite): void => {
            sprt.setFrame("tf_sentry_flash_0")
                .setVisible(false)
                .setAnchor(Vec.create(0, 0.5))
                .setZIndex(3);
        };

        barrel(this.barrelLhs, 1);
        barrel(this.barrelRhs, -1);
        belt(this.beltLhs, 1);
        belt(this.beltRhs, -1);
        flash(this.muzzleFlashLhs);
        flash(this.muzzleFlashRhs);

        this.bodyContainer.addChild(
            this.barrelLhs, this.beltLhs, this.muzzleFlashLhs,
            this.barrelRhs, this.beltRhs, this.muzzleFlashRhs
        );
    }

    override disable(): void {
        super.disable();
        this.barrelLhs.setVisible(false);
        this.barrelRhs.setVisible(false);
        this.beltLhs.setVisible(false);
        this.beltRhs.setVisible(false);
        this.body.setPivot(Vec.create(14.16, 0));
    }

    override enable(): void {
        super.enable();
        this.barrelLhs.setVisible(true);
        this.barrelRhs.setVisible(true);
        this.beltLhs.setVisible(true);
        this.beltRhs.setVisible(true);
    }

    protected playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        const sentry = this.owner;
        const duration = this.def.fireDelay * (this.owner.specificData.activeWranglerShield ? TFSentryConstants.wranglerFireSpeedMult : 1);
        const start = Date.now();

        if (isDry) {
            sentry.playSound(
                "gun_click",
                {
                    falloff: 0.9,
                    maxRange: 300
                }
            );
        } else {
            const muzzleFlash = isAlt ? this.muzzleFlashRhs : this.muzzleFlashLhs;
            muzzleFlash.setFrame("tf_sentry_flash_0");

            const initial = this.def.spawnLocation.x * PIXI_SCALE;
            muzzleFlash.x = initial;
            muzzleFlash.y = (isAlt ? -1 : 1) * this.def.spawnLocation.y * PIXI_SCALE;
            muzzleFlash.setVisible(true).setAlpha(1);
            muzzleFlash.scale = Vec.create(
                randomFloat(0.75, 1.25),
                randomFloat(0.5, 1.5) * randomSign()
            );

            (isAlt ? this.anims.muzzleFlashRhs : this.anims.muzzleFlashLhs)?.kill();
            this.anims[isAlt ? "muzzleFlashRhs" : "muzzleFlashLhs"] = Game.addTween({
                target: muzzleFlash,
                to: { alpha: 0 },
                duration: duration * 2,
                onUpdate: () => {
                    if (Date.now() - start >= duration) {
                        muzzleFlash.setFrame("tf_sentry_flash_1");
                    }
                },
                onComplete: () => {
                    muzzleFlash.setVisible(false);
                }
            });
        }

        const barrel = isAlt ? this.barrelRhs : this.barrelLhs;
        const belt = isAlt ? this.beltRhs : this.beltLhs;
        barrel.setFrame(this.withTeamName("tf_sentry_gatling_0"));
        belt.setFrame(this.withTeamName("tf_sentry_belt_0"));

        (isAlt ? this.anims.cycleRhs : this.anims.cycleLhs)?.kill();
        this.anims[isAlt ? "cycleRhs" : "cycleLhs"] = Game.addTimeout(() => {
            barrel.setFrame(this.withTeamName("tf_sentry_gatling_1"));
            belt.setFrame(this.withTeamName("tf_sentry_belt_1"));
        }, duration);
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(9.99, -19.8);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket animation called on Gatling adapter");
    }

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

        if (this.ownsGatlingResources) {
            this.barrelLhs.destroy();
            this.barrelRhs.destroy();
            this.beltLhs.destroy();
            this.beltRhs.destroy();
            this.muzzleFlashLhs.destroy();
            this.muzzleFlashRhs.destroy();
        }

        this.anims.muzzleFlashLhs?.kill();
        this.anims.muzzleFlashRhs?.kill();
        this.anims.muzzleFlashLhs = undefined;
        this.anims.muzzleFlashRhs = undefined;
        this.anims.cycleLhs?.kill();
        this.anims.cycleRhs?.kill();
        this.anims.cycleLhs = undefined;
        this.anims.cycleRhs = undefined;
    }
}

const grBaseFrames = 4;
const grBasePos = [-3.02, -7.71, -11.03, -20.4, -29.51];
const grChassisFrames = 5;
const grChassisPos = [81.84, 80.62, 78.63, 66.47, 64.51];
const grWirePos = [70.07, 76.42, 84.74, 93.09, 95.98];

export class TFSentryGatlingToRocketAdapter extends TFSentryCommonAdapter {
    protected ownsTransitoryResources = true;

    override bodyRestPosition = Vec.create(3.43, 0);

    chassis: SuroiSprite;
    lowerBody: SuroiSprite;
    wires: SuroiSprite;
    rocketLauncher: SuroiSprite;

    readonly startTime: number;

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.startTime = owner.upgradeStart ?? Date.now();
        if (owner.upgradeStart === undefined) {
            console.warn("Created a 'gatling -> rocket' adapter for a Sentry whose 'upgradeStart' field is undefined");
        }

        this.owner.image.setPos(-13.85, 0);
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

        Game.pixi.ticker.add(this._animTicker);
    }

    override disable(): void {
        this.disabled = true;
    }

    override enable(): void {
        this.disabled = false;
    }

    protected override playFiringAnimation(isDry: boolean, isAlt: boolean): void {
        console.error("Firing animation called on 'gatling -> rocket' adapter");
    }

    protected override playRocketAnimation(isDry: boolean): void {
        console.error("Rocket firing animation called on 'gatling -> rocket' adapter");
    }

    protected _changeBaseFinal = true;
    protected _tiltBodyDown = true;
    protected _resetBody = true;
    protected _finishChassisTilt = true;

    protected readonly _animTicker = (): void => {
        const interp = (Date.now() - this.startTime) / TFConstants.upgradeAnimTime;
        if (interp > 1) {
            Game.pixi.ticker.remove(this._animTicker);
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

                this.owner
                    .image
                    .setFrame(this.withTeamName(frame))
                    .position.x = grBasePos[frameIdx];
            }
        } else if (this._changeBaseFinal) {
            this._changeBaseFinal = false;
            this.owner
                .image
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
        Game.pixi.ticker.remove(this._animTicker);

        if (!this.ownsTransitoryResources) return;

        this.chassis.destroy();
        this.lowerBody.destroy();
        this.wires.destroy();
        this.rocketLauncher.destroy();
    }
}

const enum TFSentryRocketLauncherFrames {
    Idle = "tf_sentry_2_rocket_launcher",
    Empty = "tf_sentry_2_rocket_launcher_empty",
    Reload = "tf_sentry_2_rocket_launcher_reload"
}

const reloadFrames = 8;
const pivots: readonly number[] & { readonly length: typeof reloadFrames } = [
    83.2,
    90.5,
    95.2,
    101.13,
    101.13,
    95.2,
    90.5,
    83.2
];

export class TFSentryRocketAdapter extends TFSentryGatlingAdapter {
    rocketLauncher: SuroiSprite;
    rocketReloadAnim?: Tween<object>;

    protected ownsRocketResources = true;

    constructor(
        owner: TFSentry,
        ancestor?: TFSentryCommonAdapter,
        takeOwnership?: boolean
    ) {
        super(owner, ancestor, takeOwnership);

        this.owner.image.setPos(-29.51, 0);
        this.bodyRestPosition = Vec.create(55.57, 0);
        this.body.setPivot(this.bodyRestPosition);

        if (takeOwnership && ancestor instanceof TFSentryRocketAdapter) {
            ancestor.ownsRocketResources = false;

            this.rocketLauncher = ancestor.rocketLauncher;
        } else {
            this.rocketLauncher = new SuroiSprite();
        }

        this.rocketLauncher
            .setFrame(
                this.withTeamName(TFSentryRocketLauncherFrames.Idle)
            )
            .setPivot(Vec.create(73.96, 0))
            .setZIndex(4);

        this.bodyContainer.addChild(this.rocketLauncher);
    }

    override disable(): void {
        super.disable();
        this.rocketLauncher.setVisible(false);
        this.body.setPivot(Vec.create(-0.03, 0));
    }

    override enable(): void {
        super.enable();
        this.rocketLauncher.setVisible(true);
    }

    override onDeath(): void {
        super.onDeath();

        this.owner.image.setPos(-53.74, 4.77);
    }

    protected override playRocketAnimation(isDry: boolean): void {
        const sentry = this.owner;
        const rockets = this.def.rockets;

        if (rockets === undefined) {
            console.error("Tried to play rocket anim. for sentry without rockets");
            return;
        }

        this.rocketLauncher.setFrame(
            this.withTeamName(TFSentryRocketLauncherFrames.Empty)
        ).setPivot(Vec.create(78.35, 0));

        if (!isDry) {
            const doBackblast = (sign: 1 | -1): void => {
                ParticleManager.spawnParticles(
                    5,
                    () => ({
                        frames: "small_gas",
                        lifetime: randomFloat(500, 1000),
                        position: Vec.add(
                            sentry.position,
                            Vec.rotate(
                                Vec.create(-7, sign * rockets.location.y),
                                sentry.specificData.angle + sentry.container.rotation
                            )
                        ),
                        speed: Vec.rotate(
                            Vec.create(-randomFloat(1, 16), randomFloat(-2, 2)),
                            sentry.specificData.angle + sentry.container.rotation
                        ),
                        zIndex: ZIndexes.ObstaclesLayer4,
                        scale: {
                            start: 0.2,
                            end: 0
                        },
                        alpha: {
                            start: 0.3,
                            end: 0
                        },
                        tint: 0x606060
                    })
                );
            };

            doBackblast(1);
            doBackblast(-1);
        }

        const start = Date.now();
        const duration = (rockets?.fireDelay ?? 3e3) * (this.owner.specificData.activeWranglerShield ? TFSentryConstants.wranglerRocketFireSpeedMult : 1) * 0.8;
        const refX = this.rocketLauncher.x;
        let frame = -1;

        this.rocketReloadAnim?.kill();
        this.rocketReloadAnim = Game.addTween({
            target: {},
            to: {},
            duration,
            onUpdate: () => {
                const i = (Date.now() - start) / duration;
                const interp = Math.floor(((i - 0.1) / 0.9) * (reloadFrames + 1)) - 1;

                if (i < 0.1) {
                    this.rocketLauncher.x = refX - 20 * (1 - ((i / 0.05) - 1) ** 2);
                    return;
                } else {
                    this.rocketLauncher.x = refX;
                    if (isDry) {
                        this.rocketReloadAnim?.kill();
                        return;
                    }
                }

                if (interp === frame) return;
                frame = interp;

                if (interp === reloadFrames) {
                    this.rocketLauncher.setFrame(
                        this.withTeamName(`${TFSentryRocketLauncherFrames.Reload}_${frame}`)
                    );
                    return;
                }

                this.rocketLauncher
                    .setFrame(
                        this.withTeamName(`${TFSentryRocketLauncherFrames.Reload}_${frame}`)
                    )
                    .setPivot(Vec.create(pivots[frame], 0));
            },
            onComplete: () => {
                this.rocketReloadAnim = undefined;
                this.rocketLauncher.setFrame(
                    this.withTeamName(TFSentryRocketLauncherFrames.Idle)
                ).setPivot(Vec.create(73.96, 0));
            }
        });
    }

    override destroy(): void {
        super.destroy();

        if (this.ownsRocketResources) {
            this.rocketLauncher.destroy();
        }

        this.rocketReloadAnim?.kill();
        this.rocketReloadAnim = undefined;
    }
}
