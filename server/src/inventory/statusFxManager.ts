import { StatusFXIds, type StatusFXDefinition, type TFDamageConds } from "@common/definitions/statusFX";
import { StatusFxManager } from "@common/utils/statusFxManager";
import type { Player } from "../objects/player";
import type { ReifiableDef } from "@common/utils/objectDefinitions";

export class ServerStatusFxManager extends StatusFxManager {
    constructor(
        readonly owner: Player,
        fx?: number | readonly StatusFXDefinition[]
    ) {
        super(fx);
    }

    asDamageConds(): TFDamageConds {
        return {
            tfCrit: this.hasItem(StatusFXIds.TFCritBoosted),
            tfMiniCrit: this.hasItem(StatusFXIds.TFMiniCritBoosted)
        };
    }

    addItem(item: ReifiableDef<StatusFXDefinition>): boolean {
        const res = super.addItem(item);
        if (res) { this.owner.dirty.statusFx = true; }
        return res;
    }

    toggleItem(item: ReifiableDef<StatusFXDefinition>): boolean {
        const res = super.toggleItem(item);
        this.owner.dirty.statusFx = true;
        return res;
    }

    removeItem(item: ReifiableDef<StatusFXDefinition>): boolean {
        const res = super.removeItem(item);
        if (res) { this.owner.dirty.statusFx = true; }
        return res;
    }
}
