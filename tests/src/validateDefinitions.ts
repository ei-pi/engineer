import { FireMode, FlyoverPref, GameConstants, Layers, MapObjectSpawnMode, RotationMode, ZIndexes } from "@common/constants";
import { Badges } from "@common/definitions/badges";
import { Buildings, type BuildingImageDefinition } from "@common/definitions/buildings";
import { Bullets } from "@common/definitions/bullets";
import { Decals } from "@common/definitions/decals";
import { Emotes } from "@common/definitions/emotes";
import { Explosions } from "@common/definitions/explosions";
import { Ammos } from "@common/definitions/items/ammos";
import { Armors, ArmorType } from "@common/definitions/items/armors";
import { Backpacks } from "@common/definitions/items/backpacks";
import { Guns, type DualGunNarrowing, type SingleGunNarrowing } from "@common/definitions/items/guns";
import { HealingItems } from "@common/definitions/items/healingItems";
import { Melees } from "@common/definitions/items/melees";
import { Perks } from "@common/definitions/items/perks";
import { DEFAULT_SCOPE, Scopes } from "@common/definitions/items/scopes";
import { Skins } from "@common/definitions/items/skins";
import { Throwables } from "@common/definitions/items/throwables";
import { Loots } from "@common/definitions/loots";
import { MapPings } from "@common/definitions/mapPings";
import { Modes, type ModeName } from "@common/definitions/modes";
import { Obstacles } from "@common/definitions/obstacles";
import { SyncedParticles } from "@common/definitions/syncedParticles";
import { HitboxType, RectangleHitbox } from "@common/utils/hitbox";
import { ColorStyles, FontStyles, styleText } from "@common/utils/logging";
import { isArray } from "@common/utils/misc";
import { ItemVisibility, NullString, type ItemDefinition } from "@common/utils/objectDefinitions";
import { FloorTypes } from "@common/utils/terrain";
import { Vec, type Vector } from "@common/utils/vector";
import { Config as ClientConfig } from "../../client/src/scripts/config";
import { Config, GasMode, Config as ServerConfig, type MapWithParams } from "../../server/src/config";
import { GAME_SPAWN_WINDOW, GasStages } from "../../server/src/data/gasStages";
import { LootTables } from "../../server/src/data/lootTables";
import { Maps, SpawnMode, type MapName, type RiverDefinition } from "../../server/src/data/maps";
import type { WeightedItem } from "../../server/src/utils/lootHelpers";
import { findDupes, logger, safeString, tester, validators } from "./validationUtils";

const testStart = Date.now();

logger.log("START");
logger.indent("Validating gas stages", () => {
    tester.assertIsPositiveReal({
        value: GAME_SPAWN_WINDOW,
        errorPath: "GAME_SPAWN_WINDOW"
    });

    tester.runTestOnArray(
        GasStages,
        (stage, errorPath) => {
            tester.assertIsPositiveReal({
                obj: stage,
                field: "duration",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: stage,
                field: "oldRadius",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: stage,
                field: "newRadius",
                baseErrorPath: errorPath
            });

            tester.assertIsRealNumber({
                obj: stage,
                field: "dps",
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: stage,
                field: "summonAirdrop",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (stage.scaleDamageFactor !== undefined) {
                tester.assertIsPositiveReal({
                    obj: stage,
                    field: "scaleDamageFactor",
                    baseErrorPath: errorPath
                });
            }

            tester.assertValidOrNPV({
                obj: stage,
                field: "scaleDamageFactor",
                defaultValue: 0,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsPositiveReal({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: stage,
                field: "finalStage",
                defaultValue: false,
                baseErrorPath: errorPath
            });
        },
        "gas stages"
    );
});

logger.indent("Validating loot tables", () => {
    const normalMode = "normal";
    const normalTable = LootTables[normalMode];

    const errorPath0 = tester.createPath("loot tables");
    tester.assert(
        normalTable !== undefined,
        "Normal mode loot table missing",
        errorPath0
    );

    logger.indent("Verifying table presence", () => {
        tester.runTestOnArray(
            Object.keys(Modes) as readonly ModeName[],
            (mode, errorPath) => {
                tester.assertWarn(
                    !(mode in LootTables),
                    `Table for mode '${mode}' is missing (you can define it as an empty object to silence this warning)`,
                    errorPath
                );
            },
            errorPath0
        );
    });

    for (const [mode, entries] of Object.entries(LootTables)) {
        logger.indent(`Validating tables of mode '${mode}'`, () => {
            const errorPath = tester.createPath(errorPath0, `mode '${mode}'`);

            for (const [name, lootData] of Object.entries(entries)) {
                const errorPath2 = tester.createPath(errorPath, `table '${name}'`);

                if (mode !== normalMode) {
                    tester.assert(
                        name in normalTable,
                        `Table '${name}' does not override any existing normal mode table`,
                        errorPath2
                    );
                }

                logger.indent(`Validating table '${name}'`, () => {
                    const isSimple = isArray(lootData);
                    if (!isSimple) {
                        logger.indent("Validating min/max", () => {
                            validators.numericInterval(
                                errorPath2,
                                lootData,
                                {
                                    globalMin: { value: 0, include: true },
                                    globalMax: { value: Infinity, include: true },
                                    allowDegenerateIntervals: true
                                }
                            );
                        });

                        tester.assertNoPointlessValue({
                            obj: lootData,
                            field: "noDuplicates",
                            defaultValue: false,
                            baseErrorPath: errorPath2
                        });
                    }

                    logger.indent("Validating drop declaration", () => {
                        const errorPath3 = tester.createPath(errorPath2, "drop declaration");

                        if (isSimple) {
                            if (isArray(lootData[0])) {
                                tester.runTestOnArray(
                                    lootData as ReadonlyArray<readonly WeightedItem[]>,
                                    (group, errPath) => {
                                        validators.weightedItemList(errPath, group);
                                    },
                                    errorPath3
                                );
                            } else {
                                validators.weightedItemList(errorPath3, lootData as readonly WeightedItem[]);
                            }
                        } else {
                            tester.runTestOnArray(
                                lootData.loot,
                                (entry, errorPath) => {
                                    validators.weightedItem(errorPath, entry);
                                },
                                errorPath3
                            );
                        }
                    });
                });
            }
        });
    }
});

logger.indent("Validating map definitions", () => {
    for (const [name, definition] of Object.entries(Maps)) {
        logger.indent(`Validating map '${name}'`, () => {
            const errorPath = tester.createPath("maps", `map '${name}'`);

            const dimLimit = 2 ** 16 - 1;
            //                    ^^ mapPacket uses 16 bits for dimensions

            tester.assertIntAndInBounds({
                obj: definition,
                field: "width",
                min: 0,
                max: dimLimit,
                includeMin: true,
                baseErrorPath: errorPath
            });

            tester.assertIntAndInBounds({
                obj: definition,
                field: "height",
                min: 0,
                max: dimLimit,
                includeMin: true,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "mode",
                defaultValue: "normal" satisfies ModeName,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertReferenceExistsObject({
                        value,
                        collection: Modes,
                        collectionName: "Modes",
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            const spawn = definition.spawn;
            if (spawn !== undefined) {
                logger.indent("Validating spawn", () => {
                    validators.spawnMode(errorPath, spawn, definition);
                });
            }

            tester.assertIntAndInBounds({
                obj: definition,
                field: "oceanSize",
                min: 0,
                max: dimLimit,
                includeMin: true,
                baseErrorPath: errorPath
            });

            tester.assertIntAndInBounds({
                obj: definition,
                field: "beachSize",
                min: 0,
                max: dimLimit,
                includeMin: true,
                baseErrorPath: errorPath
            });

            const validateRiverLike = (rivers: RiverDefinition, name: string): void => {
                logger.indent(
                    `Validating ${name}`,
                    () => {
                        const errorPath2 = tester.createPath(errorPath, name);

                        const maxRivers = 2 ** 4 - 1;
                        //                     ^ mapPacket uses 4 bits for river count

                        validators.minMax(
                            errorPath2,
                            {
                                min: rivers.minAmount,
                                max: rivers.maxAmount
                            },
                            (errorPath, amount) => {
                                tester.assertIntAndInBounds({
                                    value: amount,
                                    min: 0,
                                    max: maxRivers,
                                    includeMin: true,
                                    errorPath
                                });
                            }
                        );

                        tester.assertIntAndInBounds({
                            obj: rivers,
                            field: "maxWideAmount",
                            min: 0,
                            max: rivers.maxAmount,
                            includeMin: true,
                            baseErrorPath: errorPath2
                        });

                        tester.assertInBounds({
                            obj: rivers,
                            field: "wideChance",
                            min: 0,
                            max: 1,
                            includeMin: true,
                            includeMax: true,
                            baseErrorPath: errorPath2
                        });

                        const maxRiverWidth = 2 ** 8 - 1;
                        //                         ^ mapPacket uses 8 bits for river width

                        validators.minMax(
                            errorPath2,
                            {
                                min: rivers.minWidth,
                                max: rivers.maxWidth
                            },
                            (errorPath, amount) => {
                                tester.assertIntAndInBounds({
                                    value: amount,
                                    min: 0,
                                    max: maxRiverWidth,
                                    errorPath
                                });
                            }
                        );

                        validators.minMax(
                            errorPath2,
                            {
                                min: rivers.minWideWidth,
                                max: rivers.maxWideWidth
                            },
                            (errorPath, amount) => {
                                tester.assertIntAndInBounds({
                                    value: amount,
                                    min: 0,
                                    max: maxRiverWidth,
                                    errorPath
                                });
                            }
                        );

                        logger.indent("Validating obstacles", () => {
                            const errorPath3 = tester.createPath(errorPath2, "obstacles");

                            tester.runTestOnArray(
                                Object.entries(rivers.obstacles),
                                ([id, count], errorPath) => {
                                    tester.assertReferenceExists({
                                        value: id,
                                        collection: Obstacles,
                                        collectionName: "Obstacles",
                                        errorPath
                                    });

                                    tester.assertIsNaturalFiniteNumber({
                                        value: count,
                                        errorPath
                                    });
                                },
                                errorPath3
                            );
                        });
                    }
                );
            };

            const rivers = definition.rivers;
            if (rivers !== undefined) {
                validateRiverLike(rivers, "rivers");
            }

            const trails = definition.trails;
            if (trails !== undefined) {
                validateRiverLike(trails, "trails");
            }

            const clearings = definition.clearings;
            if (clearings !== undefined) {
                logger.indent("Validating clearings", () => {
                    const errorPath2 = tester.createPath(errorPath, "clearings");

                    validators.minMax(
                        errorPath2,
                        {
                            min: clearings.minWidth,
                            max: clearings.maxWidth
                        },
                        (errorPath, amount) => {
                            tester.assertIsPositiveFiniteReal({
                                value: amount,
                                errorPath
                            });
                        }
                    );

                    validators.minMax(
                        errorPath2,
                        {
                            min: clearings.minHeight,
                            max: clearings.maxHeight
                        },
                        (errorPath, amount) => {
                            tester.assertIsPositiveFiniteReal({
                                value: amount,
                                errorPath
                            });
                        }
                    );

                    tester.assertIsNaturalFiniteNumber({
                        obj: clearings,
                        field: "count",
                        baseErrorPath: errorPath2
                    });

                    logger.indent("Validating allowed obstacles", () => {
                        tester.runTestOnArray(
                            clearings.allowedObstacles,
                            (id, errorPath) => {
                                tester.assertReferenceExists({
                                    value: id,
                                    collection: Obstacles,
                                    collectionName: "Obstacles",
                                    errorPath
                                });
                            },
                            tester.createPath(errorPath2, "allowed obstacles")
                        );
                    });

                    logger.indent("Validating obstacles", () => {
                        tester.runTestOnArray(
                            clearings.obstacles,
                            (spec, errorPath) => {
                                tester.assertReferenceExists({
                                    obj: spec,
                                    field: "idString",
                                    collection: Obstacles,
                                    collectionName: "Obstacles",
                                    baseErrorPath: errorPath
                                });

                                validators.minMax(
                                    errorPath,
                                    spec,
                                    (errorPath, value) => {
                                        tester.assertIsNaturalFiniteNumber({
                                            value,
                                            errorPath
                                        });
                                    }
                                );
                            },
                            tester.createPath(errorPath2, "obstacles")
                        );
                    });
                });
            }

            tester.assertValidOrNPV({
                obj: definition,
                field: "bridges",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: bridges => {
                    const errorPath2 = tester.createPath(errorPath, "bridges");

                    logger.indent("Validating bridges", () => {
                        // this field is never actually used so lol
                        tester.assertWarn(
                            true,
                            "Field 'bridges' of MapDefinitions is currently unused by map generation code",
                            errorPath2
                        );

                        tester.runTestOnArray(bridges, (bridge, errorPath) => {
                            tester.assertReferenceExists({
                                value: bridge,
                                collection: Buildings,
                                collectionName: "Buildings",
                                errorPath
                            });

                            const def = Buildings.fromStringSafe(bridge);
                            if (def !== undefined) {
                                tester.assert(
                                    def.bridgeHitbox !== undefined,
                                    `Map '${name}' specified building '${def.idString}' in its bridges, but said building is not a bridge`,
                                    errorPath2
                                );
                            }
                        }, errorPath2);
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "majorBuildings",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: majorBuildings => {
                    const errorPath2 = tester.createPath(errorPath, "majorBuildings");

                    logger.indent("Validating major buildings", () => {
                        tester.runTestOnArray(majorBuildings, (majorBuilding, errorPath) => {
                            tester.assertReferenceExists({
                                value: majorBuilding,
                                collection: Buildings,
                                collectionName: "Buildings",
                                errorPath
                            });
                        }, errorPath2);
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "buildings",
                defaultValue: {},
                equalityFunction: a => Object.keys(a).length === 0,
                validatorIfPresent: buildings => {
                    const errorPath2 = tester.createPath(errorPath, "buildings");

                    logger.indent("Validating buildings", () => {
                        for (const building of Object.keys(buildings)) {
                            tester.assertReferenceExists({
                                value: building,
                                collection: Buildings,
                                collectionName: "Buildings",
                                errorPath: errorPath2
                            });

                            (
                                (
                                    (
                                        Buildings.fromStringSafe(building) ?? { bridgeHitbox: null }
                                    )?.bridgeHitbox === undefined
                                        ? tester.assertIsNaturalFiniteNumber
                                        : tester.assertIsNaturalNumber
                                ) as (params: {
                                    readonly obj: object
                                    readonly field: string
                                    readonly baseErrorPath: string
                                } | {
                                    readonly value: number
                                    readonly errorPath: string
                                }) => void
                            ).call(
                                tester,
                                {
                                    obj: buildings,
                                    field: building,
                                    baseErrorPath: errorPath2
                                }
                            );
                        }
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "quadBuildingLimit",
                defaultValue: {},
                equalityFunction: a => Object.keys(a).length === 0,
                validatorIfPresent: limits => {
                    const errorPath2 = tester.createPath(errorPath, "quad building limit");

                    logger.indent("Validating quadrant building limits", () => {
                        for (const building of Object.keys(limits)) {
                            const errorPath3 = tester.createPath(errorPath2, `building '${building}'`);

                            tester.assertReferenceExists({
                                value: building,
                                collection: Buildings,
                                collectionName: "Buildings",
                                errorPath: errorPath3
                            });

                            tester.assertIsNaturalNumber({
                                obj: limits,
                                field: building,
                                baseErrorPath: errorPath3
                            });
                        }
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "obstacles",
                defaultValue: {},
                equalityFunction: a => Object.keys(a).length === 0,
                validatorIfPresent: obstacles => {
                    const errorPath2 = tester.createPath(errorPath, "obstacles");

                    logger.indent("Validating obstacles", () => {
                        for (const obstacle of Object.keys(obstacles)) {
                            tester.assertReferenceExists({
                                value: obstacle,
                                collection: Obstacles,
                                collectionName: "Obstacles",
                                errorPath: errorPath2
                            });

                            tester.assertIsNaturalFiniteNumber({
                                obj: obstacles,
                                field: obstacle,
                                baseErrorPath: errorPath2
                            });
                        }
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "obstacleClumps",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: clumps => {
                    const errorPath2 = tester.createPath(errorPath, "clumps");

                    logger.indent("Validating obstacle clumps", () => {
                        tester.runTestOnArray(clumps, (clump, errorPath) => {
                            tester.assertIsNaturalFiniteNumber({
                                obj: clump,
                                field: "clumpAmount",
                                baseErrorPath: errorPath
                            });

                            const actualClumpDataWhyIsThisEvenWrapped = clump.clump;

                            tester.assertValidOrNPV({
                                obj: actualClumpDataWhyIsThisEvenWrapped,
                                field: "obstacles",
                                defaultValue: [],
                                equalityFunction: a => a.length === 0,
                                validatorIfPresent: obstacles => {
                                    const errorPath2 = tester.createPath(errorPath, "obstacles");

                                    logger.indent("Validating clump obstacles", () => {
                                        tester.runTestOnArray(obstacles, (obstacle, errorPath) => {
                                            tester.assertReferenceExists({
                                                value: obstacle,
                                                collection: Obstacles,
                                                collectionName: "Obstacles",
                                                errorPath
                                            });
                                        }, errorPath2);
                                    });
                                },
                                baseErrorPath: errorPath
                            });

                            validators.minMax(
                                errorPath,
                                {
                                    min: actualClumpDataWhyIsThisEvenWrapped.minAmount,
                                    max: actualClumpDataWhyIsThisEvenWrapped.maxAmount
                                },
                                (errorPath, value) => {
                                    tester.assertIsNaturalFiniteNumber({
                                        value,
                                        errorPath
                                    });
                                }
                            );

                            tester.assertIsPositiveFiniteReal({
                                obj: actualClumpDataWhyIsThisEvenWrapped,
                                field: "radius",
                                baseErrorPath: errorPath
                            });

                            tester.assertIsPositiveFiniteReal({
                                obj: actualClumpDataWhyIsThisEvenWrapped,
                                field: "jitter",
                                baseErrorPath: errorPath
                            });
                        }, errorPath2);
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "loots",
                defaultValue: {},
                equalityFunction: a => Object.keys(a).length === 0,
                validatorIfPresent: loots => {
                    const errorPath2 = tester.createPath(errorPath, "loots");

                    logger.indent("Validating loots", () => {
                        for (const loot of Object.keys(loots)) {
                            tester.assertReferenceExistsObject({
                                value: loot,
                                errorPath: errorPath2,
                                collection: LootTables.normal,
                                collectionName: "LootTables"
                            });

                            tester.assertIsNaturalFiniteNumber({
                                obj: loots,
                                field: loot,
                                baseErrorPath: errorPath2
                            });
                        }
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: definition,
                field: "places",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: places => {
                    logger.indent("Validating place names", () => {
                        const errorPath2 = tester.createPath(errorPath, "placeNames");

                        tester.assertWarn(
                            places.length > 16,
                            `Only the first 16 place names are sent; this map provided ${places.length} names`,
                            errorPath2
                        );

                        tester.runTestOnArray(
                            places,
                            (place, errorPath) => {
                                validators.vector(tester.createPath(errorPath, "position"), place.position);

                                tester.assertWarn(
                                    place.name.length > 24,
                                    `Place names are limited to 24 characters long, and extra characters will not be sent; received a place name containing ${place.name.length} characters`,
                                    errorPath
                                );
                            },
                            errorPath2
                        );
                    });
                },
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating ammo types", () => {
    tester.assertNoDuplicateIDStrings(Ammos.definitions, "Ammos", "ammos");

    for (const ammo of Ammos) {
        const errorPath = tester.createPath("ammos", `ammo ${ammo.idString}`);

        logger.indent(`Validating ammo '${ammo.idString}'`, () => {
            validators.itemBase(errorPath, ammo);

            tester.assertIsNaturalNumber({
                obj: ammo,
                field: "maxStackSize",
                baseErrorPath: errorPath
            });

            logger.indent("Validating characteristic color", () => {
                const color = ammo.characteristicColor;
                const errorPath2 = tester.createPath(errorPath, "characteristic color");

                tester.assertInBounds({
                    obj: color,
                    field: "hue",
                    min: 0,
                    max: 360,
                    includeMin: true,
                    includeMax: true,
                    baseErrorPath: errorPath2
                });

                tester.assertInBounds({
                    obj: color,
                    field: "saturation",
                    min: 0,
                    max: 100,
                    includeMin: true,
                    includeMax: true,
                    baseErrorPath: errorPath2
                });

                tester.assertInBounds({
                    obj: color,
                    field: "lightness",
                    min: 0,
                    max: 100,
                    includeMin: true,
                    includeMax: true,
                    baseErrorPath: errorPath2
                });
            });

            tester.assertNoPointlessValue({
                obj: ammo,
                field: "ephemeral",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: ammo,
                field: "defaultCasingFrame",
                defaultValue: "",
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: ammo,
                field: "visibility",
                defaultValue: ItemVisibility.Always,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating armor definitions", () => {
    tester.assertNoDuplicateIDStrings(Armors.definitions, "Armors", "armors");

    for (const armor of Armors) {
        const errorPath = tester.createPath("armors", `armor ${armor.idString}`);

        logger.indent(`Validating armor '${armor.idString}'`, () => {
            validators.itemBase(errorPath, armor);

            tester.assertIsNaturalNumber({
                obj: armor,
                field: "level",
                baseErrorPath: errorPath
            });

            tester.assertInBounds({
                obj: armor,
                field: "damageReduction",
                min: 0,
                max: 1,
                includeMin: true,
                includeMax: true,
                baseErrorPath: errorPath
            });

            if (armor.armorType === ArmorType.Vest) {
                validators.color(
                    tester.createPath(errorPath, "field 'color'"),
                    armor.color
                );
            }
        });
    }
});

logger.indent("Validating backpack definitions", () => {
    tester.assertNoDuplicateIDStrings(Backpacks.definitions, "Backpacks", "backpacks");

    for (const backpack of Backpacks) {
        const errorPath = tester.createPath("backpacks", `backpack '${backpack.idString}'`);

        logger.indent(`Validating '${backpack.idString}'`, () => {
            validators.itemBase(errorPath, backpack);

            tester.assertIsNaturalNumber({
                obj: backpack,
                field: "level",
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: backpack,
                field: "defaultTint",
                defaultValue: 0xFFFFFF,
                validatorIfPresent: (value, errorPath) => {
                    validators.color(errorPath, value);
                },
                baseErrorPath: errorPath
            });

            logger.indent("Validating maximum capacities", () => {
                const errorPath2 = tester.createPath(errorPath, "maximum capacities");

                const pool = (HealingItems.definitions as readonly ItemDefinition[]).concat(Ammos.definitions).concat(Throwables.definitions);
                for (const item of Object.keys(backpack.maxCapacity)) {
                    tester.assertReferenceExistsArray({
                        value: item,
                        errorPath: errorPath2,
                        collection: pool,
                        collectionName: "HealingItems, Ammos, and Throwables"
                    });

                    tester.assertIsNaturalNumber({
                        obj: backpack.maxCapacity,
                        field: item,
                        baseErrorPath: errorPath2
                    });
                }
            });
        });
    }
});

logger.indent("Validating badge definitions", () => {
    tester.assertNoDuplicateIDStrings(Badges.definitions, "Badges", "badges");

    for (const badge of Badges) {
        const errorPath = tester.createPath("badges", `badge '${badge.idString}'`);

        logger.indent(`Validating '${badge.idString}'`, () => {
            const roles = badge.roles;
            if (roles !== undefined) {
                logger.indent("Validating required roles", () => {
                    tester.runTestOnArray(
                        roles,
                        (role, errorPath) => {
                            tester.assertReferenceExistsObject({
                                value: role,
                                collection: Config.roles,
                                collectionName: "roles",
                                errorPath
                            });
                        },
                        errorPath
                    );
                });
            }
        });
    }
});

logger.indent("Validating building definitions", () => {
    tester.assertNoDuplicateIDStrings(Buildings.definitions, "Buildings", "buildings");

    for (const building of Buildings) {
        logger.indent(`Validating '${building.idString}'`, () => {
            const errorPath = tester.createPath("buildings", `building '${building.idString}'`);

            if (building.hitbox !== undefined) {
                tester.assertNoPointlessValue({
                    obj: building,
                    field: "noCollisions",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: building,
                    field: "noBulletCollision",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: building,
                    field: "reflectBullets",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });
            } else {
                tester.assertWarn(
                    "noCollisions" in building,
                    "Specifying 'noCollisions' for a building with no hitbox has no effect",
                    errorPath
                );

                tester.assertWarn(
                    "noBulletCollision" in building,
                    "Specifying 'noBulletCollision' for a building with no hitbox has no effect",
                    errorPath
                );

                tester.assertWarn(
                    "reflectBullets" in building,
                    "Specifying 'reflectBullets' for a building with no hitbox has no effect",
                    errorPath
                );

                tester.assertWarn(
                    "collideWithLayers" in building,
                    "Specifying 'collideWithLayers' for a building with no hitbox has no effect",
                    errorPath
                );
            }

            tester.assertNoPointlessValue({
                obj: building,
                field: "visibleFromLayers",
                defaultValue: Layers.Adjacent,
                baseErrorPath: errorPath
            });

            const wallsToDestroy = building.wallsToDestroy ?? Infinity;
            const definiteMatches = building.obstacles?.filter(
                ({ idString: self }) => Obstacles.definitions.find(
                    ({ idString: other }) => typeof self === "string"
                        ? self === other
                        : Object.keys(self).length === 1 && other in self
                )?.isWall
            ).length ?? Infinity;

            const maxPossibleMatches = (
                building.obstacles?.filter(
                    ({ idString: self }) => Obstacles.definitions.find(
                        ({ idString: other }) => typeof self === "object"
                            && Object.keys(self).length > 1
                            && Object.keys(self).includes(other)
                    )?.isWall
                ).length ?? Infinity
            ) + definiteMatches;

            const wallsDestroyIsValid = wallsToDestroy <= maxPossibleMatches;
            const infiniteWallsToDestroy = wallsToDestroy === Infinity;
            tester.assert(
                infiniteWallsToDestroy || wallsDestroyIsValid,
                `This building can never be destroyed because its 'wallsToDestroy' property is larger than the amount of walls present (${wallsToDestroy} > ${maxPossibleMatches})`,
                errorPath
            );

            if (wallsDestroyIsValid && !infiniteWallsToDestroy) {
                tester.assertWarn(
                    wallsToDestroy > definiteMatches,
                    `This building's destructibility is not guaranteed, because the amount of walls that spawn may be less than its 'wallsToDestroy' property (${definiteMatches} ≤ ${wallsToDestroy} ≤ ${maxPossibleMatches})`,
                    errorPath
                );
            }

            tester.assertValidOrNPV({
                obj: building,
                field: "wallsToDestroy",
                defaultValue: Infinity,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIntAndInBounds({
                        value,
                        min: 1,
                        max: Infinity, // upper bound is already validated elsewhere
                        includeMin: true,
                        includeMax: true,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            if (infiniteWallsToDestroy) {
                tester.assertWarn(
                    building.ceilingCollapseParticle !== undefined,
                    "Building can never collapse; 'ceilingCollapseParticle' has no effect",
                    errorPath
                );

                tester.assertWarn(
                    building.ceilingCollapseParticleVariations !== undefined,
                    "Building can never collapse; 'ceilingCollapseParticleVariations' has no effect",
                    errorPath
                );

                tester.assertWarn(
                    building.resetCeilingResidueScale !== undefined,
                    "Building can never collapse; 'resetCeilingResidueScale' has no effect",
                    errorPath
                );

                tester.assertWarn(
                    building.ceilingCollapseSound !== undefined,
                    "Building can never collapse; 'ceilingCollapseSound' has no effect",
                    errorPath
                );

                tester.assertWarn(
                    building.destroyOnCeilingCollapse !== undefined,
                    "Building can never collapse; 'destroyOnCeilingCollapse' has no effect",
                    errorPath
                );
            } else {
                tester.assertNoPointlessValue({
                    obj: building,
                    field: "ceilingCollapseParticle",
                    defaultValue: `${building.idString}_particle`,
                    baseErrorPath: errorPath
                });

                if (building.ceilingCollapseParticleVariations !== undefined) {
                    tester.assertIsNaturalFiniteNumber({
                        obj: building,
                        field: "ceilingCollapseParticleVariations",
                        baseErrorPath: errorPath
                    });
                }

                tester.assertNoPointlessValue({
                    obj: building,
                    field: "resetCeilingResidueScale",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: building,
                    field: "ceilingCollapseSound",
                    defaultValue: "ceiling_collapse",
                    baseErrorPath: errorPath
                });

                // from server::Building#constructor
                const hasCeilingHitbox = building.ceilingHitbox !== undefined && !building.noCeilingScopeEffect;
                if (hasCeilingHitbox) {
                    tester.assertValidOrNPV({
                        obj: building,
                        field: "destroyOnCeilingCollapse",
                        defaultValue: [],
                        equalityFunction: a => a.length === 0,
                        validatorIfPresent: (toDestroy, errorPath) => {
                            const {
                                foundDupes,
                                dupes
                            } = findDupes(toDestroy);

                            tester.assertWarn(
                                foundDupes,
                                `Contained duplicate 'destroyOnCeilingCollapse' entries: ${Object.entries(dupes).map(([k, v]) => `'${k}' => ${v} times`).join("; ")}`,
                                errorPath
                            );

                            tester.runTestOnArray(
                                toDestroy,
                                (obs, errorPath) => {
                                    tester.assertReferenceExists({
                                        value: obs,
                                        collection: Obstacles,
                                        collectionName: "Obstacles",
                                        errorPath
                                    });
                                },
                                errorPath
                            );
                        },
                        baseErrorPath: errorPath
                    });
                } else {
                    tester.assertWarn(
                        building.destroyOnCeilingCollapse !== undefined,
                        "Building has no ceiling; 'destroyOnCeilingCollapse' has no effect",
                        errorPath
                    );
                }
            }

            tester.assertNoPointlessValue({
                obj: building,
                field: "particle",
                defaultValue: `${building.idString}_particle`,
                baseErrorPath: errorPath
            });

            if (building.particleVariations) {
                tester.assertIsNaturalFiniteNumber({
                    obj: building,
                    field: "particleVariations",
                    baseErrorPath: errorPath
                });
            }

            if (building.bulletMask !== undefined) {
                validators.hitbox(
                    tester.createPath(errorPath, "field 'bulletMask'"),
                    building.bulletMask
                );
            }

            if (building.hitbox !== undefined) {
                validators.hitbox(
                    tester.createPath(errorPath, "hitbox"),
                    building.hitbox
                );
            }

            validators.hitbox(
                tester.createPath(errorPath, "spawn hitbox"),
                building.spawnHitbox
            );

            if (building.ceilingHitbox !== undefined) {
                validators.hitbox(
                    tester.createPath(errorPath, "ceiling hitbox"),
                    building.ceilingHitbox
                );
            }

            tester.assertNoPointlessValue({
                obj: building,
                field: "allowFlyover",
                defaultValue: FlyoverPref.Never,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: building,
                field: "hideOnMap",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: building,
                field: "spawnMode",
                defaultValue: MapObjectSpawnMode.Grass,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: building,
                field: "spawnOffset",
                defaultValue: Vec.create(0, 0),
                equalityFunction: Vec.equals,
                baseErrorPath: errorPath
            });

            if (building.bridgeHitbox !== undefined) {
                validators.hitbox(
                    tester.createPath(errorPath, "bridge hitbox"),
                    building.bridgeHitbox
                );
            }

            if (building.bridgeMinRiverWidth !== undefined) {
                tester.assertNoPointlessValue({
                    obj: building,
                    field: "bridgeMinRiverWidth",
                    defaultValue: 0,
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: building,
                field: "noCeilingScopeEffect",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: building,
                field: "hasSecondFloor",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "obstacles",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: (buildingObstacles, errorPath) => {
                    logger.indent("Validating custom obstacles", () => {
                        tester.runTestOnIdStringArray(
                            buildingObstacles,
                            (obstacle, errorPath) => {
                                const obstacles: ReadonlyArray<string | typeof NullString> = typeof obstacle.idString === "string"
                                    ? [obstacle.idString]
                                    : Object.keys(obstacle.idString);

                                tester.assertWarn(
                                    typeof obstacle.idString === "object" && Object.keys(obstacle.idString).length === 1,
                                    "Specifying a random obstacle is pointless if only one option is given",
                                    errorPath
                                );

                                tester.assertWarn(
                                    obstacles.length === 1 && obstacles[0] === NullString,
                                    "Specifying 'NullString' as the only possible option makes this entry always be discarded",
                                    errorPath
                                );

                                const {
                                    foundDupes,
                                    dupes
                                } = findDupes(obstacles);

                                tester.assertWarn(
                                    foundDupes,
                                    `Contained duplicate obstacle entries: ${Object.entries(dupes).map(([k, v]) => `'${k}' => ${v} times`).join("; ")}`,
                                    errorPath
                                );

                                for (const idString of obstacles) {
                                    if (idString === NullString) continue;
                                    logger.indent(`Validating '${idString}'`, () => {
                                        const errorPath2 = tester.createPath(errorPath, `obstacle '${idString}'`);
                                        const reference = Obstacles.fromStringSafe(idString);

                                        tester.assertReferenceExists({
                                            value: idString,
                                            collection: Obstacles,
                                            collectionName: "Obstacles",
                                            errorPath: errorPath2
                                        });

                                        validators.vector(tester.createPath(errorPath2, "position"), obstacle.position);

                                        if (obstacle.rotation !== undefined) {
                                            if (reference !== undefined) {
                                                const rotationMode = typeof obstacle.idString === "string" ? reference.rotationMode : RotationMode.Full;
                                                const errorPath2 = tester.createPath(errorPath, "field rotation");

                                                switch (rotationMode) {
                                                    case RotationMode.Full: {
                                                        tester.assertIsFiniteRealNumber({
                                                            obj: obstacle,
                                                            field: "rotation",
                                                            baseErrorPath: errorPath
                                                        });
                                                        break;
                                                    }
                                                    case RotationMode.Limited: {
                                                        const value = obstacle.rotation;

                                                        if (value !== undefined) {
                                                            tester.assert(
                                                                value % 1 === 0 && (0 <= value && value < 4),
                                                                `RotationMode.Limited only allows integers in the range [0, 3] (received ${safeString(value)})`,
                                                                errorPath2
                                                            );
                                                        }
                                                        break;
                                                    }
                                                    case RotationMode.Binary: {
                                                        const value = obstacle.rotation;

                                                        if (value !== undefined) {
                                                            tester.assert(
                                                                value === 0 || value === 1,
                                                                `RotationMode.Binary only allows a value of 0 or 1 (received ${safeString(value)})`,
                                                                errorPath2
                                                            );
                                                        }
                                                        break;
                                                    }
                                                    case RotationMode.None: {
                                                        tester.assertValidOrNPV({
                                                            obj: obstacle,
                                                            field: "rotation",
                                                            baseErrorPath: errorPath,
                                                            defaultValue: 0,
                                                            validatorIfPresent: (value, errorPath) => {
                                                                tester.assert(
                                                                    value === 0,
                                                                    `RotationMode.None only allows a value of 0 (received ${safeString(value)})`,
                                                                    errorPath
                                                                );
                                                            }
                                                        });
                                                        break;
                                                    }
                                                }
                                            }
                                        }

                                        tester.assertValidOrNPV({
                                            obj: obstacle,
                                            field: "layer",
                                            defaultValue: 0,
                                            validatorIfPresent(value, errorPath) {
                                                tester.assertInt({
                                                    value,
                                                    errorPath
                                                });
                                            },
                                            baseErrorPath: errorPath
                                        });

                                        if (obstacle.variation !== undefined) {
                                            if (reference) {
                                                if (reference.variations === undefined) {
                                                    tester.assert(
                                                        false,
                                                        `Cannot specify a variant of an obstacle that has no variations (obstacle '${idString}' has no variations)`,
                                                        errorPath
                                                    );
                                                } else {
                                                    tester.assertIntAndInBounds({
                                                        obj: obstacle,
                                                        field: "variation",
                                                        min: 0,
                                                        max: reference.variations - 1,
                                                        includeMin: true,
                                                        includeMax: true,
                                                        baseErrorPath: errorPath
                                                    });
                                                }
                                            }
                                        }

                                        tester.assertValidOrNPV({
                                            obj: obstacle,
                                            field: "scale",
                                            defaultValue: 1,
                                            validatorIfPresent: scale => {
                                                tester.assertIsPositiveFiniteReal({
                                                    value: scale,
                                                    errorPath
                                                });
                                            },
                                            baseErrorPath: errorPath
                                        });

                                        if (obstacle.lootSpawnOffset) {
                                            validators.vector(tester.createPath(errorPath, "loot spawn offset"), obstacle.lootSpawnOffset);
                                        }

                                        tester.assertNoPointlessValue({
                                            obj: obstacle,
                                            field: "puzzlePiece",
                                            defaultValue: false,
                                            baseErrorPath: errorPath
                                        });

                                        if (reference !== undefined) {
                                            if (reference.isDoor) {
                                                tester.assertNoPointlessValue({
                                                    obj: obstacle,
                                                    field: "locked",
                                                    defaultValue: false,
                                                    baseErrorPath: errorPath
                                                });
                                            } else {
                                                tester.assert(
                                                    !("locked" in obstacle),
                                                    `Cannot specify 'locked' for an obstacle which is not a door (obstacle '${idString}' is not a door)`,
                                                    errorPath
                                                );
                                            }

                                            if (reference.isActivatable) {
                                                tester.assertNoPointlessValue({
                                                    obj: obstacle,
                                                    field: "activated",
                                                    defaultValue: false,
                                                    baseErrorPath: errorPath
                                                });
                                            } else {
                                                tester.assert(
                                                    !("activated" in obstacle),
                                                    `Cannot specify 'activated' for an obstacle which is not a door (obstacle '${idString}' is not a door)`,
                                                    errorPath
                                                );
                                            }
                                        } else {
                                            tester.assertNoPointlessValue({
                                                obj: obstacle,
                                                field: "locked",
                                                defaultValue: false,
                                                baseErrorPath: errorPath
                                            });

                                            tester.assertNoPointlessValue({
                                                obj: obstacle,
                                                field: "activated",
                                                defaultValue: false,
                                                baseErrorPath: errorPath
                                            });
                                        }

                                        tester.assertNoPointlessValue({
                                            obj: obstacle,
                                            field: "outdoors",
                                            defaultValue: false,
                                            baseErrorPath: errorPath
                                        });

                                        tester.assertNoPointlessValue({
                                            obj: obstacle,
                                            field: "waterOverlay",
                                            defaultValue: false,
                                            baseErrorPath: errorPath
                                        });
                                    });
                                }
                            },
                            errorPath
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "lootSpawners",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: (lootSpawners, errorPath) => {
                    logger.indent("Validating loot spawners", () => {
                        tester.runTestOnArray(
                            lootSpawners,
                            (spawner, errorPath) => {
                                validators.vector(tester.createPath(errorPath, "position"), spawner.position);

                                tester.assertReferenceExistsObject({
                                    obj: spawner,
                                    field: "table",
                                    collection: LootTables.normal,
                                    collectionName: "LootTables",
                                    baseErrorPath: errorPath
                                });
                            },
                            errorPath
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "subBuildings",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: (buildingSubBuildings, errorPath) => {
                    logger.indent("Validating sub-buildings", () => {
                        tester.runTestOnIdStringArray(
                            buildingSubBuildings,
                            (subBuilding, errorPath) => {
                                const subBuildings: Array<string | typeof NullString> = typeof subBuilding.idString === "string"
                                    ? [subBuilding.idString]
                                    : Object.keys(subBuilding.idString);

                                tester.assertWarn(
                                    typeof subBuilding.idString === "object" && Object.keys(subBuilding.idString).length === 1,
                                    "Specifying a random sub-building is pointless if only one option is given",
                                    errorPath
                                );

                                tester.assertWarn(
                                    subBuildings.length === 1 && subBuildings[0] === NullString,
                                    "Specifying 'NullString' as the only possible option makes this entry always be discarded",
                                    errorPath
                                );

                                const {
                                    foundDupes,
                                    dupes
                                } = findDupes(subBuildings);

                                tester.assertWarn(
                                    foundDupes,
                                    `Contained duplicate sub-building entries: ${Object.entries(dupes).map(([k, v]) => `'${k}' => ${v} times`).join("; ")}`,
                                    errorPath
                                );

                                for (const idString of subBuildings) {
                                    if (idString === NullString) continue;
                                    logger.indent(`Validating '${idString}'`, () => {
                                        tester.assertReferenceExists({
                                            value: idString,
                                            collection: Buildings,
                                            collectionName: "Buildings",
                                            errorPath
                                        });
                                    });
                                }

                                validators.vector(tester.createPath(errorPath, "position"), subBuilding.position);

                                tester.assertNoPointlessValue({
                                    obj: subBuilding,
                                    field: "orientation",
                                    defaultValue: 0,
                                    baseErrorPath: errorPath
                                });

                                tester.assertValidOrNPV({
                                    obj: subBuilding,
                                    field: "layer",
                                    defaultValue: 0,
                                    validatorIfPresent: (val, errorPath) => {
                                        tester.assertIntAndInBounds({
                                            value: val,
                                            min: -Infinity,
                                            max: Infinity,
                                            includeMin: false,
                                            includeMax: false,
                                            errorPath
                                        });
                                    },
                                    baseErrorPath: errorPath
                                });
                            },
                            errorPath
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            if (building.puzzle === undefined) {
                logger.indent("Validating no-puzzle conformance", () => {
                    tester.runTestOnIdStringArray(
                        building.obstacles ?? [],
                        (obstacle, errorPath) => {
                            tester.assert(
                                !("puzzlePiece" in obstacle),
                                "Obstacle was specified as a puzzle piece, yet its parent building has no puzzle",
                                errorPath
                            );
                        },
                        tester.createPath(errorPath, "puzzle", "obstacles")
                    );
                });
            } else {
                const puzzle = building.puzzle;
                const errorPath2 = tester.createPath(errorPath, "puzzle");

                if (puzzle.triggerOnSolve !== undefined) {
                    tester.assertReferenceExists({
                        obj: puzzle,
                        field: "triggerOnSolve",
                        collection: Obstacles,
                        collectionName: "Obstacles",
                        baseErrorPath: errorPath2
                    });

                    const hasObstacles = building.obstacles !== undefined && building.obstacles.length > 0;

                    const definitePuzzleTargets = building.obstacles?.filter(o => {
                        switch (typeof o.idString) {
                            case "string": {
                                return o.idString === puzzle.triggerOnSolve;
                            }
                            case "object": {
                                return Object.keys(o.idString).length === 1 && puzzle.triggerOnSolve && puzzle.triggerOnSolve in o.idString;
                            }
                        }
                    }) ?? [];

                    if (definitePuzzleTargets.length === 0 && puzzle.triggerOnSolve) {
                        const targetMightExist = hasObstacles && building.obstacles.some(o => typeof o.idString === "object" && puzzle.triggerOnSolve && puzzle.triggerOnSolve in o.idString);

                        if (targetMightExist) {
                            tester.assertWarn(
                                true,
                                `This puzzle specified a target of '${puzzle.triggerOnSolve}', but this obstacle is not guaranteed to spawn`,
                                errorPath2
                            );
                        } else {
                            tester.assert(
                                false,
                                `This puzzle specified a target of '${puzzle.triggerOnSolve}', but no instances of this obstacle exist in the building`,
                                errorPath2
                            );
                        }
                    } else {
                        const errorPath3 = tester.createPath(errorPath2, "puzzle target");
                        for (const { idString } of definitePuzzleTargets) {
                            const target = typeof idString === "string" ? idString : Object.keys(idString)[0];
                            const reference = Obstacles.fromStringSafe(target);

                            if (reference === undefined) continue;
                            tester.assertWarn(
                                !reference.isActivatable && !reference.isDoor,
                                `Puzzle target '${target}' is neither activatable nor a door`,
                                errorPath3
                            );
                        }
                    }
                }

                tester.assertIsPositiveFiniteReal({
                    obj: puzzle,
                    field: "delay",
                    baseErrorPath: errorPath2
                });

                tester.assert(
                    puzzle.order?.length !== 0,
                    "A puzzle's length cannot be 0",
                    errorPath2
                );

                if (puzzle.order !== undefined) {
                    const errorPath3 = tester.createPath(errorPath2, "order");
                    const order = puzzle.order;

                    logger.indent("Validating puzzle order soundness", () => {
                        tester.runTestOnArray(
                            order,
                            (entry, errorPath) => {
                                tester.assert(
                                    building.obstacles?.some(o => o.puzzlePiece === entry) ?? false,
                                    `This puzzle's sequence calls for an element '${entry}', but no obstacle in the containing building provides such an element`,
                                    errorPath
                                );
                            },
                            errorPath3
                        );
                    });

                    const { foundDupes: hasDuplicateElements, dupes: duplicateElements } = findDupes(puzzle.order);

                    for (const [element, count] of Object.entries(duplicateElements)) {
                        const candidateCount = building.obstacles?.filter(o => o.puzzlePiece === element).length ?? 0;

                        tester.assert(
                            (candidateCount ?? -Infinity) >= count,
                            `Puzzle calls for ${count} instances of element '${element}', but only ${candidateCount} exist within the building`,
                            errorPath3
                        );
                    }

                    tester.assertWarn(
                        hasDuplicateElements,
                        "This puzzle's sequence has duplicate entries: this thus means that there are multiple valid combinations, since there is no way to distinguish two identical elements",
                        errorPath3
                    );
                }

                tester.assertNoPointlessValue({
                    obj: puzzle,
                    field: "solvedSound",
                    defaultValue: false,
                    baseErrorPath: errorPath2
                });

                tester.assertNoPointlessValue({
                    obj: puzzle,
                    field: "setSolvedImmediately",
                    defaultValue: false,
                    baseErrorPath: errorPath2
                });

                tester.assertNoPointlessValue({
                    obj: puzzle,
                    field: "unlockOnly",
                    defaultValue: false,
                    baseErrorPath: errorPath2
                });
            }

            if (building.sounds !== undefined) {
                const sounds = building.sounds;
                logger.indent("Validating sounds", () => {
                    const errorPath2 = tester.createPath(errorPath, "sounds");

                    if (sounds.position) validators.vector(errorPath2, sounds.position);

                    tester.assertIsPositiveReal({
                        obj: sounds,
                        field: "maxRange",
                        baseErrorPath: errorPath2
                    });

                    tester.assertIsPositiveReal({
                        obj: sounds,
                        field: "falloff",
                        baseErrorPath: errorPath2
                    });
                });
            }

            const validateBuildingImage = (image: BuildingImageDefinition, errorPath: string): void => {
                validators.vector(
                    tester.createPath(errorPath, "position"),
                    image.position
                );

                tester.assertValidOrNPV({
                    obj: image,
                    field: "rotation",
                    defaultValue: 0,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsFiniteRealNumber({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: tester.createPath(errorPath, "rotation")
                });

                tester.assertValidOrNPV({
                    obj: image,
                    field: "scale",
                    defaultValue: { x: 1, y: 1 },
                    equalityFunction: Vec.equals,
                    validatorIfPresent(value, errorPath) {
                        validators.vector(
                            errorPath,
                            value
                        );
                    },
                    baseErrorPath: tester.createPath(errorPath, "rotation")
                });

                tester.assertValidOrNPV({
                    obj: image,
                    field: "tint",
                    defaultValue: 0xFFFFFF,
                    equalityFunction: a => a === 0xFFFFFF || a === "#FFFFFF",
                    validatorIfPresent(value, errorPath) {
                        validators.color(
                            errorPath,
                            value
                        );
                    },
                    baseErrorPath: tester.createPath(errorPath, "rotation")
                });

                tester.assertValidOrNPV({
                    obj: image,
                    field: "zIndex",
                    defaultValue: 0,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsFiniteRealNumber({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });

                tester.assertValidOrNPV({
                    obj: image,
                    field: "spinSpeed",
                    defaultValue: 0,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsFiniteRealNumber({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });

                if (image.spinOnSolve !== undefined) {
                    tester.assertWarn(
                        building.puzzle === undefined,
                        "Obstacle specified 'spinOnSolve', but containing building has no puzzle",
                        errorPath
                    );
                }

                tester.assertNoPointlessValue({
                    obj: image,
                    field: "spinOnSolve",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: image,
                    field: "residue",
                    defaultValue: image.damaged ?? image.key,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: image,
                    field: "beachTinted",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: image,
                    field: "damaged",
                    defaultValue: image.key,
                    baseErrorPath: errorPath
                });

                tester.assertValidOrNPV({
                    obj: image,
                    field: "alpha",
                    defaultValue: 1,
                    validatorIfPresent: (value, errorPath) => {
                        tester.assertInBounds({
                            value,
                            min: 0,
                            max: 1,
                            includeMin: true,
                            includeMax: true,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: image,
                    field: "hideOnDead",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });
            };

            tester.assertValidOrNPV({
                obj: building,
                field: "floorImages",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: (floorImages, errorPath) => {
                    logger.indent("Validating floor images", () => {
                        tester.runTestOnArray(
                            floorImages,
                            validateBuildingImage,
                            tester.createPath(errorPath, "floor images")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "ceilingImages",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: (ceilingImages, errorPath) => {
                    logger.indent("Validating ceiling images", () => {
                        tester.runTestOnArray(
                            ceilingImages,
                            validateBuildingImage,
                            tester.createPath(errorPath, "ceiling images")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "visibilityOverrides",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent(overrides, errorPath) {
                    tester.runTestOnArray(
                        overrides,
                        (override, errorPath2) => {
                            validators.hitbox(tester.createPath(errorPath2, "collider"), override.collider);
                            tester.assertValidOrNPV({
                                obj: override,
                                field: "layer",
                                defaultValue: 0,
                                validatorIfPresent: (value, errorPath) => {
                                    tester.assertInt({
                                        value,
                                        errorPath
                                    });
                                },
                                baseErrorPath: errorPath2
                            });

                            tester.assertValidOrNPV({
                                obj: override,
                                field: "allow",
                                defaultValue: [],
                                equalityFunction: a => a.length === 0,
                                validatorIfPresent(allow, errorPath) {
                                    tester.runTestOnArray(
                                        allow,
                                        (layer, errorPath) => {
                                            tester.assertInt({
                                                value: layer,
                                                errorPath
                                            });
                                        },
                                        errorPath
                                    );
                                },
                                baseErrorPath: errorPath2
                            });
                        },
                        errorPath
                    );
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "floors",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent(floors, errorPath) {
                    logger.indent("Validating floors", () => {
                        tester.runTestOnArray(
                            floors,
                            (floor, errorPath) => {
                                tester.assertReferenceExistsObject({
                                    obj: floor,
                                    field: "type",
                                    collection: FloorTypes,
                                    baseErrorPath: errorPath,
                                    collectionName: "Floors"
                                });

                                validators.hitbox(tester.createPath(errorPath, "hitbox"), floor.hitbox);

                                tester.assertValidOrNPV({
                                    obj: floor,
                                    field: "layer",
                                    defaultValue: 0,
                                    validatorIfPresent(value, errorPath) {
                                        tester.assertInt({
                                            value,
                                            errorPath
                                        });
                                    },
                                    baseErrorPath: errorPath
                                });
                            },
                            tester.createPath(errorPath, "floors")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "graphicsZIndex",
                defaultValue: ZIndexes.BuildingsFloor,
                validatorIfPresent(value, errorPath) {
                    tester.assertInt({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "graphics",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent(graphics, errorPath) {
                    logger.indent("Validating graphics", () => {
                        tester.runTestOnArray(
                            graphics,
                            (value, errorPath) => {
                                validators.buildingGraphics(errorPath, value);
                            },
                            tester.createPath(errorPath, "graphics")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "terrainGraphics",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent(terrainGraphics, errorPath) {
                    logger.indent("Validating terrain graphics", () => {
                        tester.runTestOnArray(
                            terrainGraphics,
                            (value, errorPath) => {
                                validators.buildingGraphics(errorPath, value);
                            },
                            tester.createPath(errorPath, "terrain graphics")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "groundGraphics",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent(groundGraphics, errorPath) {
                    logger.indent("Validating ground graphics", () => {
                        tester.runTestOnArray(
                            groundGraphics,
                            (value, errorPath) => {
                                validators.buildingGraphics(errorPath, value);
                            },
                            tester.createPath(errorPath, "ground graphics")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: building,
                field: "rotationMode",
                defaultValue: RotationMode.Limited,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: building,
                field: "navNodeIgnore",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: building,
                field: "blockingGroups",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent: (value, errorPath) => {
                    logger.indent("Validating blocking groups", () => {
                        tester.runTestOnArray(
                            value,
                            (obj, errorPath) => validators.hitbox(errorPath, obj),
                            errorPath
                        );
                    });
                },
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating bullets", () => {
    tester.assertNoDuplicateIDStrings(Bullets.definitions, "Bullets", "bullets");

    for (const bullet of Bullets) {
        logger.indent(`Validating bullet '${bullet.idString}'`, () => {
            const errorPath = tester.createPath("bullets", `bullet '${bullet.idString}'`);

            validators.ballistics(errorPath, bullet);
        });
    }
});

logger.indent("Validating decals", () => {
    tester.assertNoDuplicateIDStrings(Decals.definitions, "Decals", "decals");

    for (const decal of Decals) {
        logger.indent(`Validating decal '${decal.idString}'`, () => {
            const errorPath = tester.createPath("decals", `decal '${decal.idString}'`);

            tester.assertNoPointlessValue({
                obj: decal,
                field: "image",
                defaultValue: decal.idString,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: decal,
                field: "scale",
                defaultValue: 1,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsFiniteRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: decal,
                field: "zIndex",
                defaultValue: ZIndexes.Decals,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating emotes", () => {
    tester.assertNoDuplicateIDStrings(Emotes.definitions, "Emotes", "emotes");

    for (const emote of Emotes) {
        logger.indent(`Validating emote '${emote.idString}'`, () => {
            const errorPath = tester.createPath("emotes", `emote '${emote.idString}'`);

            tester.assertNoPointlessValue({
                obj: emote,
                field: "hideInLoadout",
                defaultValue: false,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating explosions", () => {
    tester.assertNoDuplicateIDStrings(Explosions.definitions, "Explosions", "explosions");

    for (const explosion of Explosions) {
        const errorPath = tester.createPath("explosions", `explosion '${explosion.idString}'`);

        logger.indent(`Validating explosion '${explosion.idString}'`, () => {
            tester.assertIsRealNumber({
                obj: explosion,
                field: "damage",
                baseErrorPath: errorPath
            });

            tester.assertIsRealNumber({
                obj: explosion,
                field: "obstacleMultiplier",
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: explosion,
                field: "tfBuildingMultiplier",
                defaultValue: 1,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            logger.indent("Validating radii", () => {
                const errorPath2 = tester.createPath(errorPath, "radii");

                validators.numericInterval(
                    errorPath2,
                    explosion.radius,
                    {
                        globalMin: { value: 0, include: true }
                    }
                );
            });

            logger.indent("Validating camera shake", () => {
                const errorPath2 = tester.createPath(errorPath, "camera shake");

                tester.assertIsPositiveReal({
                    obj: explosion.cameraShake,
                    field: "duration",
                    baseErrorPath: errorPath2
                });

                tester.assertIsPositiveFiniteReal({
                    obj: explosion.cameraShake,
                    field: "intensity",
                    baseErrorPath: errorPath2
                });
            });

            logger.indent("Validating animation", () => {
                const errorPath2 = tester.createPath(errorPath, "animation");

                tester.assertIsPositiveReal({
                    obj: explosion.animation,
                    field: "duration",
                    baseErrorPath: errorPath2
                });

                validators.color(tester.createPath(errorPath2, "tint"), explosion.animation.tint);

                tester.assertIsFiniteRealNumber({
                    obj: explosion.animation,
                    field: "scale",
                    baseErrorPath: errorPath2
                });
            });

            if (explosion.decal !== undefined) {
                tester.assertReferenceExists({
                    obj: explosion,
                    field: "decal",
                    collection: Decals,
                    collectionName: "Decals",
                    baseErrorPath: errorPath
                });
            }

            tester.assertValidOrNPV({
                obj: explosion,
                field: "decalFadeTime",
                defaultValue: Infinity,
                validatorIfPresent(value, errorPath) {
                    tester.assertIsFiniteRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertIsNaturalFiniteNumber({
                obj: explosion,
                field: "shrapnelCount",
                baseErrorPath: errorPath
            });

            logger.indent("Validating ballistics", () => {
                validators.ballistics(
                    tester.createPath(errorPath, "ballistics"),
                    explosion.ballistics
                );
            });

            tester.assertNoPointlessValue({
                obj: explosion,
                field: "tfInflictBleed",
                defaultValue: 0,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: explosion,
                field: "tfInflictAfterburn",
                defaultValue: 0,
                baseErrorPath: errorPath
            });

            const particles = explosion.particles;
            if (particles !== undefined) {
                logger.indent("Validating particles", () => {
                    const errorPath2 = tester.createPath(errorPath, "particles");

                    tester.assertWarn(
                        isArray(particles.frames) && particles.frames.length === 1,
                        "A list of possible frames was given, but said list only had 1 choice",
                        errorPath2
                    );

                    validators.valueSpecifier(
                        tester.createPath(errorPath2, "count"),
                        particles.count,
                        (errorPath, value) => {
                            tester.assertIsNaturalFiniteNumber({
                                value,
                                errorPath
                            });
                        }
                    );

                    tester.assertIsPositiveFiniteReal({
                        obj: particles,
                        field: "lifetime",
                        baseErrorPath: errorPath2
                    });

                    const scale = particles.scale;
                    if (scale !== undefined) {
                        if (typeof scale === "number") {
                            tester.assertIsFiniteRealNumber({
                                obj: particles,
                                field: "scale",
                                baseErrorPath: errorPath2
                            });
                        } else {
                            validators.animated(
                                tester.createPath(errorPath2, "scale"),
                                scale,
                                (errorPath, value) => {
                                    tester.assertIsFiniteRealNumber({
                                        value,
                                        errorPath
                                    });
                                }
                            );
                        }
                    }

                    const rotation = particles.rotation;
                    if (rotation !== undefined) {
                        if (typeof rotation === "number") {
                            tester.assertIsFiniteRealNumber({
                                obj: particles,
                                field: "rotation",
                                baseErrorPath: errorPath2
                            });
                        } else {
                            validators.animated(
                                tester.createPath(errorPath2, "rotation"),
                                rotation,
                                (errorPath, value) => {
                                    tester.assertIsFiniteRealNumber({
                                        value,
                                        errorPath
                                    });
                                }
                            );
                        }
                    }

                    const alpha = particles.alpha;
                    if (alpha !== undefined) {
                        if (typeof alpha === "number") {
                            tester.assertInBounds({
                                obj: particles,
                                field: "alpha",
                                min: 0,
                                max: 1,
                                includeMin: true,
                                includeMax: false,
                                baseErrorPath: errorPath2
                            });
                        } else {
                            validators.animated(
                                tester.createPath(errorPath2, "alpha"),
                                alpha,
                                (errorPath, value) => {
                                    tester.assertInBounds({
                                        value,
                                        min: 0,
                                        max: 1,
                                        includeMin: true,
                                        includeMax: false,
                                        errorPath
                                    });
                                }
                            );
                        }
                    }

                    const tint = particles.tint;
                    if (tint !== undefined) {
                        if (typeof tint === "number") {
                            validators.color(
                                tester.createPath(errorPath2, "field 'color'"),
                                tint
                            );
                        } else {
                            tester.assertInBounds({
                                obj: tint,
                                field: "saturation",
                                min: 0,
                                max: 100,
                                includeMin: true,
                                includeMax: true,
                                baseErrorPath: errorPath2
                            });

                            tester.assertInBounds({
                                obj: tint,
                                field: "lightness",
                                min: 0,
                                max: 100,
                                includeMin: true,
                                includeMax: true,
                                baseErrorPath: errorPath2
                            });
                        }
                    }

                    validators.valueSpecifier(
                        tester.createPath(errorPath2, "speed"),
                        particles.speed,
                        (errorPath, value) => {
                            tester.assertIsNaturalFiniteNumber({
                                value,
                                errorPath
                            });
                        }
                    );

                    tester.assertValidOrNPV({
                        obj: particles,
                        field: "spawnRadius",
                        defaultValue: 0,
                        validatorIfPresent(value, errorPath) {
                            tester.assertIsPositiveReal({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertIsFiniteRealNumber({
                        obj: particles,
                        field: "zIndex",
                        baseErrorPath: errorPath2
                    });
                });
            }
        });
    }
});

logger.indent("Validating guns", () => {
    tester.assertNoDuplicateIDStrings(Guns.definitions, "Guns", "guns");

    for (const gun of Guns) {
        const errorPath = tester.createPath("guns", `gun '${gun.idString}'`);

        logger.indent(`Validating gun '${gun.idString}'`, () => {
            validators.inventoryItemBase(errorPath, gun);

            tester.assertReferenceExistsArray({
                obj: gun,
                field: "ammoType",
                collection: Ammos.definitions,
                collectionName: "Ammos",
                baseErrorPath: errorPath
            });

            tester.assertIsNaturalFiniteNumber({
                obj: gun,
                field: "ammoSpawnAmount",
                baseErrorPath: errorPath
            });

            if (gun.spawnScope !== undefined) {
                tester.assertReferenceExistsArray({
                    obj: gun,
                    field: "spawnScope",
                    collection: Scopes.definitions,
                    collectionName: "Scopes",
                    baseErrorPath: errorPath
                });
            }

            tester.assertIsNaturalFiniteNumber({
                obj: gun,
                field: "capacity",
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: gun,
                field: "extendedCapacity",
                defaultValue: gun.capacity,
                validatorIfPresent: (extended, errorPath) => {
                    tester.assertIsNaturalFiniteNumber({
                        value: extended,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: gun,
                field: "reloadTime",
                baseErrorPath: errorPath
            });

            if (gun.shotsPerReload !== undefined) {
                tester.assertIntAndInBounds({
                    obj: gun,
                    field: "shotsPerReload",
                    min: 1,
                    max: gun.capacity,
                    includeMin: true,
                    includeMax: true,
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: gun,
                field: "infiniteAmmo",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveFiniteReal({
                obj: gun,
                field: "fireDelay",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveFiniteReal({
                obj: gun,
                field: "switchDelay",
                baseErrorPath: errorPath
            });

            if (gun.fireDelayAlt !== undefined) {
                tester.assertIsPositiveFiniteReal({
                    obj: gun,
                    field: "fireDelayAlt",
                    baseErrorPath: errorPath
                });
            }

            tester.assertIsFiniteRealNumber({
                obj: gun,
                field: "recoilMultiplier",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveFiniteReal({
                obj: gun,
                field: "recoilDuration",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: gun,
                field: "shotSpread",
                baseErrorPath: errorPath
            });

            tester.assertIsRealNumber({
                obj: gun,
                field: "moveSpread",
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: gun,
                field: "consistentPatterning",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (gun.consistentPatterning) {
                tester.assertValidOrNPV({
                    obj: gun,
                    field: "patternDeviation",
                    defaultValue: 0.3,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsRealNumber({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });
            }

            if (gun.bulletOffset !== undefined) {
                tester.assertIsFiniteRealNumber({
                    obj: gun,
                    field: "bulletOffset",
                    baseErrorPath: errorPath
                });
            }

            if (gun.fsaReset) {
                tester.assertIsRealNumber({
                    obj: gun,
                    field: "fsaReset",
                    baseErrorPath: errorPath
                });
            }

            tester.assertValidOrNPV({
                obj: gun,
                field: "jitterRadius",
                defaultValue: 0,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsPositiveReal({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: gun,
                field: "noQuickswitch",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: gun,
                field: "bulletCount",
                defaultValue: 1,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsPositiveFiniteReal({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveFiniteReal({
                obj: gun,
                field: "length",
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: gun,
                field: "shootOnRelease",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: gun,
                field: "noFlechettes",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: gun,
                field: "summonAirdrop",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (gun.isDual) {
                logger.indent("Validating dual attributes", () => {
                    const errorPath2 = tester.createPath(errorPath, "dual properties");

                    tester.assertIsPositiveFiniteReal({
                        obj: gun,
                        field: "leftRightOffset",
                        baseErrorPath: errorPath2
                    });

                    tester.assertReferenceExists({
                        obj: gun,
                        field: "singleVariant",
                        collection: Guns,
                        collectionName: "Guns",
                        baseErrorPath: errorPath2
                    });

                    const singleVar = Loots.fromString<SingleGunNarrowing>(gun.singleVariant);

                    const singleDualPtr = singleVar?.dualVariant;
                    tester.assert(
                        singleDualPtr === gun.idString,
                        `This gun specified weapon '${gun.dualVariant}' as its single form, but that weapon ${singleDualPtr === undefined ? "doesn't exist" : `specified its dual form as being '${singleDualPtr}'`}`,
                        errorPath2
                    );

                    if (singleVar) {
                        tester.assert(
                            !singleVar.isDual,
                            `This gun specified weapon '${gun.dualVariant}' as its single form, but that weapon's 'isDual' flag is set to true`,
                            errorPath2
                        );
                    }
                });
            } else {
                logger.indent("Validating fists", () => {
                    const errorPath2 = tester.createPath(errorPath, "fists");

                    const fists = gun.fists;
                    validators.vector(tester.createPath(errorPath2, "left"), fists.left);
                    validators.vector(tester.createPath(errorPath2, "right"), fists.right);

                    tester.assertIsPositiveReal({
                        obj: fists,
                        field: "animationDuration",
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: fists,
                        field: "leftZIndex",
                        defaultValue: 1,
                        validatorIfPresent: (value, errorPath) => {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: fists,
                        field: "rightZIndex",
                        defaultValue: 1,
                        validatorIfPresent: (value, errorPath) => {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });
                });

                logger.indent("Validating image", () => {
                    const errorPath2 = tester.createPath(errorPath, "image");
                    const image = gun.image;

                    if (!gun.isDual) {
                        validators.vector(tester.createPath(errorPath2, "position"), image.position);
                    }

                    tester.assertValidOrNPV({
                        obj: image,
                        field: "angle",
                        defaultValue: 0,
                        validatorIfPresent: (value, errorPath) => {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: image,
                        field: "zIndex",
                        defaultValue: 2,
                        validatorIfPresent: (value, errorPath) => {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });
                });

                tester.assertValidOrNPV({
                    obj: gun,
                    field: "casingParticles",
                    defaultValue: [],
                    equalityFunction: a => a.length === 0,
                    validatorIfPresent: (casings, errorPath) => {
                        logger.indent("Validating casings", () => {
                            tester.runTestOnArray<NonNullable<SingleGunNarrowing["casingParticles"]>[number]>(
                                casings,
                                (casingSpec, errorPath) => {
                                    validators.vector(tester.createPath(errorPath, "position"), casingSpec.position);

                                    const ammo = Ammos.fromStringSafe(gun.ammoType);
                                    if (ammo !== undefined) {
                                        tester.assertNoPointlessValue({
                                            obj: casingSpec,
                                            field: "frame",
                                            defaultValue: ammo.defaultCasingFrame,
                                            baseErrorPath: errorPath
                                        });
                                    }

                                    tester.assertValidOrNPV({
                                        obj: casingSpec,
                                        field: "count",
                                        defaultValue: 1,
                                        validatorIfPresent: (count, errorPath) => {
                                            tester.assertIsPositiveFiniteReal({
                                                value: count,
                                                errorPath
                                            });
                                        },
                                        baseErrorPath: errorPath
                                    });

                                    tester.assertValidOrNPV({
                                        obj: casingSpec,
                                        field: "ejectionDelay",
                                        defaultValue: 0,
                                        validatorIfPresent: (ejectionDelay, errorPath) => {
                                            tester.assertIsPositiveFiniteReal({
                                                value: ejectionDelay,
                                                errorPath
                                            });
                                        },
                                        baseErrorPath: errorPath
                                    });

                                    tester.assertValidOrNPV({
                                        obj: casingSpec,
                                        field: "velocity",
                                        defaultValue: {},
                                        equalityFunction: a => Object.keys(a).length === 0,
                                        validatorIfPresent: velocity => {
                                            logger.indent("Validating casing velocities", () => {
                                                const errorPathX = tester.createPath(errorPath, "velocity", "x");
                                                const errorPathY = tester.createPath(errorPath, "velocity", "y");

                                                tester.assertValidOrNPV({
                                                    obj: velocity,
                                                    field: "x",
                                                    defaultValue: {
                                                        min: -2,
                                                        max: 5
                                                    },
                                                    equalityFunction: (a, b) => a.min === b.min && a.max === b.max,
                                                    validatorIfPresent: x => {
                                                        validators.numericInterval(
                                                            errorPathX,
                                                            x,
                                                            {
                                                                globalMin: { value: -Infinity, include: false },
                                                                globalMax: { value: Infinity, include: false },
                                                                allowDegenerateIntervals: false
                                                            }
                                                        );

                                                        tester.assertNoPointlessValue({
                                                            obj: x,
                                                            field: "randomSign",
                                                            defaultValue: false,
                                                            baseErrorPath: errorPathX
                                                        });
                                                    },
                                                    baseErrorPath: errorPathX
                                                });

                                                tester.assertValidOrNPV({
                                                    obj: velocity,
                                                    field: "y",
                                                    defaultValue: {
                                                        min: 10,
                                                        max: 15
                                                    },
                                                    equalityFunction: (a, b) => a.min === b.min && a.max === b.max,
                                                    validatorIfPresent: y => {
                                                        validators.numericInterval(
                                                            errorPathY,
                                                            y,
                                                            {
                                                                globalMin: { value: -Infinity, include: false },
                                                                globalMax: { value: Infinity, include: false },
                                                                allowDegenerateIntervals: false
                                                            }
                                                        );

                                                        tester.assertNoPointlessValue({
                                                            obj: y,
                                                            field: "randomSign",
                                                            defaultValue: false,
                                                            baseErrorPath: errorPathY
                                                        });
                                                    },
                                                    baseErrorPath: errorPathY
                                                });
                                            });
                                        },
                                        baseErrorPath: errorPath
                                    });

                                    tester.assertNoPointlessValue({
                                        obj: casingSpec,
                                        field: "on",
                                        defaultValue: "fire",
                                        baseErrorPath: errorPath
                                    });
                                },
                                tester.createPath(errorPath, "casings")
                            );
                        });
                    },
                    baseErrorPath: errorPath
                });

                const gasParticles = gun.gasParticles;
                if (gasParticles !== undefined) {
                    logger.indent("Validating gas particles", () => {
                        const errorPath2 = tester.createPath(errorPath, "gas particles");

                        tester.assertIsNaturalFiniteNumber({
                            obj: gasParticles,
                            field: "amount",
                            baseErrorPath: errorPath2
                        });

                        validators.minMax(
                            errorPath2,
                            {
                                min: gasParticles.minSize,
                                max: gasParticles.maxSize
                            },
                            (errorPath, value) => {
                                tester.assertIsFiniteRealNumber({
                                    value,
                                    errorPath
                                });
                            }
                        );

                        validators.minMax(
                            errorPath2,
                            {
                                min: gasParticles.minLife,
                                max: gasParticles.maxLife
                            },
                            (errorPath, value) => {
                                tester.assertIsFiniteRealNumber({
                                    value,
                                    errorPath
                                });
                            }
                        );

                        tester.assertIsFiniteRealNumber({
                            obj: gasParticles,
                            field: "spread",
                            baseErrorPath: errorPath
                        });

                        validators.minMax(
                            errorPath2,
                            {
                                min: gasParticles.minSpeed,
                                max: gasParticles.maxSpeed
                            },
                            (errorPath, value) => {
                                tester.assertIsFiniteRealNumber({
                                    value,
                                    errorPath
                                });
                            }
                        );
                    });
                }
            }

            if (gun.dualVariant) {
                tester.assertReferenceExists({
                    field: "dualVariant",
                    obj: gun,
                    collection: Guns,
                    collectionName: "Guns",
                    baseErrorPath: errorPath
                });

                const dualVariant = gun.dualVariant;

                const dualVar = Loots.fromString<DualGunNarrowing>(dualVariant);
                const dualSinglePtr: string | undefined = dualVar?.singleVariant;
                tester.assert(
                    dualSinglePtr === gun.idString,
                    `This gun specified weapon '${dualVariant}' as its dual form, but that weapon ${dualSinglePtr === undefined ? "doesn't exist" : `specified its single form as being '${dualSinglePtr}'`}`,
                    errorPath
                );

                if (dualVar) {
                    tester.assert(
                        dualVar.isDual,
                        `This gun specified weapon '${dualVariant}' as its dual form, but that weapon's 'isDual' flag is set to ${dualVar.isDual}`,
                        errorPath
                    );
                }
            }

            tester.assertNoPointlessValue({
                obj: gun,
                field: "noMuzzleFlash",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            logger.indent("Validating ballistics", () => {
                validators.ballistics(
                    tester.createPath(errorPath, "ballistics"),
                    gun.ballistics
                );
            });

            if (gun.fireMode === FireMode.Burst) {
                logger.indent("Validating burst properties", () => {
                    const errorPath2 = tester.createPath(errorPath, "burst properties");

                    tester.assertIsNaturalFiniteNumber({
                        obj: gun.burstProperties,
                        field: "shotsPerBurst",
                        baseErrorPath: errorPath2
                    });

                    tester.assertIsPositiveReal({
                        obj: gun.burstProperties,
                        field: "burstCooldown",
                        baseErrorPath: errorPath2
                    });
                });
            }

            tester.assertWarn(
                typeof gun.tfTeamSensitive === "object",
                "Dynamic tinting not supported for guns",
                errorPath
            );
        });
    }
});

logger.indent("Validating healing items", () => {
    tester.assertNoDuplicateIDStrings(HealingItems.definitions, "HealingItems", "healing items");

    for (const healingItem of HealingItems) {
        const errorPath = tester.createPath("healing items", `healing item '${healingItem.idString}'`);

        logger.indent(`Validating healing item '${healingItem.idString}'`, () => {
            validators.itemBase(errorPath, healingItem);

            tester.assertIsRealNumber({
                obj: healingItem,
                field: "restoreAmount",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveFiniteReal({
                obj: healingItem,
                field: "useTime",
                baseErrorPath: errorPath
            });

            const effect = healingItem.effect;
            if (effect !== undefined) {
                logger.indent("Validating effect", () => {
                    const errorPath2 = tester.createPath(errorPath, "effects");

                    tester.assertReferenceExists({
                        obj: effect,
                        field: "removePerk",
                        collection: Perks,
                        collectionName: "Perks",
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: effect,
                        field: "restoreAmounts",
                        defaultValue: [],
                        equalityFunction: a => a.length === 0,
                        validatorIfPresent(restoreAmounts, errorPath) {
                            tester.runTestOnArray(
                                restoreAmounts,
                                (heal, errorPath) => {
                                    tester.assertIsRealNumber({
                                        obj: heal,
                                        field: "restoreAmount",
                                        baseErrorPath: errorPath
                                    });
                                },
                                errorPath
                            );
                        },
                        baseErrorPath: errorPath2
                    });
                });
            }

            tester.assertNoPointlessValue({
                obj: healingItem,
                field: "visibility",
                defaultValue: ItemVisibility.Always,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating loots", () => {
    tester.assertNoDuplicateIDStrings(Loots.definitions, "Loots", "loots");
});

logger.indent("Validating map pings", () => {
    tester.assertNoDuplicateIDStrings(MapPings.definitions, "MapPings", "map pings");

    for (const mapPing of MapPings) {
        const errorPath = tester.createPath("map pings", `map ping '${mapPing.idString}'`);

        logger.indent(`Validating map ping '${mapPing.idString}'`, () => {
            validators.color(tester.createPath(errorPath, "field color"), mapPing.color);

            tester.assertIsPositiveReal({
                obj: mapPing,
                field: "lifetime",
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating melees", () => {
    tester.assertNoDuplicateIDStrings(Melees.definitions, "Melees", "melees");

    for (const melee of Melees) {
        const errorPath = tester.createPath("melees", `melee '${melee.idString}'`);

        logger.indent(`Validating melee '${melee.idString}'`, () => {
            validators.inventoryItemBase(errorPath, melee);

            tester.assert(
                melee.fireMode !== FireMode.Burst,
                "A melee weapon's fire mode cannot be FireMode.Burst",
                errorPath
            );

            tester.assertNoPointlessValue({
                obj: melee,
                field: "fireMode",
                defaultValue: FireMode.Single,
                baseErrorPath: errorPath
            });

            tester.assertIsRealNumber({
                obj: melee,
                field: "damage",
                baseErrorPath: errorPath
            });

            tester.assertIsRealNumber({
                obj: melee,
                field: "obstacleMultiplier",
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: melee,
                field: "tfBuildingMultiplier",
                defaultValue: 1,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: melee,
                field: "piercingMultiplier",
                defaultValue: melee.obstacleMultiplier,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: melee,
                field: "stonePiercing",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: melee,
                field: "iceMultiplier",
                defaultValue: 0.01,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: melee,
                field: "hitDelay",
                defaultValue: 0,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsPositiveFiniteReal({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: melee,
                field: "radius",
                baseErrorPath: errorPath
            });

            validators.vector(errorPath, melee.offset);

            tester.assertIsPositiveReal({
                obj: melee,
                field: "cooldown",
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: melee,
                field: "attackCooldown",
                defaultValue: melee.cooldown,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsPositiveReal({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: melee,
                field: "maxTargets",
                defaultValue: 1,
                validatorIfPresent: (value, errorPath) => {
                    tester.assertIsNaturalNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            logger.indent("Validating fists", () => {
                const errorPath2 = tester.createPath(errorPath, "fists");
                const { fists } = melee;

                tester.assertIsPositiveReal({
                    obj: fists,
                    field: "animationDuration",
                    baseErrorPath: errorPath2
                });

                tester.assertNoPointlessValue({
                    obj: fists,
                    field: "randomFist",
                    defaultValue: false,
                    baseErrorPath: errorPath2
                });

                validators.vector(tester.createPath(errorPath2, "left"), fists.left);
                validators.vector(tester.createPath(errorPath2, "right"), fists.right);
            });

            tester.assertNoPointlessValue({
                obj: melee,
                field: "noisy",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (!melee.noisy) {
                tester.assertWarn(
                    "noisyKillfeedFrame" in melee,
                    "Specified 'noisyKillfeedFrame' for non-noisy melee",
                    errorPath
                );
            }

            const image = melee.image;
            if (image !== undefined) {
                logger.indent("Validating image", () => {
                    const errorPath2 = tester.createPath(errorPath, "image");

                    validators.vector(tester.createPath(errorPath2, "position"), image.position);

                    tester.assertValidOrNPV({
                        obj: image,
                        field: "zIndex",
                        defaultValue: 1,
                        validatorIfPresent: (value, errorPath) => {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: image,
                        field: "angle",
                        defaultValue: 0,
                        validatorIfPresent: (angle, errorPath) => {
                            tester.assertIsFiniteRealNumber({
                                value: angle,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: image,
                        field: "pivot",
                        defaultValue: Vec.create(0, 0),
                        equalityFunction: Vec.equals,
                        validatorIfPresent: (value, errorPath) => {
                            validators.vector(errorPath, value);
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: image,
                        field: "lootScale",
                        defaultValue: 1,
                        validatorIfPresent: (lootScale, errorPath) => {
                            tester.assertIsFiniteRealNumber({
                                value: lootScale,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertNoPointlessValue({
                        obj: image,
                        field: "separateWorldImage",
                        defaultValue: false,
                        baseErrorPath: errorPath2
                    });

                    tester.assertNoPointlessValue({
                        obj: image,
                        field: "animated",
                        defaultValue: false,
                        baseErrorPath: errorPath2
                    });
                });
            }

            const animation = melee.animation;
            if (animation !== undefined) {
                logger.indent("Validating animation", () => {
                    tester.runTestOnArray(
                        animation,
                        (frame, errorPath) => {
                            tester.assertIsPositiveFiniteReal({
                                obj: frame,
                                field: "duration",
                                baseErrorPath: errorPath
                            });

                            const fists = frame.fists;
                            logger.indent("Fists", () => {
                                const errorPath2 = tester.createPath(errorPath, "fists");

                                validators.vector(tester.createPath(errorPath2, "left fist"), fists.left);
                                validators.vector(tester.createPath(errorPath2, "right fist"), fists.right);
                            });

                            const image = frame.image;
                            if (image !== undefined) {
                                logger.indent("Image", () => {
                                    const errorPath2 = tester.createPath(errorPath, "image");

                                    validators.vector(tester.createPath(errorPath2, "position"), image.position);
                                    tester.assertIsFiniteRealNumber({
                                        obj: image,
                                        field: "angle",
                                        baseErrorPath: errorPath2
                                    });
                                });
                            }
                        },
                        tester.createPath(errorPath, "animation")
                    );
                });
            }

            const reflectiveSurface = melee.reflectiveSurface;
            if (reflectiveSurface !== undefined) {
                logger.indent("Validating reflective surface", () => {
                    validators.vector(tester.createPath(errorPath, "reflective surface", "point A"), reflectiveSurface.pointA);
                    validators.vector(tester.createPath(errorPath, "reflective surface", "point B"), reflectiveSurface.pointB);
                });
            }

            const onBack = melee.onBack;
            if (onBack !== undefined) {
                logger.indent("Validating 'on back' data", () => {
                    const errorPath2 = tester.createPath(errorPath, "'on back' data");

                    tester.assertIsFiniteRealNumber({
                        obj: onBack,
                        field: "angle",
                        baseErrorPath: errorPath2
                    });

                    validators.vector(tester.createPath(errorPath2, "position"), onBack.position);

                    const reflectiveSurface = onBack.reflectiveSurface;
                    if (reflectiveSurface !== undefined) {
                        logger.indent("Validating reflective surface", () => {
                            validators.vector(tester.createPath(errorPath2, "reflective surface", "point A"), reflectiveSurface.pointA);
                            validators.vector(tester.createPath(errorPath2, "reflective surface", "point B"), reflectiveSurface.pointB);
                        });
                    }
                });
            }

            if (melee.onHitExplosion !== undefined) {
                tester.assertReferenceExists({
                    obj: melee,
                    field: "onHitExplosion",
                    collection: Explosions,
                    collectionName: "Explosions",
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: melee,
                field: "tfIsWrench",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: melee,
                field: "tfMakeMini",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertWarn(
                typeof melee.tfTeamSensitive === "object",
                "Dynamic tinting not supported for melee weapons",
                errorPath
            );
        });
    }
});

logger.indent("Validating modes", () => {
    for (const [name, mode] of Object.entries(Modes)) {
        logger.indent(`Validating mode '${name}'`, () => {
            const errorPath = tester.createPath("modes", `mode '${name}'`);

            // no validator for Pixi.ColorSource lol
            // logger.indent("Validating colors", () => {
            //     const errorPath2 = tester.createPath(errorPath, "colors");
            //     for (const [name, color] of Object.entries(mode.colors)) {
            //         validators.color(
            //             tester.createPath(errorPath2, name),
            //             color
            //         );
            //     }
            // });

            const { foundDupes, dupes } = findDupes(mode.spriteSheets);
            tester.assertWarn(
                foundDupes,
                `Duplicate spritesheet names: ${Object.entries(dupes).map(([k, v]) => `'${k}' => ${v} times`).join("; ")}`,
                errorPath
            );

            logger.indent("Validating sounds", () => {
                const sounds = mode.sounds;
                const errorPath2 = tester.createPath(errorPath, "sounds");

                tester.assertNoPointlessValue({
                    obj: sounds,
                    field: "replaceMenuMusic",
                    defaultValue: false,
                    baseErrorPath: errorPath2
                });

                tester.assertNoPointlessValue({
                    obj: sounds,
                    field: "foldersToLoad",
                    defaultValue: [],
                    equalityFunction: a => a.length === 0,
                    baseErrorPath: errorPath2
                });
            });

            if (mode.defaultScope !== undefined) {
                tester.assertReferenceExists({
                    obj: mode,
                    field: "defaultScope",
                    collection: Scopes,
                    collectionName: "Scopes",
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: mode,
                field: "obstacleVariants",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: mode,
                field: "darkShaders",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            const particleEffects = mode.particleEffects;
            if (particleEffects !== undefined) {
                logger.indent("Validating particle effects", () => {
                    const errorPath2 = tester.createPath(errorPath, "particle fx");

                    if (typeof particleEffects.frames !== "string") {
                        const length = particleEffects.frames.length;
                        tester.assert(
                            length !== 0,
                            "Empty array specified for particle frames",
                            errorPath2
                        );

                        tester.assertWarn(
                            length === 1,
                            "Single-element array specified for particle frames",
                            errorPath2
                        );
                    }

                    tester.assertIsPositiveReal({
                        obj: particleEffects,
                        field: "delay",
                        baseErrorPath: errorPath2
                    });

                    tester.assertWarn(
                        particleEffects.tint !== undefined,
                        "Field 'tint' is not currently used",
                        errorPath2
                    );

                    tester.assertNoPointlessValue({
                        obj: particleEffects,
                        field: "gravity",
                        defaultValue: false,
                        baseErrorPath: errorPath2
                    });
                });

                tester.assertNoPointlessValue({
                    obj: mode,
                    field: "specialLogo",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: mode,
                    field: "weaponSwap",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: mode,
                    field: "plumpkinGrenades",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });
            }
        });
    }
});

logger.indent("Validating obstacles", () => {
    tester.assertNoDuplicateIDStrings(Obstacles.definitions, "Obstacles", "obstacles");

    for (const obstacle of Obstacles.definitions) {
        const errorPath = tester.createPath("obstacles", `obstacle '${obstacle.idString}'`);

        logger.indent(`Validating obstacle '${obstacle.idString}'`, () => {
            tester.assertIsPositiveReal({
                obj: obstacle,
                field: "health",
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "indestructible",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "impenetrable",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noHitEffect",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noDestroyEffect",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noResidue",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "invisible",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "hideOnMap",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            const scale = obstacle.scale;
            if (scale !== undefined) {
                logger.indent("Validating scaling", () => {
                    const errorPath2 = tester.createPath(errorPath, "scaling");

                    validators.numericInterval(
                        errorPath2,
                        { min: scale.spawnMin, max: scale.spawnMax },
                        {
                            globalMin: { value: -Infinity, include: false },
                            globalMax: { value: Infinity, include: false },
                            allowDegenerateIntervals: true
                        }
                    );

                    tester.assertIsFiniteRealNumber({
                        obj: scale,
                        field: "destroy",
                        baseErrorPath: errorPath2
                    });
                });
            }

            validators.hitbox(tester.createPath(errorPath, "hitbox"), obstacle.hitbox);

            if (obstacle.spawnHitbox !== undefined) {
                validators.hitbox(tester.createPath(errorPath, "spawn hitbox"), obstacle.spawnHitbox);
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noCollisions",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noCollisionAfterDestroyed",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertWarn(
                ("noCollisionAfterDestroyed" in obstacle) && !(obstacle.isWindow ?? false),
                "Specifying 'noCollisionAfterDestroyed' for obstacles whose role is not 'Window' is pointless",
                errorPath
            );

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "pallet",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noDestroyEffect",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (obstacle.variations !== undefined) {
                tester.assertIntAndInBounds({
                    obj: obstacle,
                    field: "variations",
                    min: 0,
                    max: 8,
                    includeMin: true,
                    baseErrorPath: errorPath
                });
            }

            if (obstacle.particleVariations !== undefined) {
                tester.assertIsNaturalFiniteNumber({
                    obj: obstacle,
                    field: "particleVariations",
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "zIndex",
                defaultValue: ZIndexes.ObstaclesLayer1,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "spawnWithWaterOverlay",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            const waterOverlay = obstacle.waterOverlay;
            if (waterOverlay !== undefined) {
                logger.indent("Validating water overlay", () => {
                    const errorPath2 = tester.createPath(errorPath, "water overlay");

                    tester.assertIsFiniteRealNumber({
                        obj: waterOverlay,
                        field: "scaleX",
                        baseErrorPath: errorPath2
                    });

                    tester.assertIsFiniteRealNumber({
                        obj: waterOverlay,
                        field: "scaleY",
                        baseErrorPath: errorPath2
                    });
                });
            }

            tester.assertValidOrNPV({
                obj: obstacle,
                field: "graphics",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                validatorIfPresent(graphics, errorPath) {
                    logger.indent("Validating graphics", () => {
                        tester.runTestOnArray(
                            graphics,
                            (value, errorPath) => {
                                validators.buildingGraphics(errorPath, value);
                            },
                            tester.createPath(errorPath, "graphics")
                        );
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "graphicsZIndex",
                defaultValue: ZIndexes.ObstaclesLayer1,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "allowFlyover",
                defaultValue: FlyoverPref.Sometimes,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "visibleFromLayers",
                defaultValue: Layers.Adjacent,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "hasLoot",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: obstacle,
                field: "lootTable",
                defaultValue: obstacle.idString,
                validatorIfPresent: (lootTable, errorPath) => {
                    if (obstacle.hasLoot || obstacle.spawnWithLoot) {
                        tester.assertReferenceExistsObject({
                            value: lootTable,
                            collection: LootTables.normal,
                            collectionName: "LootTables",
                            errorPath
                        });
                    }
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "spawnWithLoot",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (obstacle.explosion !== undefined) {
                tester.assertReferenceExists({
                    obj: obstacle,
                    field: "explosion",
                    collection: Explosions,
                    collectionName: "Explosions",
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "detector",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noMeleeCollision",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noBulletCollision",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "reflectBullets",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: obstacle,
                field: "hitSoundVariations",
                defaultValue: 1,
                validatorIfPresent(value, errorPath) {
                    tester.assertIntAndInBounds({
                        value,
                        min: 0,
                        max: Infinity,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "noInteractMessage",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "customInteractMessage",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            const weaponSwap = obstacle.weaponSwap;
            if (weaponSwap !== undefined) {
                tester.assertNoPointlessValue({
                    obj: weaponSwap,
                    field: "weighted",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });
                tester.assertNoPointlessValue({
                    obj: weaponSwap,
                    field: "modeRestricted",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "requiresPower",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: obstacle,
                field: "interactionDelay",
                defaultValue: 0,
                validatorIfPresent(value, errorPath) {
                    tester.assertIsPositiveFiniteReal({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            if (obstacle.regenerateAfterDestroyed !== undefined) {
                tester.assertIsPositiveFiniteReal({
                    obj: obstacle,
                    field: "regenerateAfterDestroyed",
                    baseErrorPath: errorPath
                });
            }

            const applyPerkOnDestroy = obstacle.applyPerkOnDestroy;
            if (applyPerkOnDestroy !== undefined) {
                logger.indent("Validating perk on-destroy", () => {
                    const errorPath2 = tester.createPath(errorPath, "perk on-destroy");

                    // is this intended behavior? dunno, but it's not my problem
                    // source: server::Obstacle#damage
                    tester.assertWarn(
                        applyPerkOnDestroy.mode === undefined,
                        "Setting 'mode' to 'undefined' guarantees that the perk is never applied",
                        errorPath2
                    );

                    tester.assertReferenceExists({
                        obj: applyPerkOnDestroy,
                        field: "perk",
                        collection: Perks,
                        collectionName: "Perks",
                        baseErrorPath: errorPath2
                    });

                    tester.assertWarn(
                        applyPerkOnDestroy.chance === 0,
                        "Setting 'chance' to '0' guarantees that the perk is never applied",
                        errorPath2
                    );

                    tester.assertInBounds({
                        obj: applyPerkOnDestroy,
                        field: "chance",
                        min: 0,
                        max: 1,
                        includeMin: true,
                        includeMax: true,
                        baseErrorPath: errorPath2
                    });
                });
            }

            const mount = obstacle.gunMount;
            if (mount !== undefined) {
                const errorPath2 = tester.createPath(errorPath, "weapon mount");
                logger.indent("Validating weapon mount", () => {
                    tester.assertReferenceExists({
                        ...(
                            mount.type === "gun"
                                ? {
                                    value: mount.weapon.replace("_world", ""),
                                    collection: Guns,
                                    collectionName: "Guns"
                                }
                                : {
                                    value: mount.weapon,
                                    collection: Melees,
                                    collectionName: "Melees"
                                }
                        ),
                        errorPath: tester.createPath(errorPath2, "field 'weapon'")
                    });
                });
            }

            tester.assertWarn(
                (obstacle.noResidue ?? false) && obstacle.frames?.residue !== undefined,
                `Obstacle '${obstacle.idString}' specified a residue image, but also specified the 'noResidue' attribute.`,
                errorPath
            );

            tester.assertWarn(
                (obstacle.invisible ?? false) && obstacle.frames?.base !== undefined,
                `Obstacle '${obstacle.idString}' specified a base image, but also specified the 'invisible' attribute.`,
                errorPath
            );

            tester.assertWarn(
                !obstacle.isActivatable && obstacle.frames?.activated !== undefined,
                `Obstacle '${obstacle.idString}' specified an 'activated' image, but also specified a role of Activatable.`,
                errorPath
            );

            tester.assertWarn(
                !obstacle.isTree && obstacle.frames?.leaves !== undefined,
                `Obstacle '${obstacle.idString}' specified a 'leaves' image, but is not a tree.`,
                errorPath
            );

            tester.assertWarn(
                !obstacle.isDoor && obstacle.frames?.opened !== undefined,
                `Obstacle '${obstacle.idString}' specified an 'opened' image, but is not a door`,
                errorPath
            );

            tester.assertWarn(
                !obstacle.requiresPower && obstacle.frames?.powered !== undefined,
                `Obstacle '${obstacle.idString}' specified an 'powered' image, but doesn't require power`,
                errorPath
            );

            tester.assertWarn(
                !obstacle.isDoor && obstacle.frames?.powered !== undefined,
                `Obstacle '${obstacle.idString}' specified an 'powered' image, but isn't a door`,
                errorPath
            );

            const glow = obstacle.glow;
            if (glow !== undefined) {
                logger.indent("Validating glow", () => {
                    const errorPath2 = tester.createPath(errorPath, "glow");
                    tester.assertValidOrNPV({
                        obj: glow,
                        field: "position",
                        validatorIfPresent: (position, errorPath) => {
                            validators.vector(errorPath, position);
                        },
                        defaultValue: Vec.create(0, 0),
                        equalityFunction: Vec.equals,
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: glow,
                        field: "tint",
                        validatorIfPresent: (tint, errorPath) => {
                            validators.color(errorPath, tint);
                        },
                        defaultValue: 0xFFFFFF,
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: glow,
                        field: "scale",
                        validatorIfPresent: (scale, errorPath) => {
                            tester.assertIsFiniteRealNumber({
                                value: scale,
                                errorPath
                            });
                        },
                        defaultValue: 1,
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: glow,
                        field: "alpha",
                        validatorIfPresent: (alpha, errorPath) => {
                            tester.assertInBounds({
                                value: alpha,
                                min: 0,
                                max: 1,
                                includeMin: true,
                                includeMax: true,
                                errorPath
                            });
                        },
                        defaultValue: 1,
                        baseErrorPath: errorPath2
                    });

                    const scaleAnim = glow.scaleAnim;
                    if (scaleAnim !== undefined) {
                        logger.indent("Validating scale anim", () => {
                            const errorPath3 = tester.createPath(errorPath2, "scale anim");

                            tester.assertIsFiniteRealNumber({
                                obj: scaleAnim,
                                field: "to",
                                baseErrorPath: errorPath3
                            });

                            tester.assert(
                                scaleAnim.to !== glow.scale,
                                "scaleAnim target is identical to normal scale",
                                errorPath3
                            );

                            tester.assertIsPositiveFiniteReal({
                                obj: scaleAnim,
                                field: "duration",
                                baseErrorPath: errorPath3
                            });
                        });
                    }

                    const flicker = glow.flicker;
                    if (flicker !== undefined) {
                        logger.indent("Validating flicker", () => {
                            const errorPath3 = tester.createPath(errorPath2, "scale anim");

                            tester.assertNoPointlessValue({
                                obj: flicker,
                                field: "chance",
                                defaultValue: 0,
                                baseErrorPath: errorPath3
                            });

                            tester.assertInBounds({
                                obj: flicker,
                                field: "chance",
                                min: 0,
                                max: 1,
                                includeMin: true,
                                includeMax: true,
                                baseErrorPath: errorPath3
                            });

                            tester.assertIsPositiveFiniteReal({
                                obj: flicker,
                                field: "strength",
                                baseErrorPath: errorPath3
                            });

                            tester.assertIsPositiveFiniteReal({
                                obj: flicker,
                                field: "interval",
                                baseErrorPath: errorPath3
                            });
                        });
                    }
                });
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "navNodeIgnore",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "spawnMode",
                defaultValue: MapObjectSpawnMode.Grass,
                baseErrorPath: errorPath
            });

            if (obstacle.tint !== undefined) {
                validators.color(tester.createPath(errorPath, "tint"), obstacle.tint);
            }

            if (obstacle.particlesOnDestroy !== undefined) {
                tester.assertReferenceExists({
                    obj: obstacle,
                    field: "particlesOnDestroy",
                    collection: SyncedParticles,
                    collectionName: "SyncedParticles",
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "additionalDestroySounds",
                defaultValue: [],
                equalityFunction: a => a.length === 0,
                baseErrorPath: errorPath
            });

            const sound = obstacle.sound;
            if (sound !== undefined) {
                logger.indent("Validating sounds", () => {
                    const errorPath2 = tester.createPath(errorPath, "sounds");

                    tester.assertValidOrNPV({
                        obj: sound,
                        field: "maxRange",
                        defaultValue: 256,
                        validatorIfPresent(value, errorPath) {
                            tester.assertIsPositiveFiniteReal({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: sound,
                        field: "falloff",
                        defaultValue: 1,
                        validatorIfPresent(value, errorPath) {
                            tester.assertIsPositiveFiniteReal({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });
                });
            }

            const enum ObstacleSpecialRoles {
                Tree = "tree",
                Door = "door",
                Wall = "wall",
                Window = "window",
                Stair = "stair",
                Activatable = "activatable"
            }

            const roles: ObstacleSpecialRoles[] = [];
            switch (true) {
                case obstacle.isTree: {
                    roles.push(ObstacleSpecialRoles.Tree);
                    break;
                }
                case obstacle.isDoor: {
                    roles.push(ObstacleSpecialRoles.Door);
                    break;
                }
                case obstacle.isActivatable: {
                    roles.push(ObstacleSpecialRoles.Activatable);
                    break;
                }
                case obstacle.isStair: {
                    roles.push(ObstacleSpecialRoles.Stair);
                    break;
                }
                case obstacle.isWindow: {
                    roles.push(ObstacleSpecialRoles.Window);
                    break;
                }
                case obstacle.isWall: {
                    roles.push(ObstacleSpecialRoles.Wall);
                    break;
                }
            }

            tester.assert(
                roles.length <= 1,
                `Multiple roles specified (${roles.join(", ")})`,
                errorPath
            );

            const role: ObstacleSpecialRoles | undefined = roles[0];

            if (role !== undefined) {
                logger.indent("Validating role-specific fields", () => {
                    tester.assert(
                        obstacle.isTree || obstacle.rotationMode !== RotationMode.Full,
                        `An obstacle whose role is '${role}' cannot specify a rotation mode of 'Full'`,
                        errorPath
                    );

                    switch (true) {
                        case obstacle.isTree: {
                            tester.assertWarn(
                                (obstacle.leavesVariations !== undefined) && (obstacle.frames?.leaves === undefined),
                                "Specified 'leavesVariations', but frames.leaves is 'undefined'",
                                errorPath
                            );

                            tester.assertWarn(
                                obstacle.trunkVariations === 0,
                                "Setting trunkVariations to 0 is the same as setting it to undefined",
                                errorPath
                            );

                            tester.assertWarn(
                                obstacle.leavesVariations === 0,
                                "Setting leavesVariations to 0 is the same as setting it to undefined",
                                errorPath
                            );

                            if (obstacle.variations === undefined) {
                                tester.assertWarn(
                                    obstacle.trunkVariations !== undefined,
                                    "Tree has 'undefined' variations, but has trunk variations",
                                    errorPath
                                );

                                tester.assertWarn(
                                    obstacle.leavesVariations !== undefined,
                                    "Tree has 'undefined' variations, but has leaf variations",
                                    errorPath
                                );
                            } else {
                                // only for this calculation, undefined is the same as 1
                                const effTrunkVariations = obstacle.trunkVariations ?? 1;
                                const effLeafVariations = obstacle.leavesVariations ?? 1;

                                tester.assertWarn(
                                    effTrunkVariations * effLeafVariations !== obstacle.variations,
                                    `Trunk variations and leaf variations don't multiply to total variations (${effTrunkVariations} * ${effLeafVariations} ≠ ${obstacle.variations})`,
                                    errorPath
                                );

                                // for both parameters, 'undefined' causes trunk images to not be suffixed,
                                // whereas '1' causes them to be suffixed
                                // leaf images are suffixed if variations !== undefined
                                // how confusing
                            }

                            const treeFade = obstacle.tree;
                            if (treeFade !== undefined) {
                                logger.indent("Validating tree fade", () => {
                                    const errorPath2 = tester.createPath(errorPath, "tree fade");

                                    // default values taken from client::Game#tick
                                    const defaultMinDist = 32;
                                    const defaultMaxDist = 729;

                                    tester.assertNoPointlessValue({
                                        obj: treeFade,
                                        field: "minDist",
                                        defaultValue: defaultMinDist,
                                        baseErrorPath: errorPath
                                    });

                                    tester.assertNoPointlessValue({
                                        obj: treeFade,
                                        field: "maxDist",
                                        defaultValue: defaultMaxDist,
                                        baseErrorPath: errorPath
                                    });

                                    validators.minMax(
                                        errorPath2,
                                        {
                                            min: treeFade.minDist ?? defaultMinDist,
                                            max: treeFade.maxDist ?? defaultMaxDist
                                        },
                                        (errorPath, value) => {
                                            tester.assertIsPositiveFiniteReal({
                                                value,
                                                errorPath
                                            });
                                        }
                                    );

                                    tester.assertValidOrNPV({
                                        obj: treeFade,
                                        field: "trunkMinAlpha",
                                        defaultValue: 0.8,
                                        validatorIfPresent(value, errorPath) {
                                            tester.assertInBounds({
                                                value,
                                                min: 0,
                                                max: 1,
                                                includeMin: true,
                                                includeMax: true,
                                                errorPath
                                            });
                                        },
                                        baseErrorPath: errorPath2
                                    });

                                    tester.assertValidOrNPV({
                                        obj: treeFade,
                                        field: "leavesMinAlpha",
                                        defaultValue: 0.35,
                                        validatorIfPresent(value, errorPath) {
                                            tester.assertInBounds({
                                                value,
                                                min: 0,
                                                max: 1,
                                                includeMin: true,
                                                includeMax: true,
                                                errorPath
                                            });
                                        },
                                        baseErrorPath: errorPath2
                                    });
                                });
                            }
                            break;
                        }
                        case obstacle.isDoor: {
                            if (obstacle.operationStyle !== "slide") {
                                validators.vector(tester.createPath(errorPath, "hinge offset"), obstacle.hingeOffset);
                            } else {
                                tester.assertInBounds({
                                    obj: obstacle,
                                    field: "slideFactor",
                                    min: 0,
                                    max: 1,
                                    includeMin: true,
                                    includeMax: true,
                                    baseErrorPath: errorPath
                                });
                            }

                            tester.assertNoPointlessValue({
                                obj: obstacle,
                                field: "locked",
                                defaultValue: false,
                                baseErrorPath: errorPath
                            });

                            tester.assertNoPointlessValue({
                                obj: obstacle,
                                field: "openOnce",
                                defaultValue: false,
                                baseErrorPath: errorPath
                            });

                            tester.assertNoPointlessValue({
                                obj: obstacle,
                                field: "automatic",
                                defaultValue: false,
                                baseErrorPath: errorPath
                            });

                            tester.assertNoPointlessValue({
                                obj: obstacle,
                                field: "hideWhenOpen",
                                defaultValue: false,
                                baseErrorPath: errorPath
                            });

                            tester.assertValidOrNPV({
                                obj: obstacle,
                                field: "animationDuration",
                                defaultValue: 0,
                                validatorIfPresent: (animationDuration, errorPath) => {
                                    tester.assertIsPositiveReal({
                                        value: animationDuration,
                                        errorPath
                                    });
                                },
                                baseErrorPath: errorPath
                            });

                            break;
                        }
                        case obstacle.isActivatable: {
                            if (obstacle.sound !== undefined) {
                                const errorPath2 = tester.createPath(errorPath, "sound");

                                if (obstacle.sound.maxRange !== undefined) {
                                    tester.assertIsPositiveReal({
                                        obj: obstacle.sound,
                                        field: "maxRange",
                                        baseErrorPath: errorPath2
                                    });
                                }

                                if (obstacle.sound.falloff !== undefined) {
                                    tester.assertIsPositiveReal({
                                        obj: obstacle.sound,
                                        field: "falloff",
                                        baseErrorPath: errorPath2
                                    });
                                }
                            }

                            if (obstacle.requiredItem !== undefined) {
                                tester.assertReferenceExists({
                                    obj: obstacle,
                                    field: "requiredItem",
                                    collection: Loots,
                                    collectionName: "Loots",
                                    baseErrorPath: errorPath
                                });
                            }

                            tester.assertNoPointlessValue({
                                obj: obstacle,
                                field: "emitParticles",
                                defaultValue: false,
                                baseErrorPath: errorPath
                            });

                            const replacement = obstacle.replaceWith;
                            if (replacement !== undefined) {
                                logger.indent("Validating replacement", () => {
                                    const errorPath2 = tester.createPath(errorPath, "replacement");

                                    const obstacles: Array<string | typeof NullString> = typeof replacement.idString === "string"
                                        ? [replacement.idString]
                                        : Object.keys(replacement.idString);

                                    tester.assertWarn(
                                        typeof replacement.idString === "object" && Object.keys(replacement.idString).length === 1,
                                        "Specifying a random obstacle is pointless if only one option is given",
                                        errorPath2
                                    );

                                    const {
                                        foundDupes,
                                        dupes
                                    } = findDupes(obstacles);

                                    tester.assertWarn(
                                        foundDupes,
                                        `Contained duplicate obstacle entries: ${Object.entries(dupes).map(([k, v]) => `'${k}' => ${v} times`).join("; ")}`,
                                        errorPath2
                                    );

                                    for (const idString of obstacles) {
                                        if (idString === NullString) continue;
                                        logger.indent(`Validating '${idString}'`, () => {
                                            tester.assertReferenceExists({
                                                value: idString,
                                                collection: Obstacles,
                                                collectionName: "Obstacles",
                                                errorPath: errorPath2
                                            });
                                        });
                                    }

                                    tester.assertIsPositiveFiniteReal({
                                        obj: replacement,
                                        field: "delay",
                                        baseErrorPath: errorPath2
                                    });
                                });
                            }
                            break;
                        }
                        case obstacle.isStair: {
                            tester.assert(
                                obstacle.activeEdges.high !== obstacle.activeEdges.low,
                                "Stair obstacle specified both high and low edge at the same spot",
                                errorPath
                            );

                            // invalid hitboxes shouldn't type-check, but this is more of a sanity check thing
                            const hitbox = obstacle.hitbox;
                            tester.assert(
                                hitbox.type === HitboxType.Rect || hitbox instanceof RectangleHitbox,
                                `Stair obstacle must have a rectangular hitbox (received hitbox of type ${HitboxType[hitbox.type] ?? hitbox.constructor?.name})`,
                                errorPath
                            );
                            break;
                        }
                        case obstacle.isWindow: {
                            break;
                        }
                        case obstacle.isWall: {
                            break;
                        }
                    }
                });
            }

            tester.assertNoPointlessValue({
                obj: obstacle,
                field: "useWallGphx",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            const useWallGphx = obstacle.useWallGphx;
            tester.assert(
                !obstacle.graphics?.length || !useWallGphx,
                "'useWallGphx' is ignored because this obstacle specified 'graphics'",
                errorPath
            );

            if (useWallGphx) {
                logger.indent("Validating wall graphics", () => {
                    const errorPath2 = tester.createPath(errorPath, "wall graphics");

                    validators.color(tester.createPath(errorPath2, "color"), obstacle.wall.color);
                    validators.color(tester.createPath(errorPath2, "border color"), obstacle.wall.borderColor);
                });
            }
        });
    }
});

logger.indent("Validating perks", () => {
    tester.assertNoDuplicateIDStrings(Perks.definitions, "Perks", "perks");

    for (const perk of Perks) {
        const errorPath = tester.createPath("perks", `perk '${perk.idString}'`);

        logger.indent(`Validating perk '${perk.idString}'`, () => {
            validators.itemBase(errorPath, perk);

            if (perk.updateInterval !== undefined) {
                tester.assertIsPositiveReal({
                    obj: perk,
                    field: "updateInterval",
                    baseErrorPath: errorPath
                });
            }

            tester.assertNoPointlessValue({
                obj: perk,
                field: "noSwap",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: perk,
                field: "alwaysAllowSwap",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertWarn(
                (perk.alwaysAllowSwap && perk.noSwap) === true,
                "'allowAlwaysSwap' and 'noSwap' both specified (noSwap has priority)",
                errorPath
            );

            tester.assertNoPointlessValue({
                obj: perk,
                field: "plumpkinGambleIgnore",
                defaultValue: false,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating scopes", () => {
    tester.assertNoDuplicateIDStrings(Scopes.definitions, "Scopes", "scopes");

    for (const scope of Scopes) {
        const errorPath = tester.createPath("scopes", `scope '${scope.idString}'`);

        logger.indent(`Validating scope '${scope.idString}'`, () => {
            validators.itemBase(errorPath, scope);

            tester.assertIsPositiveFiniteReal({
                obj: scope,
                field: "zoomLevel",
                baseErrorPath: errorPath
            });
        });
    }

    tester.assert(
        DEFAULT_SCOPE !== undefined,
        "Default scope is undefined (definitions list is empty)",
        tester.createPath("scopes")
    );
});

logger.indent("Validating skins", () => {
    tester.assertNoDuplicateIDStrings(Skins.definitions, "Skins", "skins");

    for (const skin of Skins) {
        const errorPath = tester.createPath("skins", `skin '${skin.idString}'`);

        logger.indent(`Validating skin '${skin.idString}'`, () => {
            validators.itemBase(errorPath, skin);

            if (skin.backpackTint !== undefined) {
                validators.color(tester.createPath(errorPath, "backpack tint"), skin.backpackTint);
            }

            tester.assertNoPointlessValue({
                obj: skin,
                field: "hideFromLoadout",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: skin,
                field: "grassTint",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (skin.baseTint !== undefined) {
                validators.color(tester.createPath(errorPath, "field baseTint"), skin.baseTint);
            }

            if (skin.fistTint !== undefined) {
                validators.color(tester.createPath(errorPath, "field fistTint"), skin.fistTint);
            }

            if (skin.backpackTint !== undefined) {
                validators.color(tester.createPath(errorPath, "field backpackTint"), skin.backpackTint);
            }

            tester.assertNoPointlessValue({
                obj: skin,
                field: "hideEquipment",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (skin.rolesRequired !== undefined) {
                tester.runTestOnArray(
                    skin.rolesRequired,
                    (role, errorPath) => {
                        tester.assertReferenceExistsObject({
                            value: role,
                            collection: Config.roles,
                            collectionName: "roles",
                            errorPath
                        });
                    },
                    errorPath
                );
            }

            tester.assertNoPointlessValue({
                obj: skin,
                field: "hideBlood",
                defaultValue: false,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating synchronized particles", () => {
    tester.assertNoDuplicateIDStrings(SyncedParticles.definitions, "SynchedParticles", "synchedParticles");

    for (const syncedParticle of SyncedParticles) {
        logger.indent(`Validating synced particle '${syncedParticle.idString}'`, () => {
            const errorPath = tester.createPath("synched particles", `synced particle '${syncedParticle.idString}'`);

            const scale = syncedParticle.scale;
            logger.indent("Validating scaling", () => {
                const errorPath2 = tester.createPath(errorPath, "scale");

                const baseValidator = (errorPath: string, n: number): void => {
                    tester.assertIsFiniteRealNumber({
                        value: n,
                        errorPath
                    });
                };

                if (typeof scale === "object" && "start" in scale) {
                    validators.animated(
                        errorPath2,
                        scale,
                        baseValidator,
                        errorPath => tester.assertNoPointlessValue({
                            obj: scale,
                            field: "easing",
                            defaultValue: "linear",
                            baseErrorPath: errorPath
                        })
                    );
                } else {
                    validators.valueSpecifier(
                        errorPath2,
                        scale,
                        baseValidator
                    );
                }
            });

            const alpha = syncedParticle.alpha;
            logger.indent("Validating opacity", () => {
                const errorPath2 = tester.createPath(errorPath, "alpha");

                const baseValidator = (errorPath: string, n: number): void => {
                    tester.assertInBounds({
                        value: n,
                        min: 0,
                        max: 1,
                        includeMin: true,
                        includeMax: true,
                        errorPath
                    });
                };

                if (typeof alpha === "object" && "start" in alpha) {
                    validators.animated(
                        errorPath2,
                        alpha,
                        baseValidator,
                        errorPath => tester.assertNoPointlessValue({
                            obj: alpha,
                            field: "easing",
                            defaultValue: "linear",
                            baseErrorPath: errorPath
                        })
                    );

                    if (alpha.creatorMult !== undefined) {
                        tester.assertIsPositiveReal({
                            obj: alpha,
                            field: "creatorMult",
                            baseErrorPath: errorPath2
                        });
                    }
                } else {
                    validators.valueSpecifier(
                        errorPath2,
                        alpha,
                        baseValidator
                    );
                }
            });

            const lifetime = syncedParticle.lifetime;
            validators.valueSpecifier(
                errorPath,
                lifetime,
                (errorPath, n) => {
                    tester.assertIsPositiveReal({
                        value: n,
                        errorPath
                    });
                }
            );

            logger.indent("Validating angular velocity", () => {
                const errorPath2 = tester.createPath(errorPath, "angular velocity");

                validators.valueSpecifier(
                    errorPath2,
                    syncedParticle.angularVelocity,
                    (errorPath, angVel) => {
                        tester.assertIsFiniteRealNumber({
                            value: angVel,
                            errorPath
                        });
                    }
                );
            });

            const velocity = syncedParticle.velocity;
            logger.indent("Validating velocity", () => {
                const errorPath2 = tester.createPath(errorPath, "velocity");

                const baseValidator = (errorPath: string, velocity: Vector): void => {
                    validators.vector(errorPath, velocity);
                };

                validators.valueSpecifier(
                    errorPath2,
                    velocity,
                    baseValidator
                );

                tester.assertValidOrNPV({
                    obj: velocity,
                    field: "duration",
                    defaultValue: 0,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsPositiveReal({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath2
                });
            });

            if (syncedParticle.variations !== undefined) {
                tester.assertIntAndInBounds({
                    obj: syncedParticle,
                    field: "variations",
                    min: 0,
                    max: 8,
                    includeMin: true,
                    baseErrorPath: errorPath
                });

                tester.assert(
                    syncedParticle.variationBits === Math.ceil(Math.ceil(syncedParticle.variations)),
                    `Invalid bit count (${syncedParticle.variationBits}) provided for number of variations (${syncedParticle.variations})`,
                    errorPath
                );
            }

            if (syncedParticle.tint !== undefined) {
                validators.color(tester.createPath(errorPath, "field tint"), syncedParticle.tint);
            }

            if (syncedParticle.hitbox !== undefined) {
                logger.indent("Validating hitbox", () => {
                    validators.hitbox(tester.createPath(errorPath, "hitbox"), syncedParticle.hitbox);
                });

                tester.assertNoPointlessValue({
                    obj: syncedParticle,
                    field: "tfExtinguishFire",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertWarn(
                    syncedParticle.snapScopeTo === undefined && syncedParticle.depletePerMs === undefined,
                    "This synced particle specified a hitbox, but nothing happens upon colliding with it",
                    errorPath
                );

                if (syncedParticle.snapScopeTo !== undefined) {
                    tester.assertReferenceExists({
                        obj: syncedParticle,
                        field: "snapScopeTo",
                        collection: Scopes,
                        collectionName: "Scopes",
                        baseErrorPath: errorPath
                    });
                }

                tester.assertValidOrNPV({
                    obj: syncedParticle,
                    field: "scopeOutPreMs",
                    defaultValue: 0,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsPositiveFiniteReal({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });
            }

            const depleters = syncedParticle.depletePerMs;
            if (depleters !== undefined) {
                logger.indent("Validating depleters", () => {
                    const errorPath2 = tester.createPath(errorPath, "depleters");

                    tester.assertValidOrNPV({
                        obj: depleters,
                        field: "health",
                        defaultValue: 0,
                        validatorIfPresent(value, errorPath) {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });

                    tester.assertValidOrNPV({
                        obj: depleters,
                        field: "adrenaline",
                        defaultValue: 0,
                        validatorIfPresent(value, errorPath) {
                            tester.assertIsRealNumber({
                                value,
                                errorPath
                            });
                        },
                        baseErrorPath: errorPath2
                    });
                });
            }

            const spawner = syncedParticle.spawner;
            if (spawner !== undefined) {
                logger.indent("Validating spawner", () => {
                    const errorPath2 = tester.createPath(errorPath, "spawner");

                    tester.assertIsNaturalFiniteNumber({
                        obj: spawner,
                        field: "count",
                        baseErrorPath: errorPath2
                    });

                    tester.assertIsPositiveReal({
                        obj: spawner,
                        field: "radius",
                        baseErrorPath: errorPath2
                    });

                    const staggering = spawner.staggering;
                    if (staggering !== undefined) {
                        logger.indent("Validating stagger", () => {
                            const errorPath3 = tester.createPath(errorPath2, "stagger");

                            tester.assertValidOrNPV({
                                obj: staggering,
                                field: "initialAmount",
                                defaultValue: 0,
                                validatorIfPresent(value, errorPath) {
                                    tester.assertIntAndInBounds({
                                        value,
                                        min: 0,
                                        max: spawner.count,
                                        includeMin: true,
                                        includeMax: true,
                                        errorPath
                                    });
                                },
                                baseErrorPath: errorPath3
                            });

                            tester.assertIsPositiveReal({
                                obj: staggering,
                                field: "delay",
                                baseErrorPath: errorPath3
                            });
                        });
                    }
                });
            }

            tester.assertNoPointlessValue({
                obj: syncedParticle,
                field: "hasCreatorID",
                defaultValue: false,
                baseErrorPath: errorPath
            });
        });
    }
});

logger.indent("Validating throwables", () => {
    tester.assertNoDuplicateIDStrings(Throwables.definitions, "Throwables", "throwable");

    for (const throwable of Throwables) {
        const errorPath = tester.createPath("throwable", `throwable '${throwable.idString}'`);

        logger.indent(`Validating throwable '${throwable.idString}'`, () => {
            validators.inventoryItemBase(errorPath, throwable);

            tester.assertIsFiniteRealNumber({
                obj: throwable,
                field: "fuseTime",
                baseErrorPath: errorPath
            });

            tester.assertIsFiniteRealNumber({
                obj: throwable,
                field: "cookTime",
                baseErrorPath: errorPath
            });

            tester.assertIsFiniteRealNumber({
                obj: throwable,
                field: "throwTime",
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: throwable,
                field: "fireDelay",
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: throwable,
                field: "noSkin",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            if (throwable.health !== undefined) {
                tester.assertIsPositiveReal({
                    obj: throwable,
                    field: "health",
                    baseErrorPath: errorPath
                });
            }

            tester.assertIsFiniteRealNumber({
                obj: throwable,
                field: "cookSpeedMultiplier",
                baseErrorPath: errorPath
            });

            logger.indent("Validating physics", () => {
                const physics = throwable.physics;

                tester.assertInBounds({
                    obj: physics,
                    field: "maxThrowDistance",
                    min: 0,
                    max: GameConstants.player.maxMouseDist,
                    includeMin: true,
                    includeMax: true,
                    baseErrorPath: errorPath
                });

                tester.assertIsFiniteRealNumber({
                    obj: physics,
                    field: "initialZVelocity",
                    baseErrorPath: errorPath
                });

                tester.assertIsFiniteRealNumber({
                    obj: physics,
                    field: "initialAngularVelocity",
                    baseErrorPath: errorPath
                });

                tester.assertIsFiniteRealNumber({
                    obj: physics,
                    field: "initialHeight",
                    baseErrorPath: errorPath
                });

                tester.assertNoPointlessValue({
                    obj: physics,
                    field: "noSpin",
                    defaultValue: false,
                    baseErrorPath: errorPath
                });

                tester.assertValidOrNPV({
                    obj: physics,
                    field: "drag",
                    defaultValue: GameConstants.projectiles.drag,
                    validatorIfPresent(drag, errorPath) {
                        tester.assertIsPositiveReal({
                            obj: drag,
                            field: "air",
                            baseErrorPath: errorPath
                        });

                        tester.assertIsPositiveReal({
                            obj: drag,
                            field: "ground",

                            baseErrorPath: errorPath
                        });
                        tester.assertIsPositiveReal({
                            obj: drag,
                            field: "water",

                            baseErrorPath: errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });

                tester.assertValidOrNPV({
                    obj: physics,
                    field: "elasticity",
                    defaultValue: 0.3,
                    validatorIfPresent(value, errorPath) {
                        tester.assertIsPositiveFiniteReal({
                            value,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath
                });
            });

            logger.indent("Validating image", () => {
                const image = throwable.image;
                const errorPath2 = tester.createPath(errorPath, "image");

                validators.vector(
                    tester.createPath(errorPath2, "position"),
                    image.position
                );

                tester.assertValidOrNPV({
                    obj: image,
                    field: "angle",
                    defaultValue: 0,
                    validatorIfPresent: (angle, errorPath) => {
                        tester.assertIsFiniteRealNumber({
                            value: angle,
                            errorPath
                        });
                    },
                    baseErrorPath: errorPath2
                });

                tester.assertIsRealNumber({
                    obj: image,
                    field: "zIndex",
                    baseErrorPath: errorPath2
                });
            });

            tester.assertIsPositiveFiniteReal({
                obj: throwable,
                field: "hitboxRadius",
                baseErrorPath: errorPath
            });

            tester.assertValidOrNPV({
                obj: throwable,
                field: "impactDamage",
                defaultValue: 0,
                validatorIfPresent(value, errorPath) {
                    tester.assertIsRealNumber({
                        value,
                        errorPath
                    });
                },
                baseErrorPath: errorPath
            });

            tester.assertNoPointlessValue({
                obj: throwable,
                field: "obstacleMultiplier",
                defaultValue: 1,
                baseErrorPath: errorPath
            });

            logger.indent("Validating detonation", () => {
                const detonation = throwable.detonation;
                const errorPath2 = tester.createPath(errorPath, "detonation");

                if (detonation.explosion !== undefined) {
                    tester.assertReferenceExists({
                        obj: detonation,
                        field: "explosion",
                        collection: Explosions,
                        collectionName: "Explosions",
                        baseErrorPath: errorPath2
                    });
                }

                if (detonation.particles !== undefined) {
                    tester.assertReferenceExists({
                        obj: detonation,
                        field: "particles",
                        collection: SyncedParticles,
                        collectionName: "SyncedParticles",
                        baseErrorPath: errorPath
                    });
                }

                if (detonation.spookyParticles !== undefined) {
                    tester.assertReferenceExists({
                        obj: detonation,
                        field: "spookyParticles",
                        collection: SyncedParticles,
                        collectionName: "SyncedParticles",
                        baseErrorPath: errorPath
                    });
                }
            });

            logger.indent("Validating animations", () => {
                const animation = throwable.animation;
                const errorPath2 = tester.createPath(errorPath, "animations");

                logger.indent("Validating cooking animation", () => {
                    const cooking = animation.cook;
                    const errorPath3 = tester.createPath(errorPath2, "cooking");

                    validators.vector(tester.createPath(errorPath3, "left fist"), cooking.leftFist);
                    validators.vector(tester.createPath(errorPath3, "right fist"), cooking.rightFist);
                });

                logger.indent("Validating throwing animation", () => {
                    const throwing = animation.throw;
                    const errorPath3 = tester.createPath(errorPath2, "throwing");

                    validators.vector(tester.createPath(errorPath3, "left fist"), throwing.leftFist);
                    validators.vector(tester.createPath(errorPath3, "right fist"), throwing.rightFist);
                });
            });

            tester.assertNoPointlessValue({
                obj: throwable,
                field: "c4",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertWarn(
                throwable.wearerAttributes !== undefined,
                "Wearer attributes on throwables have not been carefully implemented; results may range from unexpected to completely non-functional",
                errorPath
            );
        });
    }
});

/*

template for collections which are either ObjectDefinition[] or ObjectDefinitions instances

replace {collection variable} with the name of the variable holding the definitions
replace {collection name} with an appropriate name for the collection

code:

logger.indent("Validating {collection name}s", () => {
    tester.assertNoDuplicateIDStrings({collection variable} , "{collection variable}", "{collection name}");
    //                                                     ^ add a ".definitions" here if the collection in question is an instance of ObjectDefinitions

    for (const {collection name} of {collection variable}) {
        const errorPath = tester.createPath("{collection name}", `{collection name} '${{collection name}.idString}'`);

        logger.indent(`Validating {collection name} '${{collection name}.idString}'`, () => {
            // start writing here
        });
    }
});

*/

logger.indent("Validating configurations", () => {
    logger.indent("Validating server config", () => {
        const errorPath = tester.createPath("configs", "server config");

        tester.assertIsNaturalFiniteNumber({
            obj: ServerConfig,
            field: "port",
            baseErrorPath: errorPath
        });

        const validateForMapName = (spec: MapWithParams, _errorPath = errorPath): void => {
            const [name] = spec.split(":") as [MapName, string[]];
            tester.assertReferenceExistsObject({
                value: name,
                collection: Maps,
                collectionName: "maps",
                errorPath: _errorPath
            });

            switch (ServerConfig.spawn.mode) {
                case SpawnMode.Radius: {
                    tester.assertIsPositiveFiniteReal({
                        obj: ServerConfig.spawn,
                        field: "radius",
                        baseErrorPath: errorPath
                    });

                    const map = Maps[name];
                    if (map !== undefined) {
                        validators.vector(
                            tester.createPath(errorPath, "spawn position"),
                            Vec.create(...ServerConfig.spawn.position as [number, number]),
                            {
                                min: 0,
                                max: map.width,
                                includeMin: true,
                                includeMax: true
                            },
                            {
                                min: 0,
                                max: map.height,
                                includeMin: true,
                                includeMax: true
                            }
                        );
                    }
                    break;
                }
                case SpawnMode.Fixed: {
                    const map = Maps[name];
                    if (map !== undefined) {
                        validators.vector(
                            tester.createPath(errorPath, "spawn position"),
                            Vec.create(...ServerConfig.spawn.position as [number, number]),
                            {
                                min: 0,
                                max: map.width,
                                includeMin: true,
                                includeMax: true
                            },
                            {
                                min: 0,
                                max: map.height,
                                includeMin: true,
                                includeMax: true
                            }
                        );
                    }
                    break;
                }
                case SpawnMode.Normal:
                case SpawnMode.Center:
                case SpawnMode.Default:
                default:
                    break;
            }
        };

        if (typeof ServerConfig.map === "string") {
            validateForMapName(ServerConfig.map);
        } else {
            tester.runTestOnArray(
                ServerConfig.map.rotation,
                (name, errorPath) => {
                    validateForMapName(name, errorPath);
                },
                errorPath
            );
        }

        tester.assertNoPointlessValue({
            obj: ServerConfig,
            field: "startImmediately",
            defaultValue: false,
            baseErrorPath: errorPath
        });

        tester.assertIsNaturalNumber({
            obj: ServerConfig,
            field: "maxPlayersPerGame",
            baseErrorPath: errorPath
        });

        tester.assertIsNaturalNumber({
            obj: ServerConfig,
            field: "maxGames",
            baseErrorPath: errorPath
        });

        if (ServerConfig.gas.mode === GasMode.Debug) {
            tester.assertNoPointlessValue({
                obj: ServerConfig.gas,
                field: "overridePosition",
                defaultValue: false,
                baseErrorPath: errorPath
            });

            tester.assertIsPositiveReal({
                obj: ServerConfig.gas,
                field: "overrideDuration",
                baseErrorPath: errorPath
            });
        }

        tester.assertIsNaturalFiniteNumber({
            obj: ServerConfig,
            field: "tps",
            baseErrorPath: errorPath
        });

        tester.assertValidOrNPV({
            obj: ServerConfig,
            field: "maxSimultaneousConnections",
            defaultValue: Infinity,
            validatorIfPresent(value, errorPath) {
                tester.assertIsNaturalNumber({
                    value,
                    errorPath
                });
            },
            baseErrorPath: errorPath
        });

        tester.assertValidOrNPV({
            obj: ServerConfig,
            field: "maxTeams",
            defaultValue: Infinity,
            validatorIfPresent(value, errorPath) {
                tester.assertIsNaturalNumber({
                    value,
                    errorPath
                });
            },
            baseErrorPath: errorPath
        });

        logger.indent("Validating roles", () => {
            for (const [name, role] of Object.entries(ServerConfig.roles)) {
                logger.indent(`Validating role '${name}'`, () => {
                    const errorPath2 = tester.createPath(errorPath, "roles", `role '${name}'`);

                    tester.assertNoPointlessValue({
                        obj: role,
                        field: "isDev",
                        defaultValue: false,
                        baseErrorPath: errorPath2
                    });
                });
            }
        });

        tester.assertNoPointlessValue({
            obj: ServerConfig,
            field: "disableLobbyClearing",
            defaultValue: false,
            baseErrorPath: errorPath
        });

        tester.assertNoPointlessValue({
            obj: ServerConfig,
            field: "disableBuildingCheck",
            defaultValue: false,
            baseErrorPath: errorPath
        });
    });

    logger.indent("Validating client config", () => {
        const errorPath = tester.createPath("configs", "client config");

        tester.assertReferenceExistsObject({
            obj: ClientConfig,
            field: "defaultRegion",
            collection: ClientConfig.regions,
            collectionName: "regions",
            baseErrorPath: errorPath
        });
    });
});

const { fatalErrors, errors, warnings } = tester;
const flags = process.argv.slice(2);

const [
    warningsAsErrors,
    printTop,
    printBottom,
    noDetails
] = [
    flags.includes("-Werror"),
    flags.includes("-print-top"),
    flags.includes("-print-bottom"),
    flags.includes("-no-details")
];

const exitCode = +(
    fatalErrors.length > 0
    || errors.length > 0
    || (warningsAsErrors && warnings.length > 0)
);

const wErrorText = warningsAsErrors ? ` ${styleText("(treated as errors)", ColorStyles.foreground.red.bright)}` : "";

const fatalErrorText = fatalErrors.length
    ? styleText(
        `${fatalErrors.length} fatal error${fatalErrors.length === 1 ? "" : "s"}`,
        ColorStyles.background.magenta.normal, FontStyles.bold, FontStyles.underline, FontStyles.italic
    )
    : "";

const errorText = errors.length
    ? styleText(
        `${errors.length} error${errors.length === 1 ? "" : "s"}`,
        ColorStyles.foreground.red.bright, FontStyles.bold, FontStyles.underline
    )
    : styleText(
        "no errors",
        ColorStyles.foreground.green.bright, FontStyles.bold, FontStyles.underline
    );

const warningText = warnings.length
    ? styleText(
        `${warnings.length} warning${warnings.length === 1 ? "" : "s"}${wErrorText}`,
        ColorStyles.foreground.yellow.bright, FontStyles.underline
    )
    : styleText(
        "no warnings",
        ColorStyles.foreground.green.bright, FontStyles.bold, FontStyles.underline
    );

const testRuntime = Date.now() - testStart;

const join = (...ele: ReadonlyArray<string | undefined>): string => {
    return ele
        .filter(((e?: string) => e) as unknown as (e?: string) => e is string)
        .map((v, i, a) => `${v}${i !== a.length - 1 ? ", " : ""}${i === a.length - 2 ? "and " : ""}`)
        .join("");
};

function printResults(): void {
    console.log(`Validation finished with ${join(fatalErrorText, errorText, warningText)}.`);

    fatalErrors.forEach(([path, message]) => {
        console.log(`${styleText(
            path,
            ColorStyles.background.magenta.normal, FontStyles.bold, FontStyles.italic
        )}: ${styleText(message, FontStyles.italic, FontStyles.bold)}`);
    });

    errors.forEach(([path, message]) => {
        console.log(`${styleText(
            path,
            ColorStyles.foreground.red.bright, FontStyles.bold
        )}: ${styleText(message, FontStyles.bold)}`);
    });

    warnings.forEach(([path, message]) => {
        console.log(`${styleText(
            path,
            ColorStyles.foreground.yellow.bright
        )}: ${styleText(message, FontStyles.italic)}`);
    });

    console.log(`Runtime: ${testRuntime}ms`);
}

if (noDetails) {
    printResults();
} else {
    if (printTop || !printBottom) {
        printResults();
    }

    console.log("\nDetails:");
    logger.print();

    if (printBottom) {
        printResults();
    }
}

process.exit(exitCode);
