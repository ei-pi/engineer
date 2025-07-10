import { removeFrom } from "@common/utils/misc";
import { BotEventPropagator } from "../core/interfaces/botEventPropagator";
import type { PlayerBot } from "./playerBot";

export class BotSquad extends BotEventPropagator {
    private readonly _roster: PlayerBot[];

    private _leader: PlayerBot | undefined;
    /**
     * only `undefined` if the squad is empty
     */
    getLeader(): PlayerBot | undefined { return this._leader; }

    private _formationSize: number;
    getFormationSize(): number { return this._formationSize; }
    setFormationSize(size: number): void { this._formationSize = size; }

    private _shouldPreserveSquad: boolean;
    shouldPreserveSquad(): boolean { return this._shouldPreserveSquad; }
    setShouldPreserveSquad(value: boolean): void { this._shouldPreserveSquad = value; }

    constructor() {
        super();

        this._formationSize = -1;
        this._shouldPreserveSquad = false;
        this._roster = [];
        this._leader = undefined;
    }

    join(bot: PlayerBot): void {
        if (this._roster.length === 0) {
            this._leader = bot;
        }

        this._roster.push(bot);
    }

    leave(bot: PlayerBot): void {
        removeFrom(this._roster, bot);

        if (this._leader === bot) {
            if (this._shouldPreserveSquad) {
                this._leader = this._roster[0];
            }
        }

        if (this._roster.length === 0) {
            this.disbandAndDestroy();
        }
    }

    getMemberCount(): number {
        return this._roster.length;
    }

    isMember(bot: PlayerBot): boolean {
        return this._roster.includes(bot);
    }

    isLeader(bot: PlayerBot): boolean {
        return this._leader === bot;
    }

    /**
     * Returns copy of internal collection
     */
    getMembers(): PlayerBot[] { return [...this._roster]; }

    [Symbol.iterator](): ArrayIterator<PlayerBot> {
        return this._roster[Symbol.iterator]();
    }

    getSlowestMemberSpeed(includeLeader = true): number {
        let minSpeed = Infinity;
        const length = this._roster.length;

        for (let i = includeLeader ? 0 : 1; i < length; ++i) {
            const memberSpeed = this._roster[i].getLocomotionInterface().getRunSpeed();

            if (memberSpeed < minSpeed) {
                minSpeed = memberSpeed;
            }
        }

        return minSpeed;
    }

    getMaxSquadFormationError(): number {
        let maxError = Infinity;
        const length = this._roster.length;

        // skip leader since they're the anchor
        for (let i = 1; i < length; ++i) {
            const error = this._roster[i].getSquadFormationError();

            if (error > maxError) {
                maxError = error;
            }
        }

        return maxError;
    }

    shouldSquadLeaderWaitForFormation(): boolean {
        const length = this._roster.length;
        // skip leader since they're the anchor
        for (let i = 1; i < length; ++i) {
            const member = this._roster[i];
            const player = member.getEntity();

            if (
                !player.dead
                && !player.downed
                && member.getSquadFormationError() >= 1
                && !member.hasBrokenFormation()
                && !member.getLocomotionInterface().isStuck()
            ) {
                return true;
            }
        }

        return false;
    }

    isInFormation(): boolean {
        const length = this._roster.length;
        // skip leader since they're the anchor
        for (let i = 1; i < length; ++i) {
            const member = this._roster[i];
            const player = member.getEntity();

            if (
                !player.dead
                && !player.downed
            ) {
                if (
                    member.hasBrokenFormation()
                    || member.getLocomotionInterface().isStuck()
                ) {
                    // not "in formation"
                    continue;
                }

                if (member.getSquadFormationError() > 0.75) {
                    // not in position yet
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * This calls {@link destroy()}
     */
    disbandAndDestroy(): void {
        for (const member of this._roster) {
            this.leave(member);
        }

        this.destroy();
    }

    override destroy(): void {
        super.destroy();
        this._roster.length = 0;
    }
}
