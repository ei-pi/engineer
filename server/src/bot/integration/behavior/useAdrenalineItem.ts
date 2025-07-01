import { HealingItems, HealType, type HealingItemDefinition } from "@common/definitions/items/healingItems";
import { Action } from "../../core/action";
import type { PlayerBot } from "../playerBot";
import { QueryResult } from "../../core/contextQuery";

const adrenalineItems = HealingItems.definitions.filter(def => def.healType === HealType.Adrenaline);

const byAmount: Array<readonly [number, readonly HealingItemDefinition[]]> = (() => {
    //                          ^^^^^^           ^^^^^^^^^^^^^^^^^^^^^
    //                  adrenaline restored      items that can restore that
    const map = new Map<number, HealingItemDefinition[]>();
    for (const def of adrenalineItems) {
        let arr = map.get(def.restoreAmount);
        if (arr === undefined) {
            arr = [];
            map.set(def.restoreAmount, arr);
        }

        arr.push(def);
    }

    return [...map.entries()];
})();

export class UseAdrenalineItem extends Action<PlayerBot> {
    static getBestAdrenalineItem(target: PlayerBot): HealingItemDefinition | undefined {
        const player = target.getEntity();
        const deficit = player.maxAdrenaline - player.adrenaline;

        // already topped off
        if (deficit <= 0) return;

        // find the adrenaline item that would best fit our needs
        const items = player.inventory.items;

        // no adren items? exit now
        if (!adrenalineItems.some(a => items.hasItem(a.idString))) return;

        for (const [amount, candidates] of byAmount) {
            if (amount < deficit) {
                // doesn't restore enough
                continue;
            }

            const matches = candidates.filter(c => items.hasItem(c.idString));
            if (matches.length > 0) {
                // found a match
                // if we're in a hurry, pick the one with the shortest use time
                // if not, pick the one of which we have the most

                if (target.getIntentionInterface().shouldHurry(target) === QueryResult.Yes) {
                    return matches.sort((a, b) => a.useTime - b.useTime)[0];
                } else {
                    return matches.sort((a, b) => items.getItem(a.idString) - items.getItem(b.idString))[0];
                }
            }
        }

        // nothing? well that means none of the items are gonna be able to top us off…
        // if we're not in a hurry, might as well use something rather than nothing…
        if (target.getIntentionInterface().shouldHurry(target) === QueryResult.Yes) return;

        for (const [, candidates] of byAmount) {
            const matches = candidates.filter(c => items.hasItem(c.idString));
            if (matches.length > 0) {
                return matches.sort((a, b) => a.useTime - b.useTime)[0];
            }
        }
    }

    override getName(): string { return "UseAdrenalineItem"; }
}
