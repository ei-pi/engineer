import { ObjectCategory } from "@common/constants";
import { Ammos } from "@common/definitions/items/ammos";
import { Armors } from "@common/definitions/items/armors";
import { Backpacks } from "@common/definitions/items/backpacks";
import { Guns, type GunDefinition } from "@common/definitions/items/guns";
import type { HealingItemDefinition } from "@common/definitions/items/healingItems";
import type { MeleeDefinition } from "@common/definitions/items/melees";
import type { ScopeDefinition } from "@common/definitions/items/scopes";
import { TFBuildings } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFTeleporterState } from "@common/definitions/tf/tfConstants";
import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import { DefinitionType, type ReferenceTo } from "@common/utils/objectDefinitions";
import { pickRandomInArray, randomFloat, randomRotation } from "@common/utils/random";
import type { TFTeamObj } from "@common/utils/tfTeam";
import type { Vector } from "@common/utils/vector";
import { Vec } from "@common/utils/vector";
import type { GunItem } from "../../../inventory/gunItem";
import { InventoryItemBase } from "../../../inventory/inventoryItem";
import type { GameMap } from "../../../map";
import type { ItemData } from "../../../objects/loot";
import type { Player } from "../../../objects/player";
import { TFBuilding, type TFBuildingForType } from "../../../objects/tfBuilding";
import type { GamePlugin } from "../../../pluginManager";

export function clampVector<V extends Vector>({ width, height }: GameMap, vector: V): V {
    vector.x = Numeric.clamp(vector.x, 0, width);
    vector.y = Numeric.clamp(vector.y, 0, height);
    return vector;
}

type TFBuildingSpawnOptions = {
    spawnRadiusMin?: number
    spawnRadiusMax?: number
    rotation?: number
    mini?: boolean
} & ({
    forceLevel?: undefined
    redeployTarget?: undefined
} | {
    forceLevel?: number
    redeployTarget?: number
} | {
    forceLevel?: undefined
    redeployTarget: number
});

const generateSpawner = <O extends object, const T extends TFBuildingType>(
    tfBuildingType: T,
    postprocess?: (building: TFBuildingForType<T>, options: TFBuildingSpawnOptions & Partial<O>) => void
) => {
    const clearance = TFBuildings.fromString(tfBuildingType).clearance;

    return (
        player: Player,
        opts: TFBuildingSpawnOptions & Partial<O> = {}
    ): TFBuildingForType<T> | undefined => {
        const {
            spawnRadiusMin,
            spawnRadiusMax,
            forceLevel,
            rotation,
            redeployTarget,
            mini
        } = opts;

        const pos = player.game.map.getRandomPosition(
            clearance,
            {
                getPosition: () => clampVector(
                    player.game.map,
                    Vec.add(
                        player.position,
                        Vec.fromPolar(
                            randomRotation(),
                            randomFloat(spawnRadiusMin ?? 0, spawnRadiusMax ?? 25)
                        )
                    )
                ),
                collidableObjects: {
                    [ObjectCategory.Obstacle]: true,
                    [ObjectCategory.TFBuilding]: true,
                    [ObjectCategory.Building]: false
                },
                layer: player.layer,
                ignoreClearings: true
            }
        );

        if (pos === undefined) {
            Logger.error(`Couldn't spawn engi building ${tfBuildingType} :<`);
        } else {
            const building = player.build(
                tfBuildingType,
                pos,
                rotation ?? randomRotation(),
                { mini, forceLevel }
            );

            if (building === undefined) return;
            if (redeployTarget !== undefined) {
                building.redeployData = {
                    level: redeployTarget,
                    health: building.health = building.definition.levels[redeployTarget].maxHealth
                };
            }
            postprocess?.(building, opts);

            return building;
        }
    };
};

export const spawnSentry = generateSpawner<{ readonly infiniteAmmo: boolean }, TFBuildingType.Sentry>(
    TFBuildingType.Sentry,
    (sentry, { infiniteAmmo, redeployTarget }) => {
        if (redeployTarget !== undefined) {
            sentry.ammo = sentry.definition.levels[redeployTarget].capacity;
            sentry.rockets = sentry.definition.levels[redeployTarget].rockets?.capacity ?? 0;
        }

        if (infiniteAmmo) {
            sentry.ammo = Infinity;
            sentry.rockets = Infinity;
        }
    }
);
export const spawnDispenser = generateSpawner<{ readonly startMetal: number }, TFBuildingType.Dispenser>(
    TFBuildingType.Dispenser,
    (dispenser, { startMetal }) => {
        if (startMetal !== undefined) { dispenser.specificData.metal = startMetal; }
    }
);
export const spawnTeleEntrance = generateSpawner(TFBuildingType.TeleEntrance);
export const spawnTeleExit = generateSpawner(TFBuildingType.TeleExit);

export function spawnTelePair(...args: Parameters<ReturnType<typeof generateSpawner<object, TFBuildingType>>>): [entrance: TFBuildingForType<TFBuildingType.TeleEntrance>, exit: TFBuildingForType<TFBuildingType.TeleExit>] | undefined {
    const entrance = spawnTeleEntrance(...args);
    if (entrance === undefined) return;

    const exit = spawnTeleExit(...args);
    if (exit === undefined) return;

    entrance.specificData.other = exit;
    exit.specificData.other = entrance;

    entrance.specificData.state = exit.specificData.state = TFTeleporterState.Active;

    return [entrance, exit];
};

export function assignToTeam<P extends Player>(player: P, tfTeam: TFTeamObj): P {
    player.tfTeam = tfTeam;
    if (player.team !== undefined) {
        player.team.tfTeam = tfTeam;
    }

    return player;
}

export function giveGun(
    player: Player,
    idString: ReferenceTo<GunDefinition>,
    options?: {
        preload?: boolean
        fillReserve?: number
        data?: ItemData<GunDefinition>
    }
): void {
    const primaryItem = player.inventory.getWeapon(player.inventory.appendWeapon(idString, options?.data)) as GunItem;
    const primaryDefinition = primaryItem.definition;

    if (options?.preload) {
        primaryItem.ammo = primaryDefinition.capacity;
    }

    const ammoType = primaryDefinition.ammoType;
    if (!Ammos.fromString(ammoType).ephemeral) {
        player.inventory.items.setItem(
            ammoType,
            (options?.fillReserve ?? 1) * player.inventory.backpack.maxCapacity[ammoType]
        );
    }
}

export function giveGunFromPool(
    player: Player,
    pool: ReadonlyArray<ReferenceTo<GunDefinition>>,
    options?: {
        preload?: boolean
        fillReserve?: number
        data?: ItemData<GunDefinition>
    }
): void {
    giveGun(player, pickRandomInArray(pool), options);
}

export function giveMelee(player: Player, idString: ReferenceTo<MeleeDefinition>): void {
    player.inventory.addOrReplaceWeapon(2, idString);
}

export function giveMeleeFromPool(player: Player, pool: ReadonlyArray<ReferenceTo<MeleeDefinition>>): void {
    giveMelee(player, pickRandomInArray(pool));
}

export function giveGear(player: Player, level: 1 | 2 | 3, maxBackpack = true): void {
    const prefix = { 1: "basic", 2: "regular", 3: "tactical" }[level];

    player.inventory.backpack = Backpacks.fromString(`${maxBackpack ? "tactical" : prefix}_pack`);
    player.inventory.vest = Armors.fromString(`${prefix}_vest`);
    player.inventory.helmet = Armors.fromString(`${prefix}_helmet`);
}

export function giveItem(player: Player, item: ReferenceTo<HealingItemDefinition | ScopeDefinition>, amount: number | "max" = "max"): void {
    if (amount === "max") {
        amount = player.inventory.backpack.maxCapacity[item] ?? 1;
    }

    player.inventory.items.setItem(item, amount);
}

export function giveStandardHealingItems(player: Player, amount: number | "max" = "max"): void {
    giveItem(player, "gauze", amount);
    giveItem(player, "medikit", amount);
    giveItem(player, "cola", amount);
    giveItem(player, "tablets", amount);
}

export function disableLootDrop(plugin: GamePlugin, allowedTypes = [DefinitionType.Gun, DefinitionType.Melee, DefinitionType.Throwable]): void {
    const playerDeathSpots: Array<[Vector, number]> = [];

    plugin.on("player_will_die", ({ player }) => {
        playerDeathSpots.push([player.position, plugin.game.now]);
    });

    plugin.on("loot_will_generate", ({ definition, position }, ev) => {
        if (allowedTypes.includes(definition.defType)) return;

        let spot: (typeof playerDeathSpots[number]) | undefined;
        if (spot = playerDeathSpots.find(s => Vec.equals(s[0], position))) {
            spot[1] = plugin.game.now;
            ev.cancel();
        }
    });

    setInterval(() => {
        const now = plugin.game.now;
        for (let i = 0; i < playerDeathSpots.length; ++i) {
            const [, lastUse] = playerDeathSpots[i];
            if (now - lastUse > 1e3) {
                playerDeathSpots.splice(i, 1);
                --i;
            }
        }
    }, 10e3);
}

export function preventSelfDamage(plugin: GamePlugin, tfTeam: TFTeamObj): void {
    plugin.on("player_will_piercing_damaged", ({ player, params: { source, weaponUsed } }, ev) => {
        if (player.tfTeam !== tfTeam) return;

        if (source === player) ev.cancel();
        if ((
            weaponUsed instanceof InventoryItemBase || weaponUsed instanceof TFBuilding ? weaponUsed : weaponUsed?.weapon
        )?.owner === player) ev.cancel();
    });
}

export const engiPrimaries = [
    "shotgun",
    "panic_attack",
    "frontier_justice",
    "rescue_ranger",
    "pomson_6000",
    "frontier_justice_aus",
    "widowmaker"
];

export const engiSecondaries = [
    "pistol",
    "wrangler",
    "short_circuit"
];

export const engiMelees = [
    "wrench",
    "jag",
    "eureka_effect",
    "southern_hospitality",
    "wrench_aus",
    "gunslinger"
];

export const noAirdropGuns = Guns.definitions.filter(v => !v.summonAirdrop).map(v => v.idString);

export const standardPrimaryPool = [
    ...engiPrimaries,
    "model_37",
    "m3k",
    "flues",
    "hp18",
    "vepr12",
    "m590m",
    "usas12",
    "dt11",
    "flare_gun",
    "mcx_spear",
    "stoner_63",
    "negev",
    "mg36",
    "sr25",
    "grenade_launcher"
];

export const standardSecondaryPool = [
    ...engiSecondaries,
    "g19",
    "cz75a",
    "deagle",
    "rsh12"
];

export const standardMelees = [
    ...engiMelees,
    "axtinguisher",
    "fists",
    "kbar",
    "disciplinary_action"
];

/* eslint-disable @stylistic/comma-dangle */
export const botFriendlyWeapons = [
    // ! pistols
    "g19", "cz75a", "m1895", "deagle", "rsh12", "mp5k",
    // ! smgs
    "saf200", "micro_uzi", "mp40", "vector", "pp19",
    // ! assault rifles
    "ak47", "mcx_spear", "m16a2", "aug", "arx160", "acr", "shak12",
    // ! lmgs
    "lewis_gun", "stoner_63", "mg5", "negev", "mg36", "pk61",
    // ! shotguns
    "m3k", "model_37", "hp18", "flues", "usas12",
    "vepr12", "dt11", "m590m", "mp153",
    // ! snipers
    "mosin_nagant", "tango_51", "cz600", "l115a1",
    "rgs",
    // ! dmrs
    "vks", "vss", "sr25", "mini14", "m1_garand",
    "model_89", "sks", "blr", "mk18",

    // ! misc
    // "radio",                 no airdrops
    // "seedshot",              explosives don't work well
    // "vaccinator",            cringe-ass gun
    // "firework_launcher",     launchers are sketch
    // "g17_scoped",            bots don't understand the speed boost
    // "death_ray",             just unfun to play against
    // "revitalizer",           bots don't understand the weapon gimmick and are perpetually defensive (when having)
    //                          or perpetually aggressive (when fighting)

    // ! tf weapons
    "shotgun",
    "panic_attack",
    "frontier_justice",
    "frontier_justice_aus",
    "rescue_ranger",
    // "widowmaker",            bots don't understand the weapon gimmick
    // "pomson_6000",           piece of shit gun
    "pistol",
    // "wrangler",              bots don't understand the weapon
    // "short_circuit",         bots don't understand the weapon
    "flare_gun",
    "crusaders_crossbow",
    // "cow_mangler",           launchers are sketch
    // "grenade_launcher"       bots don't understand this weapon
];
/* eslint-enable @stylistic/comma-dangle */
