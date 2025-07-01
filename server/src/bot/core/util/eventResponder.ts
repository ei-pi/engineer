import { removeFrom } from "@common/utils/misc";
import { type ArgsFor, type EventData, type EventHandler } from "./commonEvents";

/**
 * Use this interface if your class can't extend `BotEventResponder` (due to it
 * already extending it). In this scenario., you can use composition to forward
 * the 4 methods
 *
 * ```ts
 * class Base {
 *   // stuff
 * }
 *
 * class Child extends Base implements EventResponder {
 *   private readonly eventResponder = new BotEventResponder();
 *
 *   addEventListener<K extends string>(
 *       event: K,
 *       listener: EventHandler<K>
 *   ): void {
 *     return this.eventResponder.addEventListener(event, listener);
 *   }
 *
 *   removeEventListener<K extends string>(
 *       event: K,
 *       listener?: EventHandler<K>
 *   ): void {
 *     return this.eventResponder.removeEventListener(event, listener);
 *   }
 *
 *   dispatchEvent<K extends string>(
 *       event: K,
 *       ...[data]: object extends ArgsFor<K> ? [] : [ArgsFor<K>]
 *   ): boolean {
 *     return this.eventResponder.dispatchEvent(event, data);
 *   }
 *
 *    destroy(): void {
 *      this.eventResponder.destroy();
 *      // destructor logic for Child
 *    }
 * }
 * ```
 */
export interface EventResponder {
    addEventListener<K extends string>(
        event: K,
        listener: EventHandler<K>
    ): void

    removeEventListener<K extends string>(
        event: K,
        listener?: EventHandler<K>
    ): void

    dispatchEvent<K extends string>(
        event: K,
        ...[data]: object extends ArgsFor<K> ? [] : [ArgsFor<K>]
    ): boolean

    destroy(): void
}

interface ListenerMap extends Map<string, Array<EventHandler<string>> | undefined> {
    get<K extends string>(key: K): Array<EventHandler<K>> | undefined
    set<K extends string>(key: K, value?: Array<EventHandler<K>>): this
}

export class BotEventResponder implements EventResponder {
    protected readonly eventHandlers = new Map() as ListenerMap;

    addEventListener<K extends string>(event: K, listener: EventHandler<K>): void {
        let list = this.eventHandlers.get(event);
        if (list === undefined) {
            list = [];
            this.eventHandlers.set(event, list);
        }

        list.push(listener);
    }

    removeEventListener<K extends string>(event: K, listener?: EventHandler<K>): void {
        const list = this.eventHandlers.get(event);
        if (list === undefined) return;

        if (listener === undefined) {
            list.length = 0;
            this.eventHandlers.set(event, undefined);
            return;
        }

        removeFrom(list, listener);
    }

    dispatchEvent<K extends string>(event: K, ...[data]: object extends ArgsFor<K> ? [] : [ArgsFor<K>]): boolean {
        const list = this.eventHandlers.get(event);
        if (list === undefined) return false;

        let isCancelled = false;
        let stopDispatch = false;

        const eventObj = {
            stopImmediatePropagation() { stopDispatch = true; },
            cancel() { isCancelled = true; },
            get isCancelled(): boolean { return isCancelled; },

            data
        } as unknown as EventData<K>;

        for (const listener of list) {
            listener(eventObj);
            if (stopDispatch) break;
        }

        return isCancelled;
    }

    destroy(): void {
        for (const [, handlerList] of this.eventHandlers) {
            if (handlerList === undefined) continue;

            handlerList.length = 0;
        }

        this.eventHandlers.clear();
    }
}
