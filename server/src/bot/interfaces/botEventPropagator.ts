import type { Vector } from "@common/utils/vector";
import type { MoveToFailureReason, Path } from "@nav/path/path";
import type { InventoryItem } from "../../inventory/inventory";
import type { NavArea } from "../../navigation/navArea";
import type { DamageParams } from "../../objects/gameObject";
import type { Loot } from "../../objects/loot";
import type { Player } from "../../objects/player";
import type { GameplayEntity } from "../knownEntity";

export interface PlayerDamageEvent {
    readonly player: Player
    readonly params: DamageParams
}

export interface PlayerDeathEvent {
    readonly player: Player
    readonly params: Omit<DamageParams, "amount">
}

/**
 * Use this interface if your class can't extend `BotEventPropagator` (due to it
 * already extending it). In this scenario, you can use composition to forward
 * the methods. Yes, I know it's cringe. Multiple inheritance when™.
 */
export interface EventPropagator {
    firstContainedResponder(): EventPropagator | undefined
    nextContainedResponder(current: EventPropagator): EventPropagator | undefined

    //
    // Events. All events must be 'extended' by calling the derived class explicitly to ensure propagation.
    // Each event must implement its propagation in this interface class.
    //

    /**
     * Invoked when a bot reaches the end of the given {@link Path}
     */
    onMoveToSuccess(path: Path): void
    /**
     * Invoked when a bot fails to reach the end of the given {@link Path}
     */
    onMoveToFailure(path: Path, reason: MoveToFailureReason): void
    /**
     * Invoked when bot becomes stuck while trying to move
     */
    onStuck(): void
    /**
     * Invoked when a previously stuck bot becomes un-stuck and can again move
     */
    onUnStuck(): void

    /**
     * When bot starts to burn
     */
    onIgnite(): void
    /**
     * When bot is damaged by something
     */
    onInjured(info: PlayerDamageEvent): void
    /**
     * When the bot's health reaches zero
     */
    onKilled(info: PlayerDeathEvent): void
    /**
     * When someone else dies
     */
    onOtherKilled(victim: Player, info: PlayerDeathEvent): void

    /**
     * When subject initially enters bot's visual awareness
     */
    onSight(subject: GameplayEntity): void
    /**
     * When subject leaves enters bot's visual awareness
     */
    onLostSight(subject: GameplayEntity): void

    /**
     * When someone fires a weapon
     */
    onWeaponFired(whoFired: Player, weapon: InventoryItem): void

    /**
     * When bot enters a new navigation area
     */
    onNavAreaChanged(newArea?: NavArea, oldArea?: NavArea): void

    /**
     * When something is added to our inventory
     */
    onPickUp(item: Loot): void
    /**
     * When something is removed from our inventory
     */
    onDrop(item: Loot): void

    /**
     * Attack the given entity
     */
    onCommandAttack(victim: GameplayEntity): void
    /**
     * Move to within range of the given position
     */
    onCommandApproach(pos: Vector, range?: number): void
    /**
     * Retreat from the threat at least range units away (0 == infinite)
     */
    onCommandRetreat(threat: GameplayEntity, range?: number): void
    /**
     * Pause for the given duration (0 == forever)
     */
    onCommandPause(duration?: number): void
    /**
     * Resume after a pause
     */
    onCommandResume(): void

    /**
     * For debugging: respond to an arbitrary string representing a generalized command
     */
    onCommandString(command: string): void

    /**
     * Destructor
     */
    destroy(): void
}

/**
 * Minimalist implementation of {@link EventPropagator} that handles propagation
 */
export class BotEventPropagator implements EventPropagator {
    firstContainedResponder(): EventPropagator | undefined { return undefined; }
    nextContainedResponder(current: EventPropagator): EventPropagator | undefined { return undefined; }

    // what the hell
    declare ["onMoveToSuccess"]: (path: Path) => void;
    declare ["onMoveToFailure"]: (path: Path, reason: MoveToFailureReason) => void;
    declare ["onStuck"]: () => void;
    declare ["onUnStuck"]: () => void;
    declare ["onIgnite"]: () => void;
    declare ["onInjured"]: (info: PlayerDamageEvent) => void;
    declare ["onKilled"]: (info: PlayerDeathEvent) => void;
    declare ["onOtherKilled"]: (victim: Player, info: PlayerDeathEvent) => void;
    declare ["onSight"]: (subject: GameplayEntity) => void;
    declare ["onLostSight"]: (subject: GameplayEntity) => void;
    declare ["onWeaponFired"]: (whoFired: Player, weapon: InventoryItem) => void;
    declare ["onNavAreaChanged"]: (newArea?: NavArea, oldArea?: NavArea) => void;
    declare ["onPickUp"]: (item: Loot) => void;
    declare ["onDrop"]: (item: Loot) => void;
    declare ["onCommandAttack"]: (victim: GameplayEntity) => void;
    declare ["onCommandApproach"]: (pos: Vector, range?: number) => void;
    declare ["onCommandRetreat"]: (threat: GameplayEntity, range?: number) => void;
    declare ["onCommandPause"]: (duration?: number) => void;
    declare ["onCommandResume"]: () => void;
    declare ["onCommandString"]: (command: string) => void;

    destroy(): void {
        /* does nothing by default */
    }
}

// no macros? fine, we'll do this instead.

// get names of event functions
type EventNames = {
    [K in keyof EventPropagator]: K extends `on${string}`
        // variance says hello
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ? EventPropagator[K] extends (...args: any[]) => any
            ? K
            : never
        : never
}[keyof EventPropagator];

const createEventPropagator = <K extends EventNames>(eventName: K) =>
    function(this: BotEventPropagator, ...args: Parameters<BotEventPropagator[K]>): void {
        for (let sub = this.firstContainedResponder(); sub !== undefined; sub = this.nextContainedResponder(sub)) {
            // @ts-expect-error what's your deal lol
            sub[eventName](...args);
        }
    };

/**
 * Convenience function to implement {@link EventPropagator} onto a class. The implementation for each method is as
 * follows:
 *
 * 1. Let `n` be the first responder (as returned by {@link EventPropagator.firstContainedResponder})
 * 2. If `n` is undefined, exit
 * 3. Dispatch the event to that responder
 * 4. Make `n` be the next responder (as returned by {@link EventPropagator.nextContainedResponder})
 * 5. Return to step 2
 *
 * @param target The class object to implement the interface on
 */
export function implementEventPropagator<T extends EventPropagator>(target: { prototype: T }): void {
    target.prototype.onMoveToSuccess = createEventPropagator("onMoveToSuccess");
    target.prototype.onMoveToFailure = createEventPropagator("onMoveToFailure");
    target.prototype.onStuck = createEventPropagator("onStuck");
    target.prototype.onUnStuck = createEventPropagator("onUnStuck");
    target.prototype.onIgnite = createEventPropagator("onIgnite");
    target.prototype.onInjured = createEventPropagator("onInjured");
    target.prototype.onKilled = createEventPropagator("onKilled");
    target.prototype.onOtherKilled = createEventPropagator("onOtherKilled");
    target.prototype.onSight = createEventPropagator("onSight");
    target.prototype.onLostSight = createEventPropagator("onLostSight");
    target.prototype.onWeaponFired = createEventPropagator("onWeaponFired");
    target.prototype.onNavAreaChanged = createEventPropagator("onNavAreaChanged");
    target.prototype.onPickUp = createEventPropagator("onPickUp");
    target.prototype.onDrop = createEventPropagator("onDrop");
    target.prototype.onCommandAttack = createEventPropagator("onCommandAttack");
    target.prototype.onCommandApproach = createEventPropagator("onCommandApproach");
    target.prototype.onCommandRetreat = createEventPropagator("onCommandRetreat");
    target.prototype.onCommandPause = createEventPropagator("onCommandPause");
    target.prototype.onCommandResume = createEventPropagator("onCommandResume");
    target.prototype.onCommandString = createEventPropagator("onCommandString");
}

implementEventPropagator(BotEventPropagator);
