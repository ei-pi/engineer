import { DefinitionType, ObjectDefinitions, type ObjectDefinition } from "../utils/objectDefinitions";

interface BaseStatusFXDefinition extends ObjectDefinition {
    readonly defType: DefinitionType.StatusFX
}

/**
 * As the name implies, loosens numeric literal type (e.g. 1.2) to be `number`
 */
type LoosenNumerics<T> = T extends object
    ? {
        [K in keyof T]: LoosenNumerics<T[K]>
    }
    : (
        T extends number
            ? number extends T
                ? T
                : number
            : T
    );

export type StatusFXDefinition = LoosenNumerics<typeof statusFxs[number]> & BaseStatusFXDefinition;

export const enum StatusFXIds {
    TFCritBoosted = "tf_crit_boosted",
    TFRevengeCrits = "tf_revenge_crits",
    TFMiniCritBoosted = "tf_mini_crit_boosted",
    TFMarkedForDeath = "tf_marked_for_death",
    TFBleeding = "tf_bleeding",
    TFOnFire = "tf_on_fire",
    TFSpeedBoost = "tf_speed_boost"
}

export interface TFDamageConds {
    readonly tfCrit: boolean
    readonly tfMiniCrit: boolean
}

const statusFxs = [
    {
        idString: StatusFXIds.TFCritBoosted,
        name: "Crits",
        defType: DefinitionType.StatusFX,
        damageMod: 3
    },
    {
        // alias for crit-boosted, allows frontier justice to co-exist with regular crit boost
        // if you want to crit-boost someone, use the above
        idString: StatusFXIds.TFRevengeCrits,
        name: "Crits",
        defType: DefinitionType.StatusFX
    },
    {
        idString: StatusFXIds.TFMiniCritBoosted,
        name: "Minicrits",
        defType: DefinitionType.StatusFX,
        damageMod: 1.35
    },
    {
        idString: StatusFXIds.TFMarkedForDeath,
        name: "Marked for Death",
        defType: DefinitionType.StatusFX
    },
    {
        idString: StatusFXIds.TFBleeding,
        name: "Bleeding",
        defType: DefinitionType.StatusFX,
        damage: 4,
        updateInterval: 500 // ms
    },
    {
        idString: StatusFXIds.TFOnFire,
        name: "On Fire",
        defType: DefinitionType.StatusFX,
        damage: 4,
        updateInterval: 500 // ms
    },
    {
        idString: StatusFXIds.TFSpeedBoost,
        name: "Speed Boost",
        defType: DefinitionType.StatusFX,
        speedBoost: 1.4 // multiplier
    }
] as const satisfies ReadonlyArray<BaseStatusFXDefinition & Record<string, unknown>>;

export const StatusFXs = new ObjectDefinitions<StatusFXDefinition>(statusFxs);
export const StatusFXData = StatusFXs.idStringToDef as { [K in StatusFXIds]: Extract<StatusFXDefinition, { idString: K }> };
