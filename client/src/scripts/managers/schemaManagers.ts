import { PerkManager, type PerkCollection } from "@common/utils/perkManager";
import { StatusFxManager, type StatusFxCollection } from "@common/utils/statusFxManager";

class ClientPerkManagerClass extends PerkManager {
    overwrite(perks: PerkCollection): void {
        this._items = perks.asBitfield();
    }
}

export const ClientPerkManager = new ClientPerkManagerClass();

class ClientStatusFxManagerClass extends StatusFxManager {
    overwrite(statusFx: StatusFxCollection): void {
        this._items = statusFx.asBitfield();
    }
}

export const ClientStatusFxManager = new ClientStatusFxManagerClass();
