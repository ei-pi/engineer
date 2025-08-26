import { AnimationType, GameConstants, PlayerActions } from "@common/constants";
import { HealType, type HealingItemDefinition } from "@common/definitions/items/healingItems";
import { PerkIds, Perks } from "@common/definitions/items/perks";
import { Loots } from "@common/definitions/loots";
import { Numeric } from "@common/utils/math";
import type { Timeout } from "@common/utils/misc";
import type { ReifiableDef } from "@common/utils/objectDefinitions";
import type { Game } from "../game";
import type { Player } from "../objects/player";
import type { GunItem } from "./gunItem";

export const enum ActionState {
    Started,
    Done,
    Cancelled
}

export abstract class Action {
    abstract get type(): PlayerActions;

    readonly player: Player;
    protected readonly game: Game; // === this.player.game

    protected readonly _timeout: Timeout;
    readonly speedMultiplier: number = 1;

    readonly startTime: number;
    state: ActionState;

    /**
     * ms
     */
    readonly time: number;

    protected constructor(player: Player, time: number) {
        this.player = player;
        this.game = player.game;
        this.time = time * 1e3;
        this._timeout = this.player.game.addTimeout(this.execute.bind(this), this.time);
        this.state = ActionState.Started;
        this.startTime = this.player.game.now;
        this.player.setPartialDirty();
    }

    cancel(): void {
        this._timeout.kill();
        this.state = ActionState.Cancelled;
        this.player.clearAction();
        this.player.setPartialDirty();
    }

    protected abstract doExecute(): void;

    execute(): void {
        if (this.player.downed) return;

        this.player.clearAction();
        this.player.setPartialDirty();

        this.doExecute();
        this.state = ActionState.Done;
    }

    abstract clone(): Action;
}

export class ReviveAction extends Action {
    private readonly _type = PlayerActions.Revive;
    override get type(): PlayerActions.Revive { return this._type; }

    override readonly speedMultiplier = 0.5;

    constructor(reviver: Player, readonly target: Player) {
        super(reviver, GameConstants.player.reviveTime / reviver.mapPerkOrDefault(PerkIds.FieldMedic, ({ usageMod }) => usageMod, 1));
    }

    override doExecute(): void {
        this.target.revive();
        this.player.animation = AnimationType.None;
        this.player.setDirty();
    }

    override cancel(): void {
        super.cancel();

        this.target.beingRevivedBy = undefined;
        this.target.setDirty();

        this.player.animation = AnimationType.None;
        this.player.setDirty();
    }

    override clone(): ReviveAction {
        return new ReviveAction(this.player, this.target);
    }
}

export class ReloadAction extends Action {
    private readonly _type = PlayerActions.Reload;
    override get type(): PlayerActions.Reload { return this._type; }

    readonly fullReload: boolean;

    constructor(player: Player, readonly item: GunItem) {
        const fullReload = item.definition.reloadFullOnEmpty && item.ammo <= 0;
        super(
            player,
            (fullReload ? item.definition.fullReloadTime : item.definition.reloadTime) / (player.mapPerkOrDefault(PerkIds.CombatExpert, ({ reloadMod }) => reloadMod, 1))
        );
        this.fullReload = !!fullReload;
    }

    override doExecute(): void {
        const items = this.player.inventory.items;
        const definition = this.item.definition;

        const capacity = this.item.currentMaxCapacity();
        const hasInfiniteAmmo = this.player.hasPerk(PerkIds.InfiniteAmmo);

        const desiredLoad = Numeric.min(
            definition.shotsPerReload !== undefined && !this.fullReload
                ? (definition.isDual ? 2 : 1) * definition.shotsPerReload
                : capacity,
            capacity - this.item.ammo
        );

        const toLoad = hasInfiniteAmmo
            ? desiredLoad
            : Numeric.min(
                items.getItem(definition.ammoType),
                desiredLoad
            );

        this.item.ammo += toLoad;
        if (!hasInfiniteAmmo) {
            items.decrementItem(definition.ammoType, toLoad);
        }

        if (this.item.ammo < capacity) { // chain reloads if not full
            this.item.reload();
        }

        this.player.attacking = false;
        this.player.attackingAlt = false;
        this.player.dirty.weapons = true;
        this.player.dirty.items = true;
    }

    override clone(): ReloadAction {
        return new ReloadAction(this.player, this.item);
    }
}

export class HealingAction extends Action {
    private readonly _type = PlayerActions.UseItem;
    override get type(): PlayerActions.UseItem { return this._type; }

    readonly item: HealingItemDefinition;
    override readonly speedMultiplier = 0.5;

    constructor(player: Player, item: ReifiableDef<HealingItemDefinition>) {
        const itemDef = Loots.reify<HealingItemDefinition>(item);
        super(
            player,
            itemDef.useTime / player.mapPerkOrDefault(PerkIds.FieldMedic, ({ usageMod }) => usageMod, 1)
        );
        this.item = itemDef;
    }

    override doExecute(): void {
        this.player.inventory.items.decrementItem(this.item.idString);
        switch (this.item.healType) {
            case HealType.Health:
                this.player.health += this.item.restoreAmount;
                this.player.removeBleedEffect();
                this.player.removeAfterburn();
                break;
            case HealType.Adrenaline:
                this.player.adrenaline += this.item.restoreAmount;
                break;
            case HealType.Special:
                if (this.item.effect?.restoreAmounts !== undefined) {
                    this.item.effect.restoreAmounts.forEach(heals => {
                        switch (heals.healType) {
                            case HealType.Health:
                                this.player.health += heals.restoreAmount;
                                break;
                            case HealType.Adrenaline:
                                this.player.adrenaline += heals.restoreAmount;
                                break;
                        }
                    });
                }
                if (this.item.effect?.removePerk !== undefined) {
                    this.player.perks.removeItem(Perks.fromString(this.item.effect.removePerk));
                }
                break;
        }
        this.player.dirty.items = true;
    }

    override clone(): HealingAction {
        return new HealingAction(this.player, this.item);
    }
}

export interface ActionMap {
    [PlayerActions.None]: Action & { readonly type: PlayerActions.None }
    [PlayerActions.Reload]: ReloadAction
    [PlayerActions.UseItem]: HealingAction
    [PlayerActions.Revive]: ReviveAction
};

export type ActionForType<T extends PlayerActions> = ActionMap[T];
export type PlayerAction = ActionForType<PlayerActions>;
