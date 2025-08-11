import { HealingItems, HealType, type HealingItemDefinition } from "@common/definitions/items/healingItems";
import type { PlayerBot } from "../bot";
import { QueryResult } from "../contextQuery";
import { Numeric } from "@common/utils/math";

const adrenalineItems = HealingItems.definitions.filter(def => def.healType === HealType.Adrenaline);

const maxRestoreAmount = adrenalineItems.reduce((acc, cur) => cur.restoreAmount > acc ? cur.restoreAmount : acc, 0);

/**
 * @param intent What's the intention behind our query? This helps decide what item to pick. The options are:
 * - `sustain`: Sustain adrenaline near maximum level (satisfy deficit)
 * - `speed`: Fastest available item
 * - `throughput`: Grants the highest adrenaline per unit time
 * - `count`: Item of which there is the most
 * @param allowOverflow If `false`, specifies that the choice should never cause adrenaline to be wasted
 */
export function getBestAdrenalineItem(
    target: PlayerBot,
    intent: "sustain" | "speed" | "throughput" | "count" = "sustain",
    allowOverflow = true
): HealingItemDefinition | undefined {
    const player = target.player;
    const deficit = player.maxAdrenaline - player.adrenaline;

    // already topped off
    if (deficit <= 0) return;

    // find the adrenaline item that would best fit our needs
    const items = player.inventory.items;

    const candidates: Array<{ readonly item: HealingItemDefinition, readonly overflow: number }> = [];

    for (const item of adrenalineItems) {
        if (
            items.hasItem(item.idString)
            && (allowOverflow || item.restoreAmount <= deficit)
        ) {
            candidates.push({ item, overflow: Numeric.max(0, item.restoreAmount - deficit) });
        }
    }

    // no candidates items? exit now
    if (candidates.length === 0) return;

    switch (intent) {
        case "sustain": {
            const shouldHurry = target.getIntentionInterface().shouldHurry(target) === QueryResult.Yes;

            // does there exist an item which could satisfy our deficit?
            if (deficit <= maxRestoreAmount) {
                return candidates
                    .sort(
                        ({ item: a, overflow: oa }, { item: b, overflow: ob }) => (
                            // if in a hurry, pick shorter use time; otherwise, pick by count
                            shouldHurry
                                ? (a.useTime - b.useTime)
                                : (items.getItem(b.idString) - items.getItem(a.idString))
                        ) || ( // tie-break with overflow preference
                            allowOverflow
                                ? oa - ob
                                : 0
                        )
                    )[0]?.item;
            }

            // getting here means none of the items we have/that exist are gonna be able to top us off
            // if we're not in a hurry, use the most 'efficient' item
            if (shouldHurry) return;

            return candidates
                .sort(
                    ({ item: a, overflow: oa }, { item: b, overflow: ob }) => (
                        (b.restoreAmount / b.useTime - a.restoreAmount / a.useTime) ||
                        (a.useTime - b.useTime) ||
                        (items.getItem(b.idString) - items.getItem(a.idString))
                    ) || (
                        allowOverflow
                            ? oa - ob
                            : 0
                    )
                )[0]?.item;
        }
        case "speed": {
            return candidates
                .sort(
                    ({ item: a, overflow: oa }, { item: b, overflow: ob }) => (
                        (a.useTime - b.useTime) ||
                        (items.getItem(b.idString) - items.getItem(a.idString)) ||
                        (b.restoreAmount / b.useTime - a.restoreAmount / a.useTime)
                    ) || (
                        allowOverflow
                            ? oa - ob
                            : 0
                    )
                )[0]?.item;
        }
        case "throughput": {
            return candidates
                .sort(
                    ({ item: a, overflow: oa }, { item: b, overflow: ob }) => (
                        (b.restoreAmount / b.useTime - a.restoreAmount / a.useTime) ||
                        (items.getItem(b.idString) - items.getItem(a.idString)) ||
                        (a.useTime - b.useTime)
                    ) || (
                        allowOverflow
                            ? oa - ob
                            : 0
                    )
                )[0]?.item;
        }
        case "count": {
            return candidates
                .sort(
                    ({ item: a, overflow: oa }, { item: b, overflow: ob }) => (
                        (items.getItem(b.idString) - items.getItem(a.idString)) ||
                        (a.useTime - b.useTime) ||
                        (b.restoreAmount / b.useTime - a.restoreAmount / a.useTime)
                    ) || (
                        allowOverflow
                            ? oa - ob
                            : 0
                    )
                )[0]?.item;
        }
    }
}
