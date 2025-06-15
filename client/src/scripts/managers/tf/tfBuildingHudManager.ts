import { TFBuildingType } from "@common/definitions/tf/tfConstants";
import type { PlayerData, TFBuildingHudData } from "@common/packets/updatePacket";
import { Numeric } from "@common/utils/math";
import { TFTeam } from "@common/utils/tfTeam";
import $ from "jquery";
import { Game } from "../../game";

/**
 * Class responsible for representing and animating the common aspects of a building's hud
 *
 * This class creates an HTML tree resembling:
 * ```html
 * <div class="inventory-slot tf-building-hud-container">
 *     <!-- HP Bar -->
 *     <div class="tf-hud-health-container"></div>
 *
 *     <!-- Building icon -->
 *     <img class="tf-hud-image" />
 *
 *     <!-- Level indicator -->
 *     <img class="tf-hud-lvl" />
 *
 *     <!-- Status bars & counters -->
 *     <div class="tf-vitals-container">
 *         <!-- Upgrade progress -->
 *         <div class="tf-hud-bar-container tf-hud-upgrade-bar-container">
 *             <img src="./img/misc/tf/tf_metal_icon.svg" />
 *             <div class="tf-hud-bar-background">
 *                 <div class="tf-hud-bar"></div>
 *             </div>
 *         </div>
 *     </div>
 * </div>
 * ```
 *
 * The container is user-provided and has elements added to it
 */
class TFBuildingHUD {
    readonly levelIcon: TFLevelIcon;
    readonly healthBar: TFHealthBar;
    readonly upgradeProgress: TFProgressBar;
    readonly buildingIcon: JQuery<HTMLImageElement>;
    readonly notBuiltMessage: JQuery<HTMLSpanElement>;
    readonly constructionBar: TFConstructionBar;
    readonly repairNotice: JQuery<HTMLDivElement>;

    readonly vitals: JQuery<HTMLDivElement>;

    level = 0;

    iconPathBase: string;

    protected _dead = true;
    get dead(): boolean { return this._dead; }
    set dead(value: boolean) {
        const _dead = this._dead;
        if (_dead === value) return;

        this._dead = value;
        this.updateBuildingIcon();

        if (this._dead) {
            this.onDeath();
        } else {
            this.onAlive();
        }
    }

    /**
     * @param container The hud elements's container, should have class `tf-building-hud-container` as per
     * this class' expected structure
     */
    constructor(
        readonly container: JQuery<HTMLDivElement>,
        opts: {
            readonly levelIcon?: TFLevelIcon
            readonly healthBar?: TFHealthBar
            readonly upgradeProgress?: TFProgressBar
            readonly buildingIcon?: JQuery<HTMLImageElement>
            readonly notBuiltMessage?: JQuery<HTMLSpanElement>
            readonly constructionBar?: TFConstructionBar
            readonly iconPathBase: string
        }
    ) {
        const vitals = $<HTMLDivElement>('<div class="tf-vitals-container"></div>');
        const {
            levelIcon = new TFLevelIcon($<HTMLImageElement>('<img class="tf-hud-lvl" />')),
            healthBar = new TFHealthBar($<HTMLDivElement>('<div class="tf-hud-health-container"></div>'), 6),
            upgradeProgress = new TFProgressBar($<HTMLDivElement>('<div class="tf-hud-bar-container tf-hud-upgrade-bar-container"></div>'), false),
            buildingIcon = $<HTMLImageElement>('<img class="tf-hud-image" />'),
            notBuiltMessage = $<HTMLSpanElement>("<span>Not built</span>"),
            constructionBar = new TFConstructionBar($<HTMLDivElement>('<div class="tf-hud-bar-container tf-hud-construction-bar"></div>'), false),
            iconPathBase
        } = opts;

        this.vitals = vitals;
        this.levelIcon = levelIcon;
        this.healthBar = healthBar;
        this.upgradeProgress = upgradeProgress;
        this.buildingIcon = buildingIcon;
        this.notBuiltMessage = notBuiltMessage;
        this.constructionBar = constructionBar;
        notBuiltMessage.hide();
        constructionBar.container.hide();

        this.repairNotice = $<HTMLDivElement>('<div class="tf-repair-notice"></div>');
        this.repairNotice.hide();

        this.upgradeProgress.icon.attr("src", "./img/misc/tf/tf_metal_icon.svg");

        vitals.append(upgradeProgress.container);
        container.empty().append(
            healthBar.container,
            buildingIcon,
            notBuiltMessage,
            levelIcon.container,
            constructionBar.container,
            vitals,
            this.repairNotice
        );

        this.iconPathBase = iconPathBase;
        this.updateBuildingIcon();
        this.onDeath();
    }

    getIconSrc(): string {
        const teamSuffix = this.dead ? "" : `_${(Game.activePlayer?.tfTeam ?? TFTeam.FFA).imgSuffix}`;
        return `./img/misc/tf/buildings/${this.iconPathBase}${teamSuffix}.svg`;
    }

    updateBuildingIcon(): void {
        this.buildingIcon.attr(
            "src",
            this.getIconSrc()
        );
    }

    setRepairNoticeVis(value: boolean): void {
        this.repairNotice.toggle(value);
        this.container.css({
            borderTopRightRadius: value ? 0 : "",
            borderBottomRightRadius: value ? 0 : ""
        });
    }

    onDeath(): void {
        this.levelIcon.container.hide();
        this.healthBar.container.css({ visibility: "hidden" });
        this.notBuiltMessage.show();
        this.constructionBar.container.hide();
        this.upgradeProgress.container.hide();
        this.repairNotice.hide();
        this.vitals.hide();
        this.setRepairNoticeVis(false);
    }

    onAlive(): void {
        this.levelIcon.container.show();
        this.healthBar.container.css({ visibility: "" });
        this.notBuiltMessage.hide();
        this.upgradeProgress.container.show();
        this.repairNotice.hide();
        this.vitals.show();
        this.setRepairNoticeVis(false);
    }

    constructing = false;
    setConstructingState(value: boolean): void {
        if (value === this.constructing) return;
        this.constructing = value;

        this.levelIcon.container.show();
        this.healthBar.container.css({ visibility: "" });
        this.notBuiltMessage.hide();
        this.constructionBar.container.toggle(value);
        this.upgradeProgress.container.toggle(!value);
        this.repairNotice.hide();
        this.vitals.toggle(!value);
        this.setRepairNoticeVis(false);
    }

    reset(): void {
        this.dead = true;
        this.setRepairNoticeVis(false);
    }
}

export type { TFBuildingHUD };

/**
 * Interface representing a HUD element responsible for communicating a single numerical value
 */
interface TFBuildingHUDElement {
    /**
     * The currently-displayed value
     */
    value: number
    /**
     * Update the element to display a new value. It's up to the implementing class to define the
     * acceptable domain of values
     * @param amount The value that the HUD should reflect
     */
    displayValue(amount: number): void
    /**
     * Reset this HUD element
     */
    reset(): void
}

/**
 * Class responsible for showing a building's level
 *
 * This class just holds an HTML image element
 */
class TFLevelIcon implements TFBuildingHUDElement {
    value = 0;

    /**
     * @param container The level icon's image, should have class `tf-hud-lvl` as per
     * this class' expected structure
     */
    constructor(
        readonly container: JQuery<HTMLImageElement>
    ) {}

    /**
     * @param amount The level number
     */
    displayValue(amount: number): void {
        this.value = amount;
        this.container.attr("src", `./img/misc/tf/tf_hud_lvl_${amount}.svg`);
    }

    reset(): void {
        this.displayValue(0);
    }
}

/**
 * Class responsible for representing and animating some sort of progress bar in a building's hud element
 *
 * This class creates an HTML tree like so:
 * ```html
 * <div class="tf-hud-bar-container">
 *      <img />
 *      <div class="tf-hud-bar-background">
 *          <div class="tf-hud-bar"></div>
 *      </div>
 *  </div>
 * ```
 *
 * The container is for the user to provide, and is added to
 */
class TFProgressBar<Tag extends HTMLElement = HTMLImageElement> implements TFBuildingHUDElement {
    value = 0;

    readonly icon: JQuery<Tag>;
    readonly barBackground: JQuery<HTMLDivElement>;
    readonly bar: JQuery<HTMLDivElement>;

    criticalThreshold = 0.3;

    /**
     * @param container The health bar's container, should have class `tf-hud-bar-container` as per
     * this class' expected structure
     */
    constructor(
        readonly container: JQuery<HTMLDivElement>,
        public doCritical = true,
        opts: {
            readonly icon?: JQuery<Tag>
            readonly barBackground?: JQuery<HTMLDivElement>
            readonly bar?: JQuery<HTMLDivElement>
        } = {}
    ) {
        const {
            icon = $<Tag>("<img />"),
            barBackground = $<HTMLDivElement>('<div class="tf-hud-bar-background"></div>'),
            bar = $<HTMLDivElement>('<div class="tf-hud-bar"></div>')
        } = opts;

        this.icon = icon;
        this.barBackground = barBackground;
        this.bar = bar;

        this.barBackground.append(this.bar);
        container.append(this.icon, this.barBackground);
    }

    /**
     * @param amount Decimal amount going from 0 to 1
     */
    displayValue(amount: number): void {
        this.value = amount;

        this.bar
            .width(`${100 * Numeric.clamp(amount, 0, 1)}%`)
            .toggleClass("critical", this.doCritical && amount < this.criticalThreshold);
    }

    reset(): void {
        this.displayValue(0);
    }
}

/**
 * Class responsible for representing and animating the construction bar for a building's hud element
 *
 * This class creates an HTML tree like so:
 * ```html
 * <div class="tf-hud-bar-container tf-hud-construction-bar">
 *      <span></span>
 *      <div class="tf-hud-bar-background">
 *          <div class="tf-hud-bar"></div>
 *      </div>
 *  </div>
 * ```
 *
 * The container is for the user to provide, and is added to
 */
class TFConstructionBar extends TFProgressBar<HTMLSpanElement> {
    constructor(
        container: JQuery<HTMLDivElement>,
        doCritical = false
    ) {
        super(container, doCritical, { icon: $<HTMLSpanElement>("<span>Constructing…</span>") });
    }
}

/**
 * Class responsible for representing and animating the health bar on the left-hand side of a building's hud element
 */
class TFHealthBar implements TFBuildingHUDElement {
    value = 0;

    readonly segments: ReadonlyArray<JQuery<HTMLDivElement>>;

    constructor(
        readonly container: JQuery<HTMLDivElement>,
        readonly segmentCount: number
    ) {
        this.segments = Array.from({ length: segmentCount }, () => $<HTMLDivElement>('<div class="tf-hud-hp-pill inactive"></div>'));
        this.container.empty().append(...this.segments);
    }

    /**
     * @param amount Decimal amount going from 0 to 1
     */
    displayValue(amount: number): void {
        this.value = amount;

        const segmentCount = this.segmentCount;
        const score = Math.floor(Numeric.clamp(amount, 0, 1) * segmentCount);
        const activeClass = amount < 0.3 ? "critical" : "active";

        for (let i = 0; i < segmentCount; ++i) {
            const segment = this.segments[i];
            segment.removeClass(["critical", "active", "inactive"]);

            if (i >= score) {
                segment.addClass("inactive");
            } else {
                segment.addClass(activeClass);
            }
        }
    }

    reset(): void {
        this.displayValue(0);
    }
}

/**
 * Class responsible for representing and animating some sort of progress bar in a building's hud element
 *
 * This class creates the following HTML tree:
 * ```html
 * <div class="tf-hud-counter-container">
 *     <img />
 *     <span class="tf-hud-counter"></span>
 * </div>
 * ```
 *
 * The container is the user's responsibility to provide, and will be added to
 */
class TFCounter implements TFBuildingHUDElement {
    value = 0;

    readonly icon: JQuery<HTMLImageElement>;
    readonly counter: JQuery<HTMLSpanElement>;

    /**
     * @param container The health bar's container, should have class `tf-hud-counter-container` as per
     * this class' expected structure
     */
    constructor(
        readonly container: JQuery<HTMLDivElement>,
        startValue?: number
    ) {
        this.icon = $<HTMLImageElement>("<img />");
        this.counter = $<HTMLSpanElement>(`<span class="tf-hud-counter">${startValue ?? 0}</span>`);

        container.append(this.icon, this.counter);
    }

    displayValue(amount: number): void {
        this.value = amount;
        this.counter.text(amount);
    }

    reset(): void {
        this.counter.text(0);
    }
}

class TFDynamicLevelIcon extends TFLevelIcon {
    parent!: TFBuildingHUD;

    constructor(container: JQuery<HTMLImageElement>, readonly pathBase: string) {
        super(container);
    }

    override displayValue(amount: number): void {
        super.displayValue(amount);

        const parent = this.parent;
        parent.level = amount;
        parent.buildingIcon.attr(
            "src",
            `./img/misc/tf/buildings/${this.pathBase}_${amount}_hud_${(Game.activePlayer?.tfTeam ?? TFTeam.FFA).imgSuffix}.svg`
        );
    }
}

class TFSentryHUD extends TFBuildingHUD {
    declare readonly levelIcon: TFDynamicLevelIcon;

    readonly ammoBar: TFProgressBar;
    readonly kills: TFCounter;

    mini = false;

    constructor(
        container: JQuery<HTMLDivElement>,
        opts: {
            readonly levelIcon?: TFDynamicLevelIcon
            readonly healthBar?: TFHealthBar
            readonly upgradeProgress?: TFProgressBar
            readonly buildingIcon?: JQuery<HTMLImageElement>
            readonly notBuiltMessage?: JQuery<HTMLSpanElement>
            readonly iconPathBase?: string
        } = {}
    ) {
        super(
            container,
            {
                levelIcon: opts.levelIcon ?? new TFDynamicLevelIcon(
                    $<HTMLImageElement>('<img class="tf-hud-lvl" />'),
                    "tf_sentry"
                ),
                healthBar: opts.healthBar ?? new TFHealthBar(
                    $<HTMLDivElement>('<div class="tf-hud-health-container"></div>'),
                    11
                ),
                upgradeProgress: opts.upgradeProgress,
                buildingIcon: opts.buildingIcon ?? $<HTMLImageElement>('<img class="tf-hud-image" />'),
                notBuiltMessage: opts.notBuiltMessage,
                iconPathBase: "tf_sentry_hud"
            }
        );

        this.levelIcon.parent = this;

        const This = this;

        class TFSentryAmmoBar extends TFProgressBar {
            override displayValue(amount: number): void {
                super.displayValue(amount);

                if (this.doCritical && this.value < this.criticalThreshold) {
                    This.setRepairNoticeVis(!This.dead);
                }
            }
        }

        this.ammoBar = new TFSentryAmmoBar(
            $<HTMLDivElement>(
                '<div class="tf-hud-bar-container"></div>'
            )
        );
        this.ammoBar.icon.attr("src", "./img/misc/tf/tf_hud_ammo.svg");

        this.kills = new TFCounter(
            $<HTMLDivElement>(
                '<div class="tf-hud-counter-container"></div>'
            )
        );
        this.kills.icon.attr("src", "./img/misc/tf/tf_hud_kills.svg");

        this.vitals.prepend(this.kills.container, this.ammoBar.container);
    }

    setMini(isMini: boolean): void {
        this.mini = isMini;

        if (isMini) {
            this.upgradeProgress.container.hide();
            this.levelIcon.container.hide();
            this.iconPathBase = "tf_sentry_mini_hud";
        } else {
            this.upgradeProgress.container.show();
            this.levelIcon.container.show();
            this.iconPathBase = "tf_sentry_hud";
        }

        this.updateBuildingIcon();
    }

    override getIconSrc(): string {
        const teamSuffix = this.dead ? "" : `_${(Game.activePlayer?.tfTeam ?? TFTeam.FFA).imgSuffix}`;
        return `./img/misc/tf/buildings/${this.dead && !this.mini ? "tf_sentry_hud" : `tf_sentry_${this.level}_hud`}${teamSuffix}.svg`;
    }

    override reset(): void {
        super.reset();
        this.ammoBar.displayValue(0);
        this.kills.displayValue(0);
    }
}

class TFDispenserHUD extends TFBuildingHUD {
    declare readonly levelIcon: TFDynamicLevelIcon;
    readonly metalBar: TFProgressBar;

    constructor(
        container: JQuery<HTMLDivElement>,
        opts: {
            readonly levelIcon?: TFLevelIcon
            readonly healthBar?: TFHealthBar
            readonly upgradeProgress?: TFProgressBar
            readonly buildingIcon?: JQuery<HTMLImageElement>
            readonly notBuiltMessage?: JQuery<HTMLSpanElement>
            readonly iconPathBase?: string
        } = {}
    ) {
        super(
            container,
            {
                levelIcon: opts.levelIcon ?? new TFDynamicLevelIcon(
                    $<HTMLImageElement>('<img class="tf-hud-lvl" />'),
                    "tf_dispenser"
                ),
                buildingIcon: opts.buildingIcon ?? $<HTMLImageElement>('<img class="tf-hud-image" />'),
                iconPathBase: "tf_dispenser_hud",
                ...opts
            }
        );

        this.levelIcon.parent = this;

        this.metalBar = new TFProgressBar(
            $<HTMLDivElement>('<div class="tf-hud-bar-container"></div>'),
            false
        );
        this.metalBar.icon.attr("src", "./img/misc/tf/tf_hud_ammo.svg");

        this.vitals.prepend(this.metalBar.container);
    }

    override getIconSrc(): string {
        const teamSuffix = this.dead ? "" : `_${(Game.activePlayer?.tfTeam ?? TFTeam.FFA).imgSuffix}`;
        return `./img/misc/tf/buildings/${this.dead ? "tf_dispenser_hud" : `tf_dispenser_${this.level}_hud`}${teamSuffix}.svg`;
    }

    override reset(): void {
        super.reset();
        this.metalBar.displayValue(0);
    }
}

class TFTeleEntranceHUD extends TFBuildingHUD {
    readonly teleports: TFCounter;
    readonly recharge: TFProgressBar;

    constructor(
        container: JQuery<HTMLDivElement>,
        opts: {
            readonly levelIcon?: TFLevelIcon
            readonly healthBar?: TFHealthBar
            readonly upgradeProgress?: TFProgressBar
            readonly buildingIcon?: JQuery<HTMLImageElement>
            readonly notBuiltMessage?: JQuery<HTMLSpanElement>
            readonly iconPathBase?: string
        } = {}
    ) {
        super(
            container,
            {
                iconPathBase: "tf_tele_entrance_hud",
                ...opts
            }
        );

        this.teleports = new TFCounter($<HTMLDivElement>('<div class="tf-hud-counter-container"></div>'));
        this.teleports.icon.attr("src", "./img/misc/tf/tf_hud_teleports.svg");

        this.recharge = new TFProgressBar($<HTMLDivElement>('<div class="tf-hud-bar-container"></div>'), false);
        this.recharge.icon.attr("src", "./img/misc/tf/tf_hud_teleports.svg");
        this.recharge.container.hide();

        this.vitals.prepend(this.teleports.container, this.recharge.container);
    }

    setRechargeState(value: boolean): void {
        this.teleports.container.toggle(!value);
        this.recharge.container.toggle(value);
    }
}

class TFBuildingHUDManagerClass {
    readonly ui = Object.freeze({
        tfBuildingHud: $<HTMLDivElement>("#tf-building-container"),
        tfSentryContainer: $<HTMLDivElement>("#tf-sentry-hud-container"),
        tfDispenserContainer: $<HTMLDivElement>("#tf-dispenser-hud-container"),
        tfTeleEntranceContainer: $<HTMLDivElement>("#tf-tele-entrance-hud-container"),
        tfTeleExitContainer: $<HTMLDivElement>("#tf-tele-exit-hud-container")
    });

    readonly sentryHud = new TFSentryHUD(this.ui.tfSentryContainer);
    readonly dispenserHud = new TFDispenserHUD(this.ui.tfDispenserContainer);
    readonly teleEntranceHud = new TFTeleEntranceHUD(this.ui.tfTeleEntranceContainer);

    readonly teleExitHud = new TFBuildingHUD(
        this.ui.tfTeleExitContainer,
        {
            iconPathBase: "tf_tele_exit_hud"
        }
    );

    readonly hudByType = {
        [TFBuildingType.Sentry]: this.sentryHud,
        [TFBuildingType.Dispenser]: this.dispenserHud,
        [TFBuildingType.TeleEntrance]: this.teleEntranceHud,
        [TFBuildingType.TeleExit]: this.teleExitHud
    };

    updateBuildingIcons(): void {
        this.sentryHud.updateBuildingIcon();
        this.dispenserHud.updateBuildingIcon();
        this.teleEntranceHud.updateBuildingIcon();
        this.teleExitHud.updateBuildingIcon();
    }

    updateUI(data: NonNullable<PlayerData["tfBuildingHudData"]>): void {
        const { sentry, dispenser, teleEntrance, teleExit } = data;

        const assignBaseValues = (hudTarget: TFBuildingHUD, baseData: TFBuildingHudData): void => {
            const hasProgress = baseData.upgradeProgress !== undefined;
            const upgrading = baseData.isUpgrading;

            const constructing = upgrading && baseData.level === 0;

            hudTarget.healthBar.displayValue(baseData.health);
            hudTarget.setRepairNoticeVis(!upgrading && baseData.health < 1);
            hudTarget.levelIcon.displayValue(baseData.level);
            hudTarget.setConstructingState(constructing);

            hudTarget.upgradeProgress.container.toggle(hasProgress);

            if (hasProgress) {
                (
                    constructing
                        ? hudTarget.constructionBar
                        : hudTarget.upgradeProgress
                ).displayValue(baseData.upgradeProgress);
            }
        };

        if (!(this.sentryHud.dead = sentry === undefined)) {
            assignBaseValues(this.sentryHud, sentry);

            this.sentryHud.ammoBar.displayValue(sentry.ammo);
            this.sentryHud.kills.displayValue(sentry.kills);
            this.sentryHud.setMini(sentry.isMini);

            const upgradeProgress = this.sentryHud.upgradeProgress;
            if (sentry.rockets !== undefined) {
                upgradeProgress.container.show();
                upgradeProgress.icon.attr("src", "./img/misc/tf/tf_hud_rockets.svg");
                upgradeProgress.displayValue(sentry.rockets);
            } else {
                upgradeProgress.icon.attr("src", "./img/misc/tf/tf_metal_icon.svg");
            }
        }

        if (!(this.dispenserHud.dead = dispenser === undefined)) {
            assignBaseValues(this.dispenserHud, dispenser);

            this.dispenserHud.metalBar.displayValue(dispenser.metal);
        }

        if (!(this.teleEntranceHud.dead = teleEntrance === undefined)) {
            assignBaseValues(this.teleEntranceHud, teleEntrance);
        }

        if (!(this.teleExitHud.dead = teleExit === undefined)) {
            assignBaseValues(this.teleExitHud, teleExit);
        }
    }

    reset(): void {
        this.sentryHud.reset();
        this.dispenserHud.reset();
        this.teleEntranceHud.reset();
        this.teleExitHud.reset();
    }
}

export const TFBuildingHUDManager = new TFBuildingHUDManagerClass();
