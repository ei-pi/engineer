import { TFBuildings, type TFBuildingDefinition } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants } from "@common/definitions/tf/tfConstants";
import $ from "jquery";
import { GameConsole } from "../../console/gameConsole";
import { Game } from "../../game";
import { InputManager } from "../inputManager";
import { UIManager } from "../uiManager";

function showBindText(target: JQuery, action: string): void {
    const bind: string | undefined = InputManager.binds.getInputsBoundToAction(action)[0];
    if (bind === undefined) {
        target.text("");
        return;
    }

    const icon = InputManager.getIconFromInputName(bind);
    if (icon === undefined) {
        target.text(bind);
    } else {
        target.html(`<img src="${icon}" alt="${bind}" />`);
    }
}

class TFPdaBuildingIcon {
    readonly ui: {
        readonly container: JQuery<HTMLDivElement>
        readonly image: JQuery<HTMLImageElement>
        readonly name: JQuery<HTMLSpanElement>
        readonly costContainer: JQuery<HTMLDivElement>
        readonly metalIcon: JQuery<HTMLImageElement>
        readonly metalCost: JQuery<HTMLSpanElement>
        readonly keyContainer: JQuery<HTMLDivElement>
        readonly key: JQuery<HTMLSpanElement>
    };

    constructor(
        readonly parent: TFPdaHudClass,
        readonly definition: TFBuildingDefinition,
        readonly bindNumber: number
    ) {
        this.parent.bindsToIcon.set(`Digit${bindNumber}`, this);

        this.ui = {
            container: $<HTMLDivElement>('<div class="tf-pda-building-icon"></div>'),
            name: $<HTMLSpanElement>("<span>"),
            image: $<HTMLImageElement>("<img />"),
            costContainer: $<HTMLDivElement>('<div class="tf-pda-cost-container"></div>'),
            metalIcon: $<HTMLImageElement>('<img src="./img/misc/tf/pda/pda_metal.svg" />'),
            metalCost: $<HTMLSpanElement>('<span class="tf-pda-metal-cost"></span>'),
            keyContainer: $<HTMLDivElement>('<div class="tf-pda-pick-container"></div>'),
            key: $<HTMLSpanElement>('<span class="tf-pda-pick"></span>')
        };

        this.ui.costContainer.append(
            this.ui.metalIcon,
            this.ui.metalCost
        );
        this.ui.keyContainer.append(
            this.ui.key
        );
        this.ui.container.append(
            this.ui.name,
            this.ui.image,
            this.ui.costContainer,
            this.ui.keyContainer
        );

        this.ui.key.text(bindNumber);
    }

    protected getImageSrc(hasBuildingOfType: boolean, buildPda: boolean): string {
        let img: string;
        if (buildPda) {
            if (hasBuildingOfType) {
                img = "already_built";
            } else {
                img = `${this.definition.idString.replace("tf_", "")}_build`;
            }
        } else {
            if (hasBuildingOfType) {
                img = `${this.definition.idString.replace("tf_", "")}_destroy`;
            } else {
                img = "not_built";
            }
        }

        return img;
    }

    protected getCost(): number {
        return this.definition.levels[0].upgradeCost;
    }

    update(): void {
        const hasBuildingOfType = Game.activePlayerBuildings[this.definition.idString];
        const buildPda = this.parent.buildPdaActive;

        const img = this.getImageSrc(hasBuildingOfType, buildPda);

        const { name, image, costContainer, metalCost } = this.ui;

        image.attr("src", `./img/misc/tf/pda/${img}.svg`);
        name.text(this.definition.name);
        costContainer.toggle(buildPda && !hasBuildingOfType);

        if (buildPda) {
            const constructionCost = this.getCost();
            const notEnough = constructionCost > UIManager.tfMetal;
            metalCost.show()
                .text(constructionCost)
                .toggleClass("insufficient", notEnough);
        }
    }
}

class TFPdaSentryIcon extends TFPdaBuildingIcon {
    hasGunslinger = false;

    protected override getImageSrc(hasBuildingOfType: boolean, buildPda: boolean): string {
        if (!this.hasGunslinger) return super.getImageSrc(hasBuildingOfType, buildPda);

        let img: string;
        if (buildPda) {
            if (hasBuildingOfType) {
                img = "already_built";
            } else {
                img = "mini_sentry_build";
            }
        } else {
            if (hasBuildingOfType) {
                img = "mini_sentry_destroy";
            } else {
                img = "not_built";
            }
        }

        return img;
    }

    protected getCost(): number {
        if (!this.hasGunslinger) return super.getCost();
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        return this.definition.mini!.upgradeCost;
    }

    update(): void {
        this.hasGunslinger = UIManager.inventory.weapons[2]?.definition.idString === "gunslinger";
        super.update();
    }
}

class TFPdaTeleporterIcon extends TFPdaBuildingIcon {
    hasEurekaEffect = false;

    protected getCost(): number {
        return super.getCost() * (this.hasEurekaEffect ? TFConstants.eurekaEffectTeleporterCostMult : 1);
    }

    update(): void {
        this.hasEurekaEffect = UIManager.inventory.weapons[2]?.definition.idString === "eureka_effect";
        super.update();
    }
}

class TFPdaHudClass {
    readonly ui = Object.freeze({
        container: $<HTMLDivElement>("#tf-pda-container"),
        header: $<HTMLDivElement>("#tf-pda-header"),
        icon: $<HTMLImageElement>("#tf-pda-icon"),
        title: $<HTMLSpanElement>("#tf-pda-title"),
        cancel: $<HTMLSpanElement>("#tf-pda-cancel"),
        cancelBind1: $("#tf-pda-cancel-bind-1"),
        cancelBind2: $("#tf-pda-cancel-bind-2"),

        body: $<HTMLDivElement>("#tf-pda-body")
    });

    readonly bindsToIcon = new Map<string, TFPdaBuildingIcon>();

    readonly sentryIcon = new TFPdaSentryIcon(this, TFBuildings.fromString(TFBuildingType.Sentry), 1);
    readonly dispenserIcon = new TFPdaBuildingIcon(this, TFBuildings.fromString(TFBuildingType.Dispenser), 2);
    readonly teleEntranceIcon = new TFPdaTeleporterIcon(this, TFBuildings.fromString(TFBuildingType.TeleEntrance), 3);
    readonly teleExitIcon = new TFPdaTeleporterIcon(this, TFBuildings.fromString(TFBuildingType.TeleExit), 4);

    buildPdaActive = true;

    constructor() {
        this.ui.body.append(
            this.sentryIcon.ui.container,
            this.dispenserIcon.ui.container,
            this.teleEntranceIcon.ui.container,
            this.teleExitIcon.ui.container
        );
    }

    refresh(): void {
        const activePlayer = Game.activePlayer;

        if (activePlayer?.tfPdaActive !== true) {
            this.ui.container.hide();
            window.removeEventListener("keydown", this.handlePdaPress);
            return;
        }

        this.buildPdaActive = activePlayer.tfBuildPdaActive;

        this.ui.icon.attr(
            "src",
            this.buildPdaActive ? "./img/misc/tf/tf_construction_pda_icon.svg" : "./img/misc/tf/tf_destruction_pda_icon.svg"
        );
        this.ui.title.text(
            this.buildPdaActive ? "BUILD" : "DESTROY"
        );

        showBindText(this.ui.cancelBind1, "last_item");
        showBindText(this.ui.cancelBind2, "cancel_action");

        this.updateIcons();

        this.ui.container.show();

        if (this.listenerActive) {
            window.removeEventListener("keydown", this.handlePdaPress);
        }
        window.addEventListener("keydown", this.handlePdaPress, { passive: true });
        this.listenerActive = true;
    }

    protected listenerActive = false;
    protected readonly handlePdaPress = (ev: KeyboardEvent): void => {
        if (!ev.isTrusted) return;

        const icon = this.bindsToIcon.get(ev.code);
        if (icon === undefined) return;

        this.listenerActive = false;
        window.removeEventListener("keydown", this.handlePdaPress);
        GameConsole.handleQuery(`${this.buildPdaActive ? "tf_build" : "tf_destroy"} ${icon.definition.idString}`);
    };

    updateIcons(): void {
        this.sentryIcon.update();
        this.dispenserIcon.update();
        this.teleEntranceIcon.update();
        this.teleExitIcon.update();
    }
}

export const TFPdaHUD = new TFPdaHudClass();
