import { InputActions, Layers } from "@common/constants";
import type { MeleeDefinition } from "@common/definitions/items/melees";
import { TFBuildingType, TFSentryState } from "@common/definitions/tf/tfConstants";
import { InputPacket, type InputData } from "@common/packets/inputPacket";
import { doesHitLine } from "@common/utils/gameHelpers";
import { Logger } from "@common/utils/logging";
import { Angle, Geometry, Numeric } from "@common/utils/math";
import type { Mutable } from "@common/utils/misc";
import { random, randomFloat } from "@common/utils/random";
import { tfBlockBullets } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../../game";
import type { GunItem } from "../../inventory/gunItem";
import type { InventoryItem } from "../../inventory/inventory";
import { NavDirType } from "../../navigation/direction";
import type { NavArea } from "../../navigation/navArea";
import type { Path } from "../../navigation/path/path";
import { BaseGameObject, type GameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import type { TFBuildingForType } from "../../objects/tfBuilding";
import { AbstractBot, type BotInterfaceSpecifier } from "../core/bot";
import { LookAtPriorityType } from "../core/interfaces/botBody";
import type { BotIntention } from "../core/interfaces/botIntention";
import type { GameplayEntity, KnownEntity } from "../core/knownEntity";
import { CountdownTimer } from "../core/util/countdownTimer";
import type { BotSquad } from "./botSquad";
import type { PlayerBody } from "./playerBody";
import type { PlayerLocomotion } from "./playerLocomotion";
import type { PlayerVision } from "./playerVision";

export const isSimplePlayerInput: unique symbol = Symbol("SimplePlayerInput");
export const isExtendedPlayerInput: unique symbol = Symbol("ExtendedPlayerInput");
const nbDebugVision = false;

/**
 * Simplified interface for performing player inputs
 *
 * For all methods, the duration is in *milliseconds*, and
 * defaults to 0 (release next frame). The 'release' variants
 * allow for releasing an input earlier than anticipated
 */
export interface SimplePlayerInput {
    [isSimplePlayerInput]: unknown

    /**
     * Press the primary attack button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressFireButton(duration?: number): void
    /**
     * Release the primary attack button if it was being pressed
     */
    releaseFireButton(): void

    /**
     * Press the secondary attack button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressAltFireButton(duration?: number): void
    /**
     * Release the secondary attack button if it was being pressed
     */
    releaseAltFireButton(): void

    /**
     * Press the interact button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressInteractButton(duration?: number): void
    /**
     * Release the interact button if it was being pressed
     */
    releaseInteractButton(): void

    /**
     * Press the c4 detonation button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressC4Button(duration?: number): void
    /**
     * Release the c4 detonation button if it was being pressed
     */
    releaseC4Button(): void

    /**
     * Press the reload button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressReloadButton(duration?: number): void
    /**
     * Release the reload button if it was being pressed
     */
    releaseReloadButton(): void

    /**
     * Press the upward movement button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressUpButton(duration?: number): void
    /**
     * Release the upward movement button if it was being pressed
     */
    releaseUpButton(): void

    /**
     * Press the downward movement button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressDownButton(duration?: number): void
    /**
     * Release the downward movement button if it was being pressed
     */
    releaseDownButton(): void

    /**
     * Press the leftward movement button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressLeftButton(duration?: number): void
    /**
     * Release the leftward movement button if it was being pressed
     */
    releaseLeftButton(): void

    /**
     * Press the rightward button for the given duration
     * @param duration How long to hold the button for. Defaults
     *                 to 0ms (released on next tick)
     */
    pressRightButton(duration?: number): void
    /**
     * Release the rightward button if it was being pressed
     */
    releaseRightButton(): void
}

/**
 * Provides additional conveniences for simulating player inputs
 */
export interface ExtendedPlayerInput extends SimplePlayerInput {
    [isExtendedPlayerInput]: unknown

    /**
     * Start toggling the primary attack button every given interval.
     * You need to stop the loop yourself using {@link releaseFireButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleFireButton(interval: number): void
    /**
     * Tap the primary attack button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseFireButton}.
     * @param duration How long to wait between each input
     */
    spamTapFireButton(interval: number): void
    /**
     * Whether the primary attack button is pressed
     */
    isFireButtonPressed(): boolean

    /**
     * Start toggling the secondary attack button every given interval.
     * You need to stop the loop yourself using {@link releaseAltFireButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleAltFireButton(interval: number): void
    /**
     * Tap the secondary attack button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseAltFireButton}.
     * @param duration How long to wait between each input
     */
    spamTapAltFireButton(interval: number): void
    /**
     * Whether the secondary attack button is pressed
     */
    isAltFireButtonPressed(): boolean

    /**
     * Start toggling the interact button every given interval.
     * You need to stop the loop yourself using {@link releaseInteractButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleInteractButton(interval: number): void
    /**
     * Tap the interact button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseInteractButton}.
     * @param duration How long to wait between each input
     */
    spamTapInteractButton(interval: number): void
    /**
     * Whether the interact button is pressed
     */
    isInteractButtonPressed(): boolean

    /**
     * Start toggling the c4 detonation button every given interval.
     * You need to stop the loop yourself using {@link releaseC4Button}.
     * @param duration How long to wait between each state toggle
     */
    toggleC4Button(interval: number): void
    /**
     * Tap the c4 detonation button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseC4Button}.
     * @param duration How long to wait between each input
     */
    spamTapC4Button(interval: number): void
    /**
     * Whether the c4 detonation button is pressed
     */
    isC4ButtonPressed(): boolean

    /**
     * Start toggling the reload button every given interval.
     * You need to stop the loop yourself using {@link releaseReloadButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleReloadButton(interval: number): void
    /**
     * Tap the reload button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseReloadButton}.
     * @param duration How long to wait between each inpute
     */
    spamTapReloadButton(interval: number): void
    /**
     * Whether the reload button is pressed
     */
    isReloadButtonPressed(): boolean

    /**
     * Start toggling the upward movement button every given interval.
     * You need to stop the loop yourself using {@link releaseUpButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleUpButton(interval: number): void
    /**
     * Tap the upward movement button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseUpButton}.
     * @param duration How long to wait between each input
     */
    spamTapUpButton(interval: number): void
    /**
     * Identical to {@link pressUpButton}, but unpresses the opposite movement key
     * @param duration How long to hold the button for
     *                 Defaults to 0 (release next tick)
     */
    overrideUpButton(duration?: number): void
    /**
     * Whether the upward movement button is pressed
     */
    isUpButtonPressed(): boolean

    /**
     * Start toggling the downward movement button every given interval.
     * You need to stop the loop yourself using {@link releaseDownButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleDownButton(interval: number): void
    /**
     * Tap the downward movement button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseDownButton}.
     * @param duration How long to wait between each input
     */
    spamTapDownButton(interval: number): void
    /**
     * Identical to {@link pressDownButton}, but unpresses the opposite movement key
     * @param duration How long to hold the button for
     *                 Defaults to 0 (release next tick)
     */
    overrideDownButton(duration?: number): void
    /**
     * Whether the downward movement button is pressed
     */
    isDownButtonPressed(): boolean

    /**
     * Start toggling the leftward movement button every given interval.
     * You need to stop the loop yourself using {@link releaseLeftButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleLeftButton(interval: number): void
    /**
     * Tap the leftward movement button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseLeftButton}.
     * @param duration How long to wait between each input
     */
    spamTapLeftButton(interval: number): void
    /**
     * Identical to {@link pressLeftButton}, but unpresses the opposite movement key
     * @param duration How long to hold the button for
     *                 Defaults to 0 (release next tick)
     */
    overrideLeftButton(duration?: number): void
    /**
     * Whether the leftward movement button is pressed
     */
    isLeftButtonPressed(): boolean

    /**
     * Start toggling the rightward movement button every given interval.
     * You need to stop the loop yourself using {@link releaseRightButton}.
     * @param duration How long to wait between each state toggle
     */
    toggleRightButton(interval: number): void
    /**
     * Tap the rightward movement button every given interval for 1 tick
     * You need to stop the loop yourself using {@link releaseRightButton}.
     * @param duration How long to wait between each input
     */
    spamTapRightButton(interval: number): void
    /**
     * Identical to {@link pressRightButton}, but unpresses the opposite movement key
     * @param duration How long to hold the button for
     *                 Defaults to 0 (release next tick)
     */
    overrideRightButton(duration?: number): void
    /**
     * Whether the rightward movement button is pressed
     */
    isRightButtonPressed(): boolean
}

const enum InputButtons {
    Fire = 1 << 0,
    AltFire = 1 << 1,
    Interact = 1 << 2,
    Reload = 1 << 3,
    Up = 1 << 4,
    Down = 1 << 5,
    Left = 1 << 6,
    Right = 1 << 7,
    C4 = 1 << 8
}

export const enum Difficulty {
    Easy,
    Normal,
    Hard,
    Expert,
    Cheating
}

class InputWrapper {
    private _active = false;
    isActiveRightNow(): boolean { return this._active; }
    isActive(): boolean {
        const cur = this._active;

        if (this._countdown.hasStarted()) {
            if (this._countdown.isElapsed()) {
                this._active = false;
            }
        } else if (this._repeater.hasStarted()) {
            const doTick = this._repeater.isElapsed();

            if (this.toggling) {
                if (doTick) {
                    this._active = !this._active;
                }
            } else {
                this._active = doTick;
            }

            if (doTick) {
                this._repeater.reset();
            }
        }

        return cur;
    }

    private readonly _countdown: CountdownTimer;
    private toggling = false;
    private readonly _repeater: CountdownTimer;

    constructor(game: Game) {
        this._countdown = new CountdownTimer(game);
        this._repeater = new CountdownTimer(game);
        this._countdown.invalidate();
        this._repeater.invalidate();
    }

    press(duration = -1): void {
        this._active = true;
        this._countdown.start(duration);
        this._repeater.invalidate();
    }

    release(): void {
        this._active = false;
        this._countdown.invalidate();
        this._repeater.invalidate();
    }

    toggle(interval: number): void {
        this._active = !this._active;
        this.toggling = true;
        this._countdown.invalidate();
        this._repeater.start(interval);
    }

    spamTap(interval: number): void {
        this._active = true;
        this.toggling = false;
        this._countdown.invalidate();
        this._repeater.start(interval);
    }
}

// i love no multiple inheritance!!
export class PlayerBot<
    Locomotion extends PlayerLocomotion = PlayerLocomotion,
    Body extends PlayerBody = PlayerBody,
    Intention extends BotIntention = BotIntention,
    Vision extends PlayerVision = PlayerVision
> extends AbstractBot<Locomotion, Body, Intention, Vision> implements ExtendedPlayerInput {
    readonly [isSimplePlayerInput] = true;
    readonly [isExtendedPlayerInput] = true;

    private inputs = 0;
    private prevInputs = 0;

    private readonly _fireButton: InputWrapper;
    private readonly _altFireButton: InputWrapper;
    private readonly _interactButton: InputWrapper;
    private readonly _c4Button: InputWrapper;
    private readonly _reloadButton: InputWrapper;
    private readonly _upButton: InputWrapper;
    private readonly _downButton: InputWrapper;
    private readonly _leftButton: InputWrapper;
    private readonly _rightButton: InputWrapper;

    readonly game: Game; // convenience proxy

    private _squad: BotSquad | undefined;
    getSquad(): BotSquad | undefined { return this._squad; }
    isInASquad(): boolean { return this._squad !== undefined; }
    joinSquad(squad: BotSquad): void {
        this._squad?.leave(this);

        squad.join(this);
        this._squad = squad;
    }

    leaveSquad(): void {
        this._squad?.leave(this);
        this._squad = undefined;
    }

    /**
     * For bots that are a part of a squad, the squad moves in a formation,
     * and this encapsulates (between 0 and 1) how far out of position
     * this bot is
     */
    private _squadFormationError: number;
    getSquadFormationError(): number { return this._squadFormationError; }
    setSquadFormationError(error: number): void { this._squadFormationError = error; }

    private _hasBrokenFormation: boolean;
    hasBrokenFormation(): boolean { return this._hasBrokenFormation; }
    setHasBrokenFormation(value: boolean): void { this._hasBrokenFormation = value; }

    private _attentionFocusEntity: GameplayEntity | undefined;
    setAttentionFocus(focusOn?: GameplayEntity): void { this._attentionFocusEntity = focusOn; }
    clearAttentionFocus(): void { this._attentionFocusEntity = undefined; }
    isAttentionFocused(): boolean { return this._attentionFocusEntity !== undefined; }
    isAttentionFocusedOn(who?: GameplayEntity): boolean {
        return this._attentionFocusEntity !== undefined
            && who !== undefined
            && this._attentionFocusEntity === who;
    }

    protected readonly _delayedNotices: Array<{ readonly who: GameplayEntity, when: number }>;

    difficulty: Difficulty;

    protected _lookingAroundForEnemies: boolean;
    startLookingForEnemies(): void { this._lookingAroundForEnemies = true; }
    stopLookingForEnemies(): void { this._lookingAroundForEnemies = false; }

    /**
     * Multiplier
     */
    aggression: number;

    constructor(
        player: Player,
        interfaces: BotInterfaceSpecifier<Locomotion, Body, Intention, Vision>,
        difficulty: Difficulty = Difficulty.Normal
    ) {
        super(player, interfaces);

        // holy fuck i love no multiple inheritance!!!
        // but making PlayerBot inheriting from Player has its own, worse problems
        // yes, doing this is also evil!
        const updatePlayer = player.update.bind(player);
        player.update = () => {
            updatePlayer();
            this.update();
        };

        this.game = player.game;
        this._fireButton = new InputWrapper(this.game);
        this._altFireButton = new InputWrapper(this.game);
        this._interactButton = new InputWrapper(this.game);
        this._c4Button = new InputWrapper(this.game);
        this._reloadButton = new InputWrapper(this.game);
        this._upButton = new InputWrapper(this.game);
        this._downButton = new InputWrapper(this.game);
        this._leftButton = new InputWrapper(this.game);
        this._rightButton = new InputWrapper(this.game);

        this.difficulty = difficulty;
        this._squad = undefined;
        this._squadFormationError = -1;
        this._hasBrokenFormation = false;
        this._attentionFocusEntity = undefined;
        this._lookingAroundForEnemies = true;
        this._delayedNotices = [];

        this.aggression = 1;

        this.getVisionInterface().forgetAllKnownEntities();
    }

    override onTouchedPotentialHindrance(hindrance: GameObject, path?: Path): void {
        if (!hindrance.isObstacle) return;

        if (hindrance.isDoor) {
            if (path === undefined) {
                // if we bump into a door while following a path, the path
                // will handle opening the door
                // otherwise, if we just bump into it "out-of-context", open it
                hindrance.interact(this.getEntity());
            }
            return;
        }

        const selfEnt = this.getEntity();
        const selfMelee = selfEnt.inventory.getWeapon(2);

        const definition = hindrance.definition;
        if (
            definition.indestructible
            || (definition.impenetrable && !selfMelee?.definition.stonePiercing)
        ) {
            // we can't break this…
            return;
        }

        const meleeDamage = selfMelee?.definition.damage;

        const isWindow = definition.isWindow && definition.noCollisionAfterDestroyed;
        const isWall = definition.isWall;
        const isMinorHindrance = meleeDamage !== undefined ? Math.ceil(hindrance.health / meleeDamage) : Infinity;

        // windows, walls, and things we can break in ≤ 2 hits are all
        // things we'll attack right now rather than later

        if (isWindow || isWall || isMinorHindrance) {
            this.stopLookingForEnemies();
            // this window is probably in our way
            // break it now
            this.getBodyInterface().aimTowards(hindrance.position);

            if (isWindow) {
                this.pressFireButton();
            } else if (isMinorHindrance) {
                // if the path sent us into a wall, there's probably not much point trying to
                // go around it—so start breaking it now
                // if the path sent us through something easy-to-destroy (like a fence or box),
                // then break it now

                // in both cases, it might be the case that destruction isn't needed and the bot
                // can slip through—but in such a case, onPassedHindrance will get called and
                // we'll stop attacking whatever we're attacking

                this._attackingHindrance = true;
                const selfEnt = this.getEntity();
                this.switchTo(2);
                this.spamTapFireButton(
                    (selfEnt.activeItemDefinition as MeleeDefinition).cooldown
                );
            }
        }
    }

    private _attackingHindrance = false;
    /**
     * If this is true, then the bot is melee'ing an obstacle right now
     */
    isAttackingHindrance(): boolean { return this._attackingHindrance; }

    override onHindered(hindrance: GameObject, path?: Path): void {
        if (!hindrance.isObstacle) return;

        this.getBodyInterface().aimTowards(hindrance.position, LookAtPriorityType.Important);

        const selfEnt = this.getEntity();
        const selfMelee = selfEnt.inventory.getWeapon(2);

        const definition = hindrance.definition;
        if (
            selfMelee === undefined
            || definition.indestructible
            || (definition.impenetrable && !selfMelee.definition.stonePiercing)
        ) {
            // we can't break this…
            return;
        }

        this.stopLookingForEnemies();
        if (!this._attackingHindrance) {
            this._attackingHindrance = true;
            this.switchTo(2);
            this.spamTapFireButton(selfMelee.definition.cooldown);
        }
    }

    override onPassedHindrance(hindrance: GameObject, path?: Path): void {
        this.startLookingForEnemies();
        if (this._attackingHindrance) {
            this._attackingHindrance = false;
            this.releaseFireButton();
        }
    }

    override reset(): void {
        super.reset();

        this._attentionFocusEntity = undefined;
        for (const notice of this._delayedNotices) {
            // @ts-expect-error destructor
            notice.who = undefined;
        }
        this._delayedNotices.length = 0;
    }

    /**
     * Precondition: If `target` is an `InventoryItem`, it needs to be in the
     * inventory
     */
    switchTo(target: number | InventoryItem): void {
        const ent = this.getEntity();
        const inventory = ent.inventory;

        if (typeof target === "number") {
            if (target !== inventory.activeWeaponIndex) {
                ent.cancelReload();
                inventory.setActiveWeaponIndex(target);
            }
            return;
        }

        if (target !== inventory.activeWeapon) {
            ent.cancelReload();
            inventory.setActiveWeaponIndex(inventory.weapons.indexOf(target));
        }
    }

    chooseBestWeaponForThreat(who?: KnownEntity): InventoryItem {
        const ent = this.getEntity();
        let primary = ent.inventory.getWeapon(0);
        let secondary = ent.inventory.getWeapon(1);
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const melee = ent.inventory.getWeapon(2)!;

        if (
            who === undefined
            || !who.wasEverVisible()
            || who.timeSinceLastSeen > 5e3
        ) {
            // no threat, try to reload something

            if (primary !== undefined) {
                if (primary.ammoNotFull()) {
                    return primary;
                }
            }

            if (secondary !== undefined) {
                if (secondary.ammoNotFull()) {
                    return secondary;
                }
            }

            // nothing to reload, and nothing to do
            return ent.activeItem;
        }

        if (primary !== undefined && primary.ammo <= 0) {
            primary = undefined;
        }

        if (secondary !== undefined && secondary.ammo <= 0) {
            secondary = undefined;
        }

        return primary ?? secondary ?? melee;
    }

    equipBestWeaponForThreat(who?: KnownEntity): InventoryItem {
        const weapon = this.chooseBestWeaponForThreat(who);
        this.switchTo(weapon);
        return weapon;
    }

    /**
     * @param preference If multiple guns are non-full, which should be picked? The options are:
     * - `none`: Pick the first gun in the inventory
     * - `absolute-count`: Pick the gun with the least amount of bullets remaining
     * - `relative-count`: Pick the gun with the smallest percentage of ammo left
     * - `reload-time-full`: Pick the gun which will be the fastest to reload *back to full*
     * - `reload-time`: Pick the gun which will be the fastest to reload (not necessarily to full)
     */
    findNonFullGun(preference: "none" | "absolute-count" | "relative-count" | "reload-time" | "reload-time-full" = "none"): GunItem | undefined {
        const ent = this.getEntity();

        const notFull = ent.inventory.weapons.filter(w => w?.isGun && w.ammoNotFull()) as GunItem[];
        if (notFull.length < 2 || preference === "none") return notFull[0];

        let functor: (a: GunItem, b: GunItem) => number;
        switch (preference) {
            case "absolute-count": {
                functor = (a, b) => a.ammo - b.ammo;
                break;
            }
            case "relative-count": {
                functor = (a, b) => a.ammo / a.currentMaxCapacity() - b.ammo / b.currentMaxCapacity();
                break;
            }
            case "reload-time-full": {
                functor = (a, b) => {
                    const defA = a.definition;
                    const defB = b.definition;

                    const reloadA = (
                        defA.reloadFullOnEmpty && a.ammo <= 0
                            ? defA.fullReloadTime
                            : defA.shotsPerReload !== undefined
                                ? defA.reloadTime * Math.ceil(
                                    a.currentMaxCapacity() / ((defA.isDual ? 2 : 1) * defA.shotsPerReload)
                                )
                                : defA.reloadTime
                    );

                    const reloadB = (
                        defB.reloadFullOnEmpty && b.ammo <= 0
                            ? defB.fullReloadTime
                            : defB.shotsPerReload !== undefined
                                ? defB.reloadTime * Math.ceil(
                                    b.currentMaxCapacity() / ((defB.isDual ? 2 : 1) * defB.shotsPerReload)
                                )
                                : defB.reloadTime
                    );

                    return reloadA - reloadB;
                };
                break;
            }
            case "reload-time": {
                functor = (a, b) => {
                    const defA = a.definition;
                    const defB = b.definition;

                    const reloadA = (
                        defA.reloadFullOnEmpty && a.ammo <= 0
                            ? defA.fullReloadTime
                            : defA.reloadTime
                    );

                    const reloadB = (
                        defB.reloadFullOnEmpty && b.ammo <= 0
                            ? defB.fullReloadTime
                            : defB.reloadTime
                    );

                    return reloadA - reloadB;
                };
                break;
            }
        }

        return notFull.sort(functor)[0];
    }

    hasLoadedWeapon(): boolean {
        return this.getEntity().inventory.weapons.some(w => w?.isGun && !w.ammoEmpty());
    }

    hasNonFullGun(): boolean {
        return this.getEntity().inventory.weapons.some(w => w?.isGun && w.ammoNotFull());
    }

    getDesiredPathLookaheadRange(): number {
        return 28 * this.getEntity().sizeMod;
    }

    getMinAttackRange(weapon = this.player.activeItem): number {
        // TODO grenades

        if (weapon.isMelee) {
            return 0;
        }

        let min = 10;
        if (weapon.isGun) {
            min = Numeric.max(
                weapon.definition.ballistics.range * 0.05,
                min
            );
        }

        return min;
    }

    getDesiredAttackRange(weapon = this.player.activeItem): number {
        // TODO grenades

        if (weapon.isMelee) {
            // see comment in maxAttackRange
            return weapon.definition.radius * 2 * this.player.sizeMod + 4;
        }

        if (weapon.isGun) {
            // scale it based on weapon range
            // FIXME this ignores spread and other factors
            return weapon.definition.ballistics.range * 0.5;
        }

        return 50;
    }

    getMaxAttackRange(weapon = this.player.activeItem): number {
        // TODO grenades

        if (weapon.isMelee) {
            // quick & dirty calc; take the diameter of the melee circle,
            // and add on some padding to account for the fact that melees are
            // offset
            return weapon.definition.radius * 2 * this.player.sizeMod + 4;
        }

        if (weapon.isGun) {
            return weapon.definition.ballistics.range;
        }

        return 150;
    }

    getDistanceBetween(other: GameObject | Vector): number {
        return Geometry.distance(
            this.player.position,
            other instanceof BaseGameObject ? other.position : other
        );
    }

    isDistanceLessThan(other: GameObject | Vector, dist: number): boolean {
        return Geometry.distanceSquared(
            this.player.position,
            other instanceof BaseGameObject ? other.position : other
        ) < dist ** 2;
    }

    isDistanceMoreThan(other: GameObject | Vector, dist: number): boolean {
        return Geometry.distanceSquared(
            this.player.position,
            other instanceof BaseGameObject ? other.position : other
        ) > dist ** 2;
    }

    /**
     * Notice the given threat after the given number of milliseconds
     */
    delayedThreatNotice(target: GameplayEntity, noticeDelay: number): void {
        const noticeAt = this.game.now + noticeDelay;

        for (const entry of this._delayedNotices) {
            const { who, when } = entry;

            if (who === target) {
                if (when > noticeAt) {
                    entry.when = when;
                }
                return;
            }
        }

        // new entry
        this._delayedNotices.push({ who: target, when: noticeAt });
    }

    updateDelayedThreatNotices(): void {
        const now = this.game.now;

        const noticeCount = this._delayedNotices.length;
        for (let i = 0; i < noticeCount; ++i) {
            const entry = this._delayedNotices[i];
            const { who, when } = entry;

            if (when > now) continue;

            // delay is up
            this.getVisionInterface().addKnownEntity(who);
            this._delayedNotices.splice(i, 1);
            --i;
        }
    }

    isSquadmate(who?: PlayerBot): boolean {
        return this._squad !== undefined
            && who !== undefined
            && this.getSquad() === who.getSquad();
    }

    /**
     * 0 to 1
     *
     * A rough measure of how 'ready' for a fight a player is
     */
    static getStrength(player: Player): number {
        if (player.downed || player.disconnected) return 0;
        if (player.invulnerable) return 1;

        /*
            health & adren use 100 as a reference point

            gear just calculates the overall protection and uses that
            ammo capacity for guns is relative to its current max

            TODO additional stuff to account for:
            grenades
            melee
            perks
        */

        /*
            Weights:

            health: 60%
            adrenaline: 30%
            for one (of 2) guns:
                present: 2.5%
                ammo capacity: 2.5%

            if effHealth ≤ 40, gun scores are reduced by 1/2
        */

        const protection = Numeric.clamp(
            (player.inventory.helmet?.damageReduction ?? 0) + (player.inventory.vest?.damageReduction ?? 0),
            0, 1
        );

        if (protection === 1) return 1;

        const effHealth = player.health / (1 - protection);
        const healthScore = 0.6 * Numeric.clamp(
            0.25 * Math.log(effHealth) - 0.6,
            0, 1
        );

        const adrenScore = 0.3 * Numeric.clamp(
            0.25 * Math.log(player.adrenaline) - 0.6,
            0, 1
        );

        const gunA = player.inventory.getWeapon(0);
        const gunB = player.inventory.getWeapon(1);

        const gunScore = 0.025 * (effHealth <= 40 ? 0.5 : 1);
        const aScore = gunA === undefined ? 0 : gunScore * (1 + gunA.ammo / gunA.currentMaxCapacity());
        const bScore = gunB === undefined ? 0 : gunScore * (1 + gunB.ammo / gunB.currentMaxCapacity());

        return healthScore + adrenScore + aScore + bScore;
    }

    /**
     * Returns how aggressive we should be towards `player`, disregarding our
     * own aggression modifier (aka assumes no preference)
     *
     * `-1` indicates 'invalid'. This is returned if either player is either dead or disconnected
     */
    aggressionVsTarget(player: Player): number {
        const ent = this.getEntity();

        if (ent.dead || ent.disconnected || player.dead || player.disconnected) return -1;

        if (ent.downed || player.invulnerable) return 0;
        if (ent.invulnerable || player.downed) return 1;

        const myStrength = PlayerBot.getStrength(ent);
        const enemyStrength = PlayerBot.getStrength(player);

        return Numeric.clamp(
            0.5 + (myStrength - enemyStrength) / (1 - enemyStrength),
            0, 1
        );
    }

    /**
     * - `0` = no threat
     * - `1` = immediate & deadly danger
     */
    getThreatDanger(threat?: GameplayEntity): number {
        if (threat === undefined) return 0;

        if (threat.isPlayer) {
            if (threat.dead || threat.disconnected) return 0;
            if (threat.downed) return 0.03;
            // the player themselves is not a threat, but downed = teammates

            return PlayerBot.getStrength(threat);
        }

        if (threat.isTFBuilding) {
            if (threat.tag !== TFBuildingType.Sentry) return 0;

            if (threat.dead || threat.disabled) return 0;

            if (threat.constructing) return 0.2; // imminent threat
            let level = threat.level;

            if (threat.isMini) return 0.3; // mini sentries are cute

            if (threat.upgrading) {
                level += 0.5;
                // an upgrading sentry may not be dangerous right now, but
                // the animation is short, and it's about to become a lot
                // more dangerous than it just was
            }

            return 0.4 + 0.3 * level;
            // 2/5 for a level 1 sentry, scale up to 1 for a level 3 sentry
        }

        return 0;
    }

    updateLookingForEnemies(): void {
        if (!this._lookingAroundForEnemies) return;

        const maxLookInterval = 1e3;

        const known = this.getVisionInterface().getPrimaryKnownThreat();

        if (known?.target !== undefined) {
            const target = known.target;

            if (known.isVisibleNow()) {
                // i see you!
                this.getBodyInterface().aimTowards(
                    target,
                    LookAtPriorityType.Critical,
                    1e3,
                    undefined,
                    "Aiming at a visible threat"
                );
                return;
            }

            // i know you're around here somewhere…
            if (this.isLosClearToTarget(target)) {
                const toThreat = Vec.sub(target.position, this.player.position);
                const threatRange = Vec.normalizeInPlace(toThreat);

                const error = threatRange * 0.5; // === sin(π / 6);
                const aimSpot = Vec.addInPlace(
                    Vec.create(randomFloat(-error, error), randomFloat(-error, error)),
                    target.position
                );
                this.getBodyInterface().aimTowards(
                    aimSpot,
                    LookAtPriorityType.Important,
                    1e3,
                    undefined,
                    "Turning around to find threat behind us"
                );
                return;
            }

            const myArea = this.player.lastNavArea;
            if (myArea !== undefined) {
                // look towards the last area we saw the threat in
                let closeArea: NavArea | undefined;
                let closeRangeSq = Infinity;
                const targetPos = target.position;

                for (const area of myArea.navMesh.collectAreasInRadius(this.player.position, 50)) {
                    const closestPt = area.getClosestPointOnArea(targetPos);

                    const rangeSq = Geometry.distanceSquared(closestPt, targetPos);
                    if (rangeSq < closeRangeSq) {
                        closeArea = area;
                        closeRangeSq = rangeSq;
                    }
                }

                if (closeArea !== undefined) {
                    const gazeSpot = Vec.create(0, 0);
                    // try not to look into walls lol
                    const vision = this.getVisionInterface();

                    for (let i = 0; i < 10; ++i) {
                        closeArea.getRandomPoint(gazeSpot);

                        if (vision.isLineOfSightClear(gazeSpot)) {
                            this.getBodyInterface().aimTowards(
                                gazeSpot,
                                LookAtPriorityType.Important,
                                maxLookInterval,
                                undefined,
                                "Looking toward potentially visible area near known—but—hidden threat"
                            );
                            return;
                        }
                    }

                    if (nbDebugVision) {
                        Logger.log(
                            `${this.game.now}: ${this.id} can't find LoS to known—but—hidden entity`
                        );
                    }
                } else if (nbDebugVision) {
                    Logger.log(
                        `${this.game.now}: ${this.id} no potential area for known—but—hidden entity`
                    );
                }
            }
        }
    }

    isImmediateThreat(threat: KnownEntity): boolean {
        const threatEnt = threat.target;

        if (
            threatEnt === undefined
            || (
                threatEnt.isPlayer
                && this.game.teamMode
                && this.getEntity().team === threatEnt.team
            )
            || threatEnt.dead
            || (threatEnt.isPlayer && threatEnt.downed)
            || !threat.isVisibleRecently()
            || !this.isLosClearToTarget(threatEnt)
        ) return false;

        const to = Vec.sub(this.getPosition(), threat.lastKnownPosition);
        const threatRange = Vec.normalizeInPlace(to);

        if (
            // very close—always dangerous
            threatRange <= 20
            // they're shooting at me!!!
            || this.isThreatFiringAtMe(threatEnt)
        ) {
            return true;
        }

        return false;
    }

    isThreatFiringAtMe(who: GameplayEntity): boolean {
        if (!this.isThreatAimingAtMe(who)) return false;

        if (who.isPlayer) {
            return who.attacking;
        }

        return who.tag === TFBuildingType.Sentry
            && (who as TFBuildingForType<TFBuildingType.Sentry>).specificData.state === TFSentryState.Attacking;
    }

    isThreatAimingAtMe(who: GameplayEntity, tolerance = 0.5): boolean {
        let rotation = who.rotation;
        if (who.isTFBuilding) {
            if (who.tag !== TFBuildingType.Sentry) return false;

            rotation += (who as TFBuildingForType<TFBuildingType.Sentry>).specificData.angle;
        }

        return Math.abs(rotation - Angle.betweenPoints(this.player.position, who.position)) < tolerance;
    }

    // #region ExtendedPlayerInput

    pressFireButton(duration = -1): void { this._fireButton.press(duration); }
    releaseFireButton(): void { this._fireButton.release(); }
    toggleFireButton(interval: number): void { this._fireButton.toggle(interval); }
    spamTapFireButton(interval: number): void { this._fireButton.spamTap(interval); }
    isFireButtonPressed(): boolean { return this._fireButton.isActiveRightNow(); }

    pressAltFireButton(duration = -1): void { this._altFireButton.press(duration); }
    releaseAltFireButton(): void { this._altFireButton.release(); }
    toggleAltFireButton(interval: number): void { this._altFireButton.toggle(interval); }
    spamTapAltFireButton(interval: number): void { this._altFireButton.spamTap(interval); }
    isAltFireButtonPressed(): boolean { return this._altFireButton.isActiveRightNow(); }

    pressInteractButton(duration = -1): void { this._interactButton.press(duration); }
    releaseInteractButton(): void { this._interactButton.release(); }
    toggleInteractButton(interval: number): void { this._interactButton.toggle(interval); }
    spamTapInteractButton(interval: number): void { this._interactButton.spamTap(interval); }
    isInteractButtonPressed(): boolean { return this._interactButton.isActiveRightNow(); }

    pressC4Button(duration = -1): void { this._c4Button.press(duration); }
    releaseC4Button(): void { this._c4Button.release(); }
    toggleC4Button(interval: number): void { this._c4Button.toggle(interval); }
    spamTapC4Button(interval: number): void { this._c4Button.spamTap(interval); }
    isC4ButtonPressed(): boolean { return this._c4Button.isActiveRightNow(); }

    pressReloadButton(duration = -1): void { this._reloadButton.press(duration); }
    releaseReloadButton(): void { this._reloadButton.release(); }
    toggleReloadButton(interval: number): void { this._reloadButton.toggle(interval); }
    spamTapReloadButton(interval: number): void { this._reloadButton.spamTap(interval); }
    isReloadButtonPressed(): boolean { return this._reloadButton.isActiveRightNow(); }

    pressUpButton(duration = -1): void { this._upButton.press(duration); }
    releaseUpButton(): void { this._upButton.release(); }
    toggleUpButton(interval: number): void { this._upButton.toggle(interval); }
    spamTapUpButton(interval: number): void { this._upButton.spamTap(interval); }
    overrideUpButton(duration?: number): void { this.releaseDownButton(); this.pressUpButton(duration); }
    isUpButtonPressed(): boolean { return this._upButton.isActiveRightNow(); }

    pressDownButton(duration = -1): void { this._downButton.press(duration); }
    releaseDownButton(): void { this._downButton.release(); }
    toggleDownButton(interval: number): void { this._downButton.toggle(interval); }
    spamTapDownButton(interval: number): void { this._downButton.spamTap(interval); }
    overrideDownButton(duration?: number): void { this.releaseUpButton(); this.pressDownButton(duration); }
    isDownButtonPressed(): boolean { return this._downButton.isActiveRightNow(); }

    pressLeftButton(duration = -1): void { this._leftButton.press(duration); }
    releaseLeftButton(): void { this._leftButton.release(); }
    toggleLeftButton(interval: number): void { this._leftButton.toggle(interval); }
    spamTapLeftButton(interval: number): void { this._leftButton.spamTap(interval); }
    overrideLeftButton(duration?: number): void { this.releaseRightButton(); this.pressLeftButton(duration); }
    isLeftButtonPressed(): boolean { return this._leftButton.isActiveRightNow(); }

    pressRightButton(duration = -1): void { this._rightButton.press(duration); }
    releaseRightButton(): void { this._rightButton.release(); }
    toggleRightButton(interval: number): void { this._rightButton.toggle(interval); }
    spamTapRightButton(interval: number): void { this._rightButton.spamTap(interval); }
    overrideRightButton(duration?: number): void { this.releaseLeftButton(); this.pressRightButton(duration); }
    isRightButtonPressed(): boolean { return this._rightButton.isActiveRightNow(); }

    // #endregion

    /**
     * @param force Decides what to do if the randomly-picked key(s) conflicts (aka is opposite) to a currently-pressed key.
     *              `true` overwrites, `false` cancels the keypress
     */
    pressRandomMovementKey(allowNoMovement = false, duration = -1, force = false): void {
        switch (random(0, allowNoMovement ? 8 : 7)) {
            case 0: {
                if (force || !this.isDownButtonPressed()) {
                    this.overrideUpButton(duration);
                }
                break;
            }
            case 1: {
                if (force || !this.isDownButtonPressed()) {
                    this.overrideUpButton(duration);
                }
                if (force || !this.isRightButtonPressed()) {
                    this.overrideLeftButton(duration);
                }
                break;
            }
            case 2: {
                if (force || !this.isRightButtonPressed()) {
                    this.overrideLeftButton(duration);
                }
                break;
            }
            case 3: {
                if (force || !this.isRightButtonPressed()) {
                    this.overrideLeftButton(duration);
                }
                if (force || !this.isUpButtonPressed()) {
                    this.overrideDownButton(duration);
                }
                break;
            }
            case 4: {
                if (force || !this.isUpButtonPressed()) {
                    this.overrideDownButton(duration);
                }
                break;
            }
            case 5: {
                if (force || !this.isLeftButtonPressed()) {
                    this.overrideRightButton(duration);
                }
                if (force || !this.isUpButtonPressed()) {
                    this.overrideDownButton(duration);
                }
                break;
            }
            case 6: {
                if (force || !this.isLeftButtonPressed()) {
                    this.overrideRightButton(duration);
                }
                break;
            }
            case 7: {
                if (force || !this.isLeftButtonPressed()) {
                    this.overrideRightButton(duration);
                }
                if (force || !this.isDownButtonPressed()) {
                    this.pressUpButton(duration);
                }
                break;
            }
            case 8:
            default: {
                break;
            }
        }
    }

    /**
     * {@link NavDirType.NumDirections} does nothing
     */
    moveInDirection(direction: NavDirType, duration = -1, force = false): void {
        if (direction === NavDirType.NumDirections) return;

        switch (direction) {
            case NavDirType.North: {
                if (force) {
                    this.overrideUpButton(duration);
                } else {
                    this.pressUpButton(duration);
                }
                break;
            }
            case NavDirType.East: {
                if (force) {
                    this.overrideRightButton(duration);
                } else {
                    this.pressRightButton(duration);
                }
                break;
            }
            case NavDirType.South: {
                if (force) {
                    this.overrideDownButton(duration);
                } else {
                    this.pressDownButton(duration);
                }
                break;
            }
            case NavDirType.West: {
                if (force) {
                    this.overrideLeftButton(duration);
                } else {
                    this.pressLeftButton(duration);
                }
                break;
            }
        }
    }

    override update(): void {
        let inputs = 0;

        if (this.beginUpdate()) {
            super.update();

            if (this._fireButton.isActive()) {
                this.inputs |= InputButtons.Fire;
            } else {
                this.inputs &= ~InputButtons.Fire;
            }

            if (this._altFireButton.isActive()) {
                this.inputs |= InputButtons.AltFire;
            } else {
                this.inputs &= ~InputButtons.AltFire;
            }

            if (this._interactButton.isActive()) {
                this.inputs |= InputButtons.Interact;
            } else {
                this.inputs &= ~InputButtons.Interact;
            }

            if (this._reloadButton.isActive()) {
                this.inputs |= InputButtons.Reload;
            } else {
                this.inputs &= ~InputButtons.Reload;
            }

            if (this._upButton.isActive()) {
                this.inputs |= InputButtons.Up;
            } else {
                this.inputs &= ~InputButtons.Up;
            }

            if (this._downButton.isActive()) {
                this.inputs |= InputButtons.Down;
            } else {
                this.inputs &= ~InputButtons.Down;
            }

            if (this._leftButton.isActive()) {
                this.inputs |= InputButtons.Left;
            } else {
                this.inputs &= ~InputButtons.Left;
            }

            if (this._rightButton.isActive()) {
                this.inputs |= InputButtons.Right;
            } else {
                this.inputs &= ~InputButtons.Right;
            }

            this.prevInputs = this.inputs;
            inputs = this.inputs;

            this.endUpdate();
        } else {
            this.getBodyInterface().update();

            inputs = this.prevInputs | this.inputs;
        }

        // translate inputs into the correct Player::
        // attributes
        // TODO support more actions through this api?
        const actions: Mutable<InputData["actions"]> = [];

        if ((inputs & InputButtons.Interact) !== 0) {
            actions.push({ type: InputActions.Interact });
        }

        if ((inputs & InputButtons.Reload) !== 0) {
            actions.push({ type: InputActions.Reload });
        }

        if ((inputs & InputButtons.C4) !== 0) {
            actions.push({ type: InputActions.ExplodeC4 });
        }

        this.player.processInputs(
            InputPacket.create({
                isMobile: false,
                movement: {
                    up: (inputs & InputButtons.Up) !== 0,
                    left: (inputs & InputButtons.Left) !== 0,
                    down: (inputs & InputButtons.Down) !== 0,
                    right: (inputs & InputButtons.Right) !== 0
                },
                attacking: (inputs & InputButtons.Fire) !== 0,
                attackingAlt: (inputs & InputButtons.AltFire) !== 0,
                turning: false,
                actions,
                pingSeq: 0
            })
        );
        this.inputs = 0;
    }

    isLosClearAlongSegment(from: Vector, target?: Vector | GameObject): boolean {
        if (target === undefined) return false;

        const targetIsObj = target instanceof BaseGameObject;
        const self = this.player;
        return !doesHitLine(
            this.game.grid,
            from,
            targetIsObj ? target.position : target,
            tfBlockBullets(undefined, false, true),
            self.layer,
            Layers.Adjacent
        );
    }

    isLosClearToTarget(target?: Vector | GameObject): boolean {
        if (target === undefined) return false;

        const targetIsObj = target instanceof BaseGameObject;
        const self = this.player;
        return !doesHitLine(
            this.game.grid,
            this.getBodyInterface().getEyePosition(),
            targetIsObj ? target.position : target,
            tfBlockBullets(undefined, false, true),
            self.layer,
            Layers.Adjacent
        );
    }

    override destroy(): void {
        super.destroy();

        this._attentionFocusEntity = undefined;
        for (const notice of this._delayedNotices) {
            // @ts-expect-error destructor
            notice.who = undefined;
        }
        this._delayedNotices.length = 0;
    }
}
