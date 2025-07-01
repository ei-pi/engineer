// basically a more refined version of the event api used for plugins

import type { Vector } from "@common/utils/vector";
import type { InventoryItem } from "../../../inventory/inventory";
import type { DamageParams } from "../../../objects/gameObject";
import type { Loot } from "../../../objects/loot";
import type { Player } from "../../../objects/player";
import type { GameplayEntity } from "../knownEntity";

interface EventDescriptor<
    Data extends object,
    Cancellable extends boolean | undefined
> {
    readonly cancellable: Cancellable
    readonly args: Data // DOES NOT EXIST FOR REAL
    // only used to relay type info
};

function makeEvent<Data extends object>() {
    return <Cancellable extends boolean | undefined = false>(
        ...[cancellable]: Cancellable extends true ? [Cancellable] : []
    ): EventDescriptor<Data, Cancellable> => {
        return {
            get cancellable(): Cancellable { return cancellable as Cancellable; }
        } as EventDescriptor<Data, Cancellable>;
    };
}

export type EventTypes = keyof typeof CommonEventMap;

export type ArgsFor<Key extends string> = Key extends EventTypes ? CommonEventMap[Key]["args"] : unknown;
export type EventData<Key extends string> = {
    /**
     * Prevents any listener after this one from executing
     */
    // you're actually so stupid
    // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
    stopImmediatePropagation(this: void): void
    readonly data: object extends ArgsFor<Key> ? never : ArgsFor<Key>
} & (
    Key extends keyof CommonEventMap
        ? CommonEventMap[Key]["cancellable"] extends true
            ? {
                /**
                 * Marks the event as "to be cancelled", meaning that side-effects related to
                 * this event should not occur. Check each event's documentation for what exactly
                 * cancelling an event entails
                 */
                // sod off
                // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
                cancel(this: void): void
                /**
                 * Whether this event has been cancelled. This value is accurate as of the start
                 * of the callback
                 */
                readonly isCancelled: boolean
            }
            : object
        : object

);

export type EventHandler<Ev extends string> = (event: EventData<Ev>) => void;

export interface ContactEvent {
    readonly other: GameplayEntity
}

export interface PlayerDamageEvent {
    readonly player: Player
    readonly params: DamageParams
}

export interface PlayerDeathEvent {
    readonly player: Player
    readonly params: Omit<DamageParams, "amount">
}

export interface WeaponFiredEvent {
    readonly whoFired: Player
    readonly weapon: InventoryItem
}

export interface PickupEvent {
    readonly item: Loot
    readonly giver?: Player
}

export type CommandApproachEvent = {
    readonly pos: Vector
    readonly range: number
} | GameplayEntity;

export interface CommandRetreatEvent {
    readonly threat: GameplayEntity
    readonly range: number
}

export interface CommandPauseEvent {
    readonly duration: number
}

export const CommonEventMap = {
    contact: makeEvent<ContactEvent>()(),
    stuck: makeEvent()(),
    unstuck: makeEvent()(),
    ignite: makeEvent()(),
    injured: makeEvent<PlayerDamageEvent>()(),
    killed: makeEvent<PlayerDeathEvent>()(),
    killedOther: makeEvent<PlayerDeathEvent>()(),
    sight: makeEvent<GameplayEntity>()(),
    lostSight: makeEvent<GameplayEntity>()(),
    weaponFired: makeEvent<WeaponFiredEvent>()(),
    pickup: makeEvent<PickupEvent>()(),
    drop: makeEvent<Loot>()(),

    commandAttack: makeEvent<GameplayEntity>()(),
    commandApproach: makeEvent<CommandApproachEvent>()(),
    commandRetreat: makeEvent<CommandRetreatEvent>()(),
    commandPause: makeEvent<CommandPauseEvent>()(),
    commandResume: makeEvent()()
};
export type CommonEventMap = typeof CommonEventMap;
export type CommonEventKeys = keyof CommonEventMap;
