import { ObjectCategory } from "@common/constants";
import { Ammos } from "@common/definitions/items/ammos";
import { Armors } from "@common/definitions/items/armors";
import { Backpacks } from "@common/definitions/items/backpacks";
import { Guns, type GunDefinition } from "@common/definitions/items/guns";
import type { MeleeDefinition } from "@common/definitions/items/melees";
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
import type { Player } from "../../../objects/player";
import { TFBuilding, type TFBuildingForType } from "../../../objects/tfBuilding";
import type { GamePlugin } from "../../../pluginManager";
import type { HealingItemDefinition } from "@common/definitions/items/healingItems";
import type { ScopeDefinition } from "@common/definitions/items/scopes";

export function clampVector<V extends Vector>({ width, height }: GameMap, vector: V): V {
    vector.x = Numeric.clamp(vector.x, 0, width);
    vector.y = Numeric.clamp(vector.y, 0, height);
    return vector;
}

type TFBuildingSpawnOptions = {
    spawnRadiusMin?: number
    spawnRadiusMax?: number
    forceLevel?: number
    rotation?: number
    mini?: boolean
};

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
            postprocess?.(building, opts);

            return building;
        }
    };
};

export const spawnSentry = generateSpawner<{ readonly infiniteAmmo: boolean }, TFBuildingType.Sentry>(
    TFBuildingType.Sentry,
    (sentry, { infiniteAmmo }) => {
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

export function spawnTelePair(...args: Parameters<ReturnType<typeof generateSpawner>>): [entrance: TFBuildingForType<TFBuildingType.TeleEntrance>, exit: TFBuildingForType<TFBuildingType.TeleExit>] | undefined {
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
    }
): void {
    const primaryItem = player.inventory.getWeapon(player.inventory.appendWeapon(idString)) as GunItem;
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
