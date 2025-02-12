export const TFTeam = {
    RED: {
        imgSuffix: "red",
        hue: 0
    },
    BLU: {
        imgSuffix: "blu",
        hue: 230
    },
    NEUTRAL: {
        imgSuffix: "neutral",
        hue: 60
    },
    FFA: {
        imgSuffix: "neutral",
        hue: 60
    }
} as const satisfies Record<string, { readonly imgSuffix: string, readonly hue: number }>;

export type TFTeams = keyof typeof TFTeam;
export type TFTeamObj = (typeof TFTeam)[TFTeams];

const keys = Object.keys(TFTeam) as readonly TFTeams[];
const values = Object.values(TFTeam) as readonly TFTeamObj[];

export function idxOfTeam(team: TFTeams | TFTeamObj): number {
    if (typeof team === "string") return keys.indexOf(team);
    return values.indexOf(team);
}

export function teamForIdx(idx: number): TFTeamObj {
    return values[idx];
}
