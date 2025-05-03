import { ZIndexes } from "@common/constants";
import type { TFBuildingLevelData } from "@common/definitions/tf/tfBuildings";
import { type TFBuildingType, TFSentryAnimation, TFSentryConstants, TFSentryState } from "@common/definitions/tf/tfConstants";
import { getEffectiveZIndex } from "@common/utils/layer";
import { Angle, EaseFunctions, Geometry, Numeric } from "@common/utils/math";
import type { Timeout } from "@common/utils/misc";
import { randomBoolean, randomFloat, randomSign } from "@common/utils/random";
import { type Vector, Vec } from "@common/utils/vector";
import { Container } from "pixi.js";
import { Game } from "../../game";
import { CameraManager } from "../../managers/cameraManager";
import { ParticleManager } from "../../managers/particleManager";
import { PIXI_SCALE } from "../../utils/constants";
import { DebugRenderer } from "../../utils/debugRenderer";
import { SuroiSprite } from "../../utils/pixi";
import type { Tween } from "../../utils/tween";
import { TFSentry } from "../tfBuilding";
import { withTeamName } from "@common/utils/tfTeam";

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

    protected _oldRotation?: number;
    protected _lastRotationChange?: number;
    protected _rotationManuallySet = false;
    protected _rotation = 0;
    get rotation(): number { return this._rotation; }
    set rotation(rotation: number) {
        if (this._rotationManuallySet) {
            this._oldRotation = this._rotation;
        }
        this._rotationManuallySet = true;

        this._lastRotationChange = Date.now();
        this._rotation = rotation;
    }

    updateContainerRotation(): void {
        if (
            this._oldRotation === undefined
            || this._lastRotationChange === undefined
        ) return;

        this.bodyContainer.rotation = Numeric.lerp(
            this._oldRotation,
            this._oldRotation + Angle.minimize(this._oldRotation, this._rotation),
            Numeric.min(
                (Date.now() - this._lastRotationChange) / Game.serverDt,
                1
            )
        );
    }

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
            .setScale(3)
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
            .setZIndex(2)
            .setRotation(0)
            .setScale(1)
            .visible = true;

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

    protected playFiringSound(dry: boolean): void {
        if (dry) {
            this.owner.playSound(
                "gun_click",
                {
                    falloff: 0.9,
                    maxRange: 300
                }
            );
        } else {
            this.owner.playSound(
                "sentry_fire",
                {
                    falloff: 0.9,
                    maxRange: Numeric.remap(this.owner.level, 0, 2, 300, 400)
                }
            );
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
    barrel: SuroiSprite;
    muzzleFlash: SuroiSprite;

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

        this.owner.image
            .setPos(-13.98, 0)
            .visible = true;

        this.body
            .setPivot(this.bodyRestPosition);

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
        const duration = (this.def.fireDelay * (this.owner.specificData.activeWranglerShield ? TFSentryConstants.wranglerFireSpeedMult : 1)) / 2;
        const start = Date.now();

        this.playFiringSound(isDry);

        if (!isDry) {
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

        this.owner.image
            .setPos(-13.98 * 0.75, 0)
            .visible = true;

        {
            const { x, y } = this.owner.fire.position;
            this.owner.fire.setPos(0.75 * x, 0.75 * y);
        }

        this.bodyRestPosition = Vec.create(44.61 * 0.75, 0);

        this.body
            .setFrame(this.withTeamName("tf_mini_sentry_body"))
            .setPivot(this.bodyRestPosition);

        this.wranglerShield.scale = 2.25;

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

    protected override playFiringSound(dry: boolean): void {
        this.owner.playSound(
            dry ? "gun_click" : "sentry_fire_mini",
            {
                falloff: 0.9,
                maxRange: 300
            }
        );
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

        this.owner.image
            .setPos(-13.85, 0)
            .visible = true;

        this.body
            .setPivot(this.bodyRestPosition)
            .visible = true;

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
        const duration = this.def.fireDelay * (this.owner.specificData.activeWranglerShield ? TFSentryConstants.wranglerFireSpeedMult : 1);
        const start = Date.now();

        this.playFiringSound(isDry);
        if (!isDry) {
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

export const enum TFSentryRocketLauncherFrames {
    Idle = "tf_sentry_2_rocket_launcher",
    Empty = "tf_sentry_2_rocket_launcher_empty",
    Reload = "tf_sentry_2_rocket_launcher_reload"
}

export const reloadFrames = 8;
export const pivots: readonly number[] & { readonly length: typeof reloadFrames } = [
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

        this.owner.image
            .setPos(-29.51, 0)
            .visible = true;

        this.bodyRestPosition = Vec.create(55.57, 0);
        this.body
            .setPivot(this.bodyRestPosition)
            .visible = true;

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

            sentry.playSound(
                "sentry_rocket_fire",
                {
                    falloff: 0.95,
                    maxRange: 500
                }
            );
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
                const interp = ~~Numeric.remap(i, 0.1, 1, 0, reloadFrames);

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
                        this.withTeamName(TFSentryRocketLauncherFrames.Idle)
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
