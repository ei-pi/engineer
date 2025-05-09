import { GameConstants } from "@common/constants";
import type { ModeName } from "@common/definitions/modes";
import { Modes } from "@common/definitions/modes";
import { halfπ, π, τ } from "@common/utils/math";
import type { ObjectDefinition, ReferenceOrNull, ReferenceOrRandom } from "@common/utils/objectDefinitions";
import { weightedRandom } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { MapWithParams } from "../config";
import { Config } from "../config";
import type { MapName } from "../data/maps";
import { Maps } from "../data/maps";
import type { Game } from "../game";

export function modeFromMap(map: MapWithParams): ModeName {
    const mapName = map.split(":")[0];
    const mapMode = Maps[mapName as MapName]?.mode;
    if (mapMode) {
        return mapMode;
    } else if (mapName in Modes) {
        return mapName as ModeName;
    } else {
        return GameConstants.defaultMode;
    }
}

export function cleanUsername(name?: string | null): string {
    if (
        !name?.trim().length
        || name.length > GameConstants.player.nameMaxLength
        || Config.usernameFilters?.some(regex => regex.test(name))
        || /[^\x20-\x7E]/g.test(name) // extended ASCII chars
    ) {
        return GameConstants.player.defaultName;
    } else {
        return name;
    }
}

export function getRandomIDString<T extends ObjectDefinition>(ref: ReferenceOrRandom<T>): ReferenceOrNull<T> {
    if (typeof ref === "string") return ref;

    const items: Array<ReferenceOrNull<T>> = [];
    const weights: number[] = [];
    for (const [item, weight] of Object.entries(ref) as ReadonlyArray<readonly [ReferenceOrNull<T>, number]>) {
        items.push(item);
        weights.push(weight);
    }
    return weightedRandom(items, weights);
}

export const CARDINAL_DIRECTIONS = Array.from({ length: 4 }, (_, i) => i / τ);

export function getPatterningShape(
    spawnCount: number,
    radius: number
): Vector[] {
    const makeSimpleShape = (points: number) => {
        const tauFrac = τ / points;
        return (radius: number, offset = 0): Vector[] => Array.from(
            { length: points },
            (_, i) => Vec.fromPolar(i * tauFrac + offset, radius)
        );
    };

    const [
        makeTriangle,
        makeSquare,
        makePentagon,
        makeHexagon
    ] = [3, 4, 5, 6].map(makeSimpleShape);

    switch (spawnCount) {
        case 1: return [Vec.create(0, 0)];
        case 2: return [
            Vec.create(0, radius),
            Vec.create(0, -radius)
        ];
        case 3: return makeTriangle(radius);
        case 4: return [Vec.create(0, 0), ...makeSquare(radius)];
        case 5: return [Vec.create(0, 0), ...makeSquare(radius, halfπ / 2)];
        case 6: return [
            ...makeTriangle(radius),
            ...makeTriangle(radius / 2, π)
        ];
        case 7: return [
            ...makeSquare(radius, halfπ / 2),
            ...makeTriangle(radius / 2)
        ];
        case 8: return [
            Vec.create(0, 0),
            ...makeTriangle(radius / 2),
            ...makeSquare(radius, halfπ)
        ];
        case 9: return [
            Vec.create(0, 0),
            ...makeTriangle(radius),
            ...makePentagon(radius / 2)
        ];
        case 10: return [
            ...makeHexagon(radius),
            ...makeSquare(radius / 2, halfπ / 2)
        ];
    }

    return [
        ...getPatterningShape(spawnCount - 6, radius * 0.6),
        ...makeHexagon(radius, halfπ)
    ];
}

export const runOrWait = (game: Game, cb: () => void, delay: number): void => {
    if (delay === 0) cb();
    else game.addTimeout(cb, delay);
};
