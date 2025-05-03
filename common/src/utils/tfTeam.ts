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

/**
 * Determines if two teams are "friendly" with each other. For most combos, this comes down
 * to testing for equality—however, team `FFA` is friendly with no one. Friendship for TFTeams
 * is symmetric, and transitive
 * @param teamA The first team
 * @param teamB The second team
 * @returns Whether the two teams are "friendly" with each other
 */
export function areFriendlyTeams(teamA: TFTeamObj, teamB: TFTeamObj): boolean {
    return teamA === TFTeam.FFA
        ? false
        : teamA === TFTeam.NEUTRAL || teamB === TFTeam.NEUTRAL
            ? true
            : teamA === teamB;
}

/**
 * Whether two players are "friends". Friends cannot deal damage to one another. Friendship for players
 * is symmetric, reflexive, and transitive. Two players are considered friends if they are the same entity,
 * the their TFTeams are friends, or if their are part of the same {@link Team squad} (when not in solos)
 *
 * It's assumed that the two players are from the same game (that is, `playerA.game === playerB.game`).
 *
 * `areFriendlyTeams` implies `areFriendlyPlayers`; that is to say,
 * `areFriendlyTeams(playerA.tfTeam, playerB.tfTeam) ⇒ areFriendlyPlayers(playerA, playerB)`
 *
 * @param playerA The first player
 * @param playerB The second player
 */
export function areFriendlyPlayers<
    MinimallyPlayerLike extends {
        tfTeam: TFTeamObj
        teamID?: number
        game?: { teamMode: boolean }
    }
>(playerA: MinimallyPlayerLike, playerB: MinimallyPlayerLike): boolean {
    return playerA === playerB
        || areFriendlyTeams(playerA.tfTeam, playerB.tfTeam)
        || ((playerA.game?.teamMode ?? false) && playerA.teamID === playerB.teamID);
}
export function withTeamName(name: string, tfTeam: TFTeamObj): string {
    return `${name}_${tfTeam.imgSuffix}`;
}
