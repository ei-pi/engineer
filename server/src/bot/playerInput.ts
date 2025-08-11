import type { InputActions } from "@common/constants";
import type { EmoteDefinition } from "@common/definitions/emotes";
import type { HealingItemDefinition } from "@common/definitions/items/healingItems";
import type { ScopeDefinition } from "@common/definitions/items/scopes";
import type { PlayerPing } from "@common/definitions/mapPings";
import type { TFBuildingDefinition } from "@common/definitions/tf/tfBuildings";
import type { InputAction } from "@common/packets/inputPacket";
import type { Vector } from "@common/utils/vector";
import type { Game } from "../game";
import { CountdownTimer } from "./util/countdownTimer";

export const isSimplePlayerInput: unique symbol = Symbol("SimplePlayerInput");
export const isExtendedPlayerInput: unique symbol = Symbol("ExtendedPlayerInput");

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

    /**
     * Start using the given item
     * @param item The item to use
     */
    useHealingItem(item: HealingItemDefinition): void

    /**
     * Sets the current scope
     * @param scope The scope to switch to
     */
    setScope(scope: ScopeDefinition): void

    /**
     * Send the given emote
     * @param emote The emote to send
     */
    emote(emote: EmoteDefinition): void

    /**
     * Drop the given item from the inventory
     * @param item The item to drop
     */
    dropItem(item: (InputAction & { type: InputActions.DropItem })["item"]): void

    /**
     * Send a map ping of the given type at the given position
     * @param type  The type of ping
     * @param where Where to send it
     */
    sendPing(type: PlayerPing, where: Vector): void

    /**
     * Take out the construction PDA
     */
    tfDeployBuildPDA(): void
    /**
     * Take out the destruction PDA
     */
    tfDeployDestroyPDA(): void

    /**
     * Prepare the construction of the given building
     * @param target The building to construct
     */
    tfStartConstruct(target: TFBuildingDefinition): void
    /**
     * Destroy the given building
     * @param target The building to destroy
     */
    tfDestruct(target: TFBuildingDefinition): void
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

export const enum InputButtons {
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

/**
 * Utility class to help in implementing {@link SimplePlayerInput}. Wraps a
 * singular input, providing all the methods needed to manage and query its state.
 *
 * A class wishing to implement {@link SimplePlayerInput} can then implement the
 * interface's methods by forwarding the calls to this class' corresponding methods
 */
export class SimpleInputWrapper {
    protected _active = false;
    isActiveRightNow(): boolean { return this._active; }
    isActive(): boolean {
        const cur = this._active;

        if (
            this._countdown.hasStarted()
            && this._countdown.isElapsed()
        ) {
            this._active = false;
        }

        return cur;
    }

    protected readonly _countdown: CountdownTimer;

    constructor(game: Game) {
        this._countdown = new CountdownTimer(game);
        this._countdown.invalidate();
    }

    press(duration = -1): void {
        this._active = true;
        this._countdown.start(duration);
    }

    release(): void {
        this._active = false;
        this._countdown.invalidate();
    }
}

/**
 * Utility class to help in implementing {@link ExtendedPlayerInput}. Wraps a
 * singular input, providing all the methods needed to manage and query its state.
 *
 * A class wishing to implement {@link ExtendedPlayerInput} can then implement the
 * interface's methods by forwarding the calls to this class' corresponding methods
 */
export class ExtendedInputWrapper extends SimpleInputWrapper {
    override isActive(): boolean {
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

    protected toggling = false;
    protected readonly _repeater: CountdownTimer;

    constructor(game: Game) {
        super(game);
        this._repeater = new CountdownTimer(game);
        this._repeater.invalidate();
    }

    press(duration = -1): void {
        super.press(duration);
        this._repeater.invalidate();
    }

    release(): void {
        super.release();
        this._repeater.invalidate();
    }

    toggle(interval: number): void {
        if (this._repeater.hasStarted() && this.toggling) return;

        this._active = !this._active;
        this.toggling = true;
        this._countdown.invalidate();
        this._repeater.start(interval);
    }

    spamTap(interval: number): void {
        if (this._repeater.hasStarted() && !this.toggling) return;

        this._active = true;
        this.toggling = false;
        this._countdown.invalidate();
        this._repeater.start(interval);
    }
}
