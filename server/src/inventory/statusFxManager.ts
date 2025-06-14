import { StatusFXIds, StatusFXs, type StatusFXDefinition, type TFDamageConds } from "@common/definitions/statusFX";
import { StatusFxManager } from "@common/utils/statusFxManager";
import type { Player } from "../objects/player";
import type { ReifiableDef } from "@common/utils/objectDefinitions";

export type UpdatableStatusFXDefinition = StatusFXDefinition & { readonly updateInterval: number };

export class ServerStatusFxManager extends StatusFxManager {
    readonly effectStartTimes = new Map<StatusFXIds, number>();
    //                                               ^^^^^^ timestamp

    constructor(
        readonly owner: Player,
        fx?: number | readonly StatusFXDefinition[]
    ) {
        super(fx);
    }

    asDamageConds(): TFDamageConds {
        return {
            tfCrit: this.hasItem(StatusFXIds.TFCritBoosted) || this.hasItem(StatusFXIds.TFRevengeCrits),
            tfMiniCrit: this.hasItem(StatusFXIds.TFMiniCritBoosted)
        };
    }

    addItem(item: ReifiableDef<StatusFXDefinition>): boolean {
        const res = super.addItem(item);
        if (res) {
            const def = StatusFXs.reify(item);
            this.effectStartTimes.set(def.idString, this.owner.game.now);
            this.owner.dirty.statusFx = true;
            this._addToMap(def);
        }
        return res;
    }

    toggleItem(item: ReifiableDef<StatusFXDefinition>): boolean {
        const res = super.toggleItem(item);
        this.owner.dirty.statusFx = true;

        if (res) {
            const def = StatusFXs.reify(item);
            this.effectStartTimes.set(def.idString, this.owner.game.now);
            this._addToMap(def);
        } else this._removeFromMap(item);

        return res;
    }

    setItem(item: ReifiableDef<StatusFXDefinition>, value: boolean): boolean {
        const res = super.setItem(item, value);

        if (value) {
            const def = StatusFXs.reify(item);
            if (res) {
                this.effectStartTimes.set(def.idString, this.owner.game.now);
            }
            this._addToMap(def);
        } else this._removeFromMap(item);

        this.owner.dirty.statusFx ||= res;
        return res;
    }

    removeItem(item: ReifiableDef<StatusFXDefinition>): boolean {
        const res = super.removeItem(item);
        if (res) {
            this.owner.dirty.statusFx = true;
            this._removeFromMap(item);
        }
        return res;
    }

    protected _addToMap(item: ReifiableDef<StatusFXDefinition>): void {
        const def = StatusFXs.reify(item);

        if ("updateInterval" in def) {
            (this.owner.statusFxUpdateMap ??= new Map<UpdatableStatusFXDefinition, number>())
                .set(def as UpdatableStatusFXDefinition, this.owner.game.now);
        }
    }

    protected _removeFromMap(item: ReifiableDef<StatusFXDefinition>): void {
        const def = StatusFXs.reify(item);

        if ("updateInterval" in def && this.owner.statusFxUpdateMap !== undefined) {
            this.owner.statusFxUpdateMap.delete(def as UpdatableStatusFXDefinition);
            if (this.owner.statusFxUpdateMap.size === 0) {
                this.owner.statusFxUpdateMap = undefined;
            }
        }
    }
}
