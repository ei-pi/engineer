import type { InventoryMessages, Layer } from "@common/constants";
import type { BuildingDefinition } from "@common/definitions/buildings";
import type { BulletDefinition } from "@common/definitions/bullets";
import type { EmoteDefinition } from "@common/definitions/emotes";
import type { LootDefinition } from "@common/definitions/loots";
import type { PlayerPing } from "@common/definitions/mapPings";
import type { ObstacleDefinition } from "@common/definitions/obstacles";
import type { TFBuildingDefinition } from "@common/definitions/tf/tfBuildings";
import type { TFBuildingType } from "@common/definitions/tf/tfConstants";
import type { InputData } from "@common/packets/inputPacket";
import type { JoinData } from "@common/packets/joinPacket";
import type { Orientation, PlayerModifiers, Variation } from "@common/typings";
import { ExtendedMap } from "@common/utils/misc";
import type { ReferenceTo } from "@common/utils/objectDefinitions";
import type { Vector } from "@common/utils/vector";
import { Config } from "./config";
import type { Airdrop, Game } from "./game";
import type { GunItem } from "./inventory/gunItem";
import type { InventoryItem } from "./inventory/inventory";
import type { Building } from "./objects/building";
import type { Bullet, ServerBulletOptions } from "./objects/bullet";
import type { Explosion } from "./objects/explosion";
import type { DamageParams, GameObject } from "./objects/gameObject";
import type { ItemData, Loot } from "./objects/loot";
import type { Obstacle } from "./objects/obstacle";
import type { Player } from "./objects/player";
import type { TFBuilding, TFBuildingForType } from "./objects/tfBuilding";
import type { Gas } from "./gas";
import type { GasStage } from "./data/gasStages";

interface PlayerDamageEvent {
    readonly player: Player
    readonly params: DamageParams
}

interface ObstacleDamageEvent {
    readonly obstacle: Obstacle
    readonly position?: Vector
    readonly params: DamageParams
}

interface TFBuildingDamageEvent {
    readonly tfBuilding: TFBuilding
    readonly position?: Vector
    readonly params: DamageParams
}

function makeEvent<Cancellable extends boolean | undefined = false>(
    ...[cancellable]: Cancellable extends true ? [Cancellable] : []
): { readonly cancellable: Cancellable } {
    return { get cancellable(): Cancellable { return cancellable as Cancellable; } };
}

/*
    ok so i'd use "::" as a namespace indicator, but doing
    so forces all enum access to be done as SomeEnum["Foo::Bar"].

    that sounds fine, but for some very strange reason, in the
    context of computed properties on interfaces/types,
    SomeEnum["ABC"] is not regarded as being a literal type,
    whereas SomeEnum.ABC is

    so we're forced to use "_" instead
*/
export const Events = {
    /**
     * Emitted when a player is about to be connected
     * to the server. No game object will have been created
     * at this point
     *
     * Cancelling this event will result in the corresponding
     * websocket being closed, preventing the player from
     * joining
     */
    player_will_connect: makeEvent(true),
    /**
     * Emitted after the instantiation of
     * the {@link Player} object and its placement
     *
     * This event cannot be cancelled
     */
    player_did_connect: makeEvent(),

    /**
     * Emitted at the start of {@link Game.activatePlayer()}.
     * Notably, a {@link JoinedPacket} will have been sent, but
     * the player will not have been added to any collections
     * (except a team, which is done before {@link Events.player_did_connect}
     * is fired), and the game will not have been started if need be
     *
     * Cancelling this event will disconnect the corresponding player
     */
    player_will_join: makeEvent(true),
    /**
     * Emitted at the end of {@link Game.activatePlayer()}.
     * Notably, a {@link JoinedPacket} will have been sent,
     * the player will have been added to all the relevant
     * collections, and the game will have been started if
     * need be
     *
     * This event cannot be cancelled
     */
    player_did_join: makeEvent(),

    /**
     * Emitted after the end {@link Game.removePlayer()}.
     * Notably, the socket will have been closed, the player
     * object may have been despawned, and the player will
     * have been removed from their team
     */
    player_disconnect: makeEvent(),
    /**
     * Emitted at the end of a player's {@link Player.update() first update pass}
     * (which is in charge of updating physical quantities,
     * updating health/adren/zoom, and using items)
     */
    player_update: makeEvent(),
    /**
     * Emitted on the first tick that a player is attacking (more
     * formally, on the first tick where a player is attacking
     * following a tick where the player was not attacking)
     *
     * Cancelling this event causes the active item's `useItem` method
     * not to be called, and the `startedAttacking` will not be cleared.
     * This means that next tick, the player will still be considered as
     * "starting to attack", and this event will be fired again. If this
     * is undesirable, the event handler can manually set the flag to
     * false.
     */
    player_start_attacking: makeEvent(true),
    /**
     * Emitted on the first tick that a player stops attacking
     * (more formally, on the first tick where a player is not
     * attacking following a tick where the player was attacking)
     *
     * Cancelling this event causes the active item's `stopUse` method
     * not to be called, and the `stoppedAttacking` will not be cleared.
     * This means that next tick, the player will still be considered as
     * "stopping attack", and this event will be fired again. If this
     * is undesirable, the event handler can manually set the flag to
     * false.
     */
    player_stop_attacking: makeEvent(true),
    /**
     * Emitted when a player is about to drop a weapon at the start of {@link Inventory.dropWeapon()}.
     * Preflight checks will have already succeeded, but no state will have been
     * mutated. Cancelling the event prevents the operation from being carried out.
     */
    player_will_drop_weapon: makeEvent(true),
    /**
     * Emitted when a player has dropped a weapon. {@link Inventory.dropWeapon()} will
     * have returned, and any {@link Loot} items will have been generated (meaning that
     * {@link Events.loot_will_generate} will have been fired)
     */
    player_did_drop_weapon: makeEvent(),
    /**
     * Emitted analogously to the {@link Events.player_start_attacking} event,
     * but tied to the alt attack functionality. For example, cancelling this event
     * prevents the active item's `useItemAlt` method from being called, and
     * the `startedAttackingAlt` flag is the one not to be reset.
     */
    player_start_attacking_alt: makeEvent(true),
    /**
     * Emitted analogously to the {@link Events.player_stop_attacking} event,
     * but tied to the alt attack functionality. For example, cancelling this event
     * prevents the active item's `stopUseAlt` method from being called, and
     * the `stoppedAttackingAlt` flag is the one not to be reset.
     */
    player_stop_attacking_alt: makeEvent(true),
    /**
     * Emitted every time an {@link InputPacket} is received.
     * All side-effects from inputs will have already occurred
     * by the time this event is fired.
     */
    player_input: makeEvent(),
    /**
     * Emitted when a player is about to use a valid emote
     *
     * Cancelling this event will prevent the emote from being used
     */
    player_will_emote: makeEvent(true),
    /**
     * Emitted when a player uses a valid emote
     */
    player_did_emote: makeEvent(),
    /**
     * Emitted when a player is about to use a player ping
     *
     * Cancelling this event will prevent the player ping from being used
     */
    player_will_map_ping: makeEvent(true),
    /**
     * Emitted when a player uses a player ping
     */
    player_did_map_ping: makeEvent(),
    /**
     * Emitted when the player is about to receive damage.
     * The damage amount received is not clamped and does
     * not take protective modifiers into account; use the
     * {@link Events.player_will_piercing_damaged} for that purpose
     */
    player_damage: makeEvent(),
    /**
     * Emitted when the player is about to receive piercing
     * damage, which is simply defined as damage that ignores
     * protective modifiers (like gas or airdrop damage). Note
     * that regular damage is routed through this event as
     * well, after having been reduced appropriately.
     *
     * Also note that no fields will have been mutated by the
     * time this event is emitted; damage will not have been
     * applied, stats will not have been updated, and relevant
     * packets will not have been sent
     *
     * Cancelling this event will prevent the player from being
     * damaged
     */
    player_will_piercing_damaged: makeEvent(true),
    /**
     * Emitted after the player has received piercing
     * damage, which is simply defined as damage that ignores
     * protective modifiers (like gas or airdrop damage). Note
     * that regular damage is routed through this event as
     * well, after having been reduced appropriately.
     *
     * Damage dealt, damage taken, and on-hit effects will have
     * been applied, but the check for player death will not yet
     * have happened (meaning {@link Events.player_will_die} will
     * always fire after this event if applicable). Item modifiers
     * will also not yet have been updated (since those depend on
     * the death check), meaning that {@link Events.inv_item_stats_changed}
     * will not have been fired
     */
    player_did_piercing_damaged: makeEvent(),
    /**
     * Emitted when the player is about to die. Health is guaranteed
     * to be less than or equal to 0, and the `dead` flag will not
     * have been set
     *
     * Cancelling this event prevents the player from dying. In such an
     * event, the 'dead' flag will be set to false, and health will be
     * reset to be at least `Number.MIN_VALUE` (notably, if it is already
     * higher than this, it will retain said higher value).
     *
     * No other state checks are performed—it is up to the plugin to
     * ensure that cancellation does not lead to inconsistent/incorrect
     * state. For example, death from team wipe, death by airdrop, telefrag, etc.
     */
    player_will_die: makeEvent(true),
    /**
     * Emitted when the player dies. By the time this event is
     * emitted, all player cleanup will have been finished;
     * the current action will have been cancelled; `health`,
     * `dead`, `downed`, and `canDespawn` flags will have been
     * set; `KillPacket` will have been created; and the
     * killer's kill count incremented. Movement variables,
     * attacking variables, and adrenaline will have been set,
     * A death emote will have been sent, and the inventory will
     * have been cleared. The player will not be present in the
     * game's object list, will have thrown their active
     * throwable at their feet (if present). The player's team
     * will have been wiped (if applicable), the player's death marker will
     * have been created, the game over packet will have been
     * sent, and this player will have been removed from kill
     * leader (if they were there)
     */
    player_did_die: makeEvent(),
    /**
     * Emitted for each winning player. By the time this event
     * is dispatched, win emote and game over packet will have
     * been sent
     */
    player_did_win: makeEvent(),

    /**
     * Emitted whenever an inventory item is equipped
     * When swapping between two items, the old item is
     * marked as unequipped before the new one is marked
     * as equipped
     */
    inv_item_equip: makeEvent(),

    /**
     * Emitted whenever an inventory item is unequipped
     * When swapping between two items, the old item is
     * marked as unequipped before the new one is marked
     * as equipped
     */
    inv_item_unequip: makeEvent(),

    /**
     * Emitted whenever an inventory item is 'used'. For firearms
     * and melees, this corresponds to attacking with them. For
     * grenades, this corresponds to starting the cooking process.
     *
     * In all cases, this event is emitted after any input buffering
     * has potentially been applied, and emitted after any pre-flight
     * checks have been performed (ex: item is active? owner is not
     * dead? etc) If the pre-flight checks fail, this event is not
     * emitted. If you wish to be informed of these, use
     * {@link Events.player_start_attacking} Cancelling this event
     * emulates a pre-flight check fail. Among other things, this
     * means that side-effects (such as setting `lastUse`) do not
     * occur.
     */
    inv_item_use: makeEvent(true),
    /**
     * Emitted whenever an inventory item stops being 'used'. For
     * all items, this is fired when the {@link InventoryItem#stopUse}
     * method is called.
     *
     * Cancelling this event will prevent the rest of the `stopUse`
     * method from running, but will *not* reset the `attacking` flag.
     */
    inv_item_stop_use: makeEvent(true),

    /**
     * Emitted analogously to {@link Events.inv_item_use}, but tied to
     * the alt-attack functionality (thus, for example, is fired after
     * {@link Events.player_start_attacking_alt})
     */
    inv_item_use_alt: makeEvent(true),
    /**
     * Emitted analogously to {@link Events.inv_item_stop_use}, but tied to
     * the alt-attack functionality. Thus, for example, cancelling this event
     * will not reset the `attackingAlt` flag
     */
    inv_item_stop_use_alt: makeEvent(true),

    /**
     * Emitted whenever a weapon's stats have been changed
     */
    inv_item_stats_changed: makeEvent(),

    /**
     * Emitted whenever a weapon's modifiers have
     * been changed, usually as a result of stat changes
     */
    inv_item_modifiers_changed: makeEvent(),

    /**
     * Emitted when an {@link Explosion} is about to run its logic
     * to damage entities. Cancelling this entity will make the explosion
     * delete itself (and thus deal no damage)
     */
    explosion_will_occur: makeEvent(true),
    /**
     * Emitted after an {@link Explosion} has occurred. All relevant entities
     * will have been damaged.
     */
    explosion_did_occur: makeEvent(),

    /**
     * Emitted at the start of the {@link GameMap.generateObstacle()}
     * method, which is invoked during map generation
     *
     * Also invoked when airdrops land
     *
     * Cancelling this event will lead to the obstacle not being generated
     */
    obstacle_will_generate: makeEvent(true),
    /**
     * Emitted at the end of the {@link GameMap.generateObstacle()}
     * method, which is invoked during map generation
     *
     * Also invoked when airdrops land
     */
    obstacle_did_generate: makeEvent(),
    /**
     * Emitted when an obstacle is about to sustain damage.
     * This event will not be fired for "invalid" attempts
     * to deal damage (such as trying to damage an `indestructible`
     * obstacle), and the obstacle's health will not have been
     * diminished (and therefore, no side-effects of obstacle
     * death will have occurred)
     *
     * Cancelling this event will lead to the obstacle sustaining no damage
     */
    obstacle_will_damage: makeEvent(true),
    /**
     * Emitted when an obstacle has sustained damage, but before
     * any death logic has been run or checked; {@link Events.obstacle_will_destroy}
     * will thus always fire after this event if applicable
     */
    obstacle_did_damage: makeEvent(),
    /**
     * Emitted when an obstacle is destroyed. Health and death
     * variables will have been updated, but no side-effects
     * (spawning explosions/decals/particles/loot) will have
     * occurred yet
     *
     * Cancelling this event will lead to no side effects occurring;
     * the obstacle will vanish, but no explosions, nor loot, nor decal,
     * (nor etc) will spawn
     */
    obstacle_will_destroy: makeEvent(true),
    /**
     * Emitted when an obstacle is destroyed. Health and death
     * variables will have been updated, and all side-effects
     * (spawning explosions/decals/particles/loot) will have
     * occurred
     */
    obstacle_did_destroy: makeEvent(),
    /**
     * Emitted when a player is about to interact with an obstacle.
     * All checks for validity will have succeeded ({@link Obstacle.canInteract()}
     * will have already returned `true`), but no side effects will
     * have occurred
     *
     * Cancelling this event will prevent the interaction from occurring
     */
    obstacle_will_interact: makeEvent(true),
    /**
     * Emitted after a player has interacted with an obstacle.
     * All checks for validity will have succeeded ({@link Obstacle.canInteract()}
     * will have already returned `true`), and all side effects will
     * have occurred
     */
    obstacle_did_interact: makeEvent(),

    /**
     * Emitted whenever {@link Game.addLoot()} is called,
     * before the loot object has both been created and added
     *
     * Cancelling this event will prevent the loot from being generated
     */
    loot_will_generate: makeEvent(true),
    /**
     * Emitted whenever {@link Game.addLoot()} is called,
     * after the loot object has both been created and added
     */
    loot_did_generate: makeEvent(),
    /**
     * Emitted when a player is about to interact
     * {@link Loot} object. All checks for validity
     * will have passed (in other words, {@link Loot.canInteract()}
     * will have returned `true`); however, the redundancy
     * check (indicated by the `noPickup` argument) will
     * not have run; if `noPickup` is `true`,
     * {@link Events.loot_did_interact} will not be fired.
     *
     * Cancelling this event will prevent the interaction from occurring
     */
    loot_will_interact: makeEvent(true),
    /**
     * Emitted after a player successfully interacts with a
     * {@link Loot} object. By the time this event is fired,
     * the player's inventory will have (possibly) been mutated,
     * a {@link PickupPacket} will have been sent, and the loot
     * object will have been removed; the "new" loot
     * item (which is created if the old one isn't completely
     * consumed) will have also been created (meaning that
     * {@link Events.loot_will_generate} and
     * {@link Events.loot_did_generate} will have fired)
     */
    loot_did_interact: makeEvent(),

    /**
     * Emitted in {@link Game.addBullet()} just before the {@link Bullet} constructor
     * is invoked. Cancelling this event will cancel bullet creation. Note that bullets
     * whose range are less than or equal to 0 will not trigger this event.
     */
    bullet_will_spawn: makeEvent(true),
    /**
     * Emitted in {@link Game.addBullet()} after the bullet has been created. The bullet
     * object will have already been added to relevant collections.
     */
    bullet_did_spawn: makeEvent(),

    /**
     * Emitted at the start of the {@link GameMap.generateBuilding()}
     * method, which is invoked during map generation
     *
     * Cancelling this event will prevent the building in question from generating
     */
    building_will_generate: makeEvent(true),
    /**
     * Emitted at the end of the {@link GameMap.generateBuilding()}
     * method, which is invoked during map generation
     */
    building_did_generate: makeEvent(),
    /**
     * Emitted when a building with a damageable ceiling has had
     * its ceiling damaged. This usually happens by destroying
     * one of the building's walls
     *
     * Cancelling this event prevents the damage from being applied
     */
    building_will_damage_ceiling: makeEvent(true),
    /**
     * Emitted when a building with a damageable ceiling is about
     * to receive damage to said ceiling, usually by means of
     * destroying one of its walls
     */
    building_did_damage_ceiling: makeEvent(),
    /**
     * Emitted when a building's ceiling is destroyed by means
     * of having too many of its walls destroyed. The building
     * will have been marked as "dead" and "partially dirty".
     */
    building_did_destroy_ceiling: makeEvent(),

    /**
     * Emitted when {@link Game.summonAirdrop()} is called.
     * A desired position will be received, but the actual
     * position will not have yet been determined
     *
     * Cancelling this event will prevent the airdrop from being summoned
     */
    airdrop_will_summon: makeEvent(true),
    /**
     * Emitted when {@link Game.summonAirdrop()} is called.
     * The position of the airdrop and its plane will have
     * been decided, and it will have been scheduled.
     */
    airdrop_did_summon: makeEvent(),
    /**
     * Emitted when a {@link Parachute} object hits the ground.
     * The parachute object will have been removed, and the
     * corresponding airdrop crate will have been generated
     * (meaning that this event is always fired after an
     * {@link Events.obstacle_did_generate}). No particles will
     * have been spawned, and no crushing damage will have been
     * applied
     */
    airdrop_landed: makeEvent(),

    /**
     * Emitted when the toxic gas has run its logic
     */
    gas_did_tick: makeEvent(),
    /**
     * Emitted when the gas is set to advance. If this event is
     * emitted, then the config has not disabled the gas (which is
     * to say, `COnfig.gas.mode !== GasMode.Disabled`) and there
     * exists a "next stage" to transition to.
     *
     * Cancelling this event prevents the transition from occurring.
     * Note that if this event is cancelled, the next gas stage
     * transition is not scheduled; you must therefore do that
     * yourself if you wish
     */
    gas_will_advance: makeEvent(true),
    /**
     * Emitted when the gas has finished transitioning to a new stage
     */
    gas_did_advance: makeEvent(),

    /**
     * Emitted when a game is created, near the end of
     * {@link Game}'s constructor. Relevant websocket
     * listeners will have been set up, plugins will have been
     * loaded, and the {@link Grid grid}, {@link GameMap game map},
     * and {@link Gas gas} will have been loaded. The game
     * loop will not have been started
     */
    game_created: makeEvent(),
    /**
     * Emitted at the end of a game tick. All side-effects
     * will have occurred (including the potential dispatch
     * of {@link Events.game_end}), but the next tick will
     * not have been scheduled.
     */
    game_tick: makeEvent(),
    /**
     * Emitted when a player or team is determined to have
     * won the game, thereby ending it. The server will not
     * have been stopped yet
     */
    game_end: makeEvent(),

    // #region TF events
    /**
     * Emitted when a TF building is about to first be constructed. The difference between
     * this event and {@link Events.tf_building_will_create} is that the latter is called for
     * any building placement done for a player (ex: other plugins). In a normal gameplay loop,
     * this event is also emitted before metal is taken, whereas {@link Events.tf_building_will_create}
     * is emitted after it.
     *
     * Cancelling this event prevents the building from being constructed, and makes it cost
     * no metal. The toolbox item will still be stowed.
     */
    tf_building_will_construct: makeEvent(true),
    /**
     * Emitted when a TF building is about to be created. Cancelling this event prevents
     * the building from being created
     */
    tf_building_will_create: makeEvent(true),
    /**
     * Emitted after a TF building has been created. At this stage, it will begin its
     * construction animation. The building will have been added to the game's grid, but not
     * to the owning player's building map.
     */
    tf_building_did_create: makeEvent(),
    /**
     * Emitted when a player picks up one of their buildings to move it somewhere else. Checks
     * for validity (example: is the building dead? is it ours? etc) will have already succeeded,
     * but the building will not yet have been picked up. Cancelling this event prevents the
     * building from being picked up.
     */
    tf_building_will_start_hauling: makeEvent(true),
    /**
     * Emitted when a player has picked up one of their buildings to move it elsewhere.
     * The building object will have been removed from the world, and will be in the player's
     * arms
     */
    tf_building_did_start_hauling: makeEvent(),
    /**
     * Emitted when a player is about to place their redeployed building. Placement validity
     * will have already been validated, but the building will not have been placed (and is
     * thus still in the player's arms). Cancelling this event cancels the placement
     */
    tf_building_will_start_redeploy: makeEvent(true),
    /**
     * Emitted when a player has placed their redeployed building
     */
    tf_building_did_start_redeploy: makeEvent(),
    /**
     * Emitted when a TF building has finished its construction animation. Called at the very
     * start of {@link TFBuilding._onFinishedBuild()}. Note that this is also called for
     * redeploying buildings
     */
    tf_building_did_finish_construction: makeEvent(),
    /**
     * Emitted analogously to when {@link Events.obstacle_will_damage} is emitted
     */
    tf_building_will_damage: makeEvent(true),
    /**
     * Emitted analogously to when {@link Events.obstacle_did_damage} is emitted
     */
    tf_building_did_damage: makeEvent(),
    /**
     * Emitted when a TFBuilding is about to be destroyed. Variables and collections
     * will not have been updated.
     */
    tf_building_will_destroy: makeEvent(),
    /**
     * Emitted when a TFBuilding has been destroyed. Variables and collections
     * will have been updated.
     */
    tf_building_did_destroy: makeEvent(),
    /**
     * Emitted when a Sentry fires a bullet
     */
    tf_sentry_did_bullet_fire: makeEvent(),
    /**
     * Emitted when a Sentry fires a rocket
     */
    tf_sentry_did_rocket_fire: makeEvent()
    // #endregion
};

export interface EventDataMap {
    readonly player_will_connect: never
    readonly player_did_connect: Player

    readonly player_will_join: {
        readonly player: Player
        readonly joinPacket: JoinData
    }
    readonly player_did_join: {
        readonly player: Player
        readonly joinPacket: JoinData
    }

    readonly player_disconnect: Player
    readonly player_update: Player
    readonly player_start_attacking: Player
    readonly player_stop_attacking: Player
    readonly player_start_attacking_alt: Player
    readonly player_stop_attacking_alt: Player
    readonly player_will_drop_weapon: {
        readonly player: Player
        readonly slot: number
        readonly force: boolean
    }
    readonly player_did_drop_weapon: {
        readonly player: Player
        readonly item: InventoryItem
        readonly slot: number
        readonly force: boolean
    }
    readonly player_input: {
        readonly player: Player
        readonly packet: InputData
    }
    readonly player_will_emote: {
        readonly player: Player
        readonly emote: EmoteDefinition
    }
    readonly player_did_emote: {
        readonly player: Player
        readonly emote: EmoteDefinition
    }
    readonly player_will_map_ping: {
        readonly player: Player
        readonly ping: PlayerPing
        readonly position: Vector
    }
    readonly player_did_map_ping: {
        readonly player: Player
        readonly ping: PlayerPing
        readonly position: Vector
    }
    readonly player_damage: PlayerDamageEvent
    readonly player_will_piercing_damaged: PlayerDamageEvent & { readonly friendlyFire: boolean }
    readonly player_did_piercing_damaged: PlayerDamageEvent
    readonly player_will_die: Omit<PlayerDamageEvent, "params"> & { readonly params: Omit<DamageParams, "amount"> }
    readonly player_did_die: Omit<PlayerDamageEvent, "params"> & { readonly params: Omit<DamageParams, "amount"> }
    readonly player_did_win: Player

    readonly inv_item_equip: InventoryItem
    readonly inv_item_unequip: InventoryItem
    readonly inv_item_use: InventoryItem
    readonly inv_item_stop_use: InventoryItem
    readonly inv_item_use_alt: InventoryItem
    readonly inv_item_stop_use_alt: InventoryItem
    readonly inv_item_stats_changed: {
        readonly item: InventoryItem
        /**
         * Specific type will be `(typeof item)["stats"]`
         */
        readonly oldStats: InventoryItem["stats"]
        /**
         * Specific type will be `(typeof item)["stats"]`
         */
        readonly newStats: InventoryItem["stats"]
        /**
         * Specific type will be `{ readonly [K in (typeof item)["stats"]]: boolean }`
         */
        readonly diff: {
            readonly [K in keyof InventoryItem["stats"]]: boolean
        }
    }
    readonly inv_item_modifiers_changed: {
        readonly item: InventoryItem
        /**
         * Specific type will be `(typeof item)["modifiers"]`
         */
        readonly oldMods: PlayerModifiers
        /**
         * Specific type will be `(typeof item)["modifiers"]`
         */
        readonly newMods: PlayerModifiers
        /**
         * Specific type will be `{ readonly [K in (typeof item)["modifiers"]]: boolean }`
         */
        readonly diff: Readonly<Record<Exclude<keyof PlayerModifiers, "on">, boolean>>
    }

    readonly explosion_will_occur: Explosion
    readonly explosion_did_occur: Explosion

    readonly obstacle_will_generate: {
        readonly type: ObstacleDefinition
        readonly position: Vector
        readonly rotation: number
        readonly layer: number
        readonly scale: number
        readonly variation?: Variation
        readonly lootSpawnOffset?: Vector
        readonly parentBuilding?: Building
        readonly puzzlePiece?: string | boolean
        readonly locked?: boolean
        readonly activated?: boolean
        readonly waterOverlay?: boolean
    }
    readonly obstacle_did_generate: Obstacle
    readonly obstacle_will_damage: ObstacleDamageEvent
    readonly obstacle_did_damage: ObstacleDamageEvent
    readonly obstacle_will_destroy: ObstacleDamageEvent
    readonly obstacle_did_destroy: ObstacleDamageEvent
    readonly obstacle_will_interact: {
        readonly obstacle: Obstacle
        readonly player?: Player
    }
    readonly obstacle_did_interact: {
        readonly obstacle: Obstacle
        readonly player?: Player
    }

    readonly loot_will_generate: {
        readonly definition: LootDefinition
        readonly position: Vector
        readonly layer: Layer
        readonly count?: number
        readonly pushVel?: number
        readonly jitterSpawn?: boolean
        readonly data?: ItemData // with the same definition as the 'definition' field
    }
    readonly loot_did_generate: {
        readonly loot: Loot
        readonly position: Vector
        readonly layer: Layer
        readonly count?: number
        readonly pushVel?: number
        readonly jitterSpawn?: boolean
    }
    readonly loot_will_interact: {
        readonly loot: Loot
        readonly canPickup?: boolean | InventoryMessages
        readonly player: Player
    }
    readonly loot_did_interact: {
        readonly loot: Loot
        readonly player: Player
    }

    readonly bullet_will_spawn: {
        readonly source: GunItem | Explosion | TFBuilding
        readonly shooter: GameObject
        readonly options: Omit<ServerBulletOptions, "idString"> & { readonly idString?: ReferenceTo<BulletDefinition> }
    }
    readonly bullet_did_spawn: Bullet

    readonly building_will_generate: {
        readonly definition: BuildingDefinition
        readonly position: Vector
        readonly orientation: Orientation
        readonly layer: number
    }
    readonly building_did_generate: Building
    readonly building_will_damage_ceiling: {
        readonly building: Building
        readonly damage: number
    }
    readonly building_did_damage_ceiling: {
        readonly building: Building
        readonly damage: number
    }
    readonly building_did_destroy_ceiling: Building

    readonly airdrop_will_summon: {
        /**
         * This is the airdrop's _desired_ location, which may
         * or may not differ from where it will end up, all depending
         * on the terrain present at that location
         */
        readonly position: Vector
    }
    readonly airdrop_did_summon: {
        readonly airdrop: Airdrop
        /**
         * This is the airdrop's _actual_ location, which may
         * or may not differ from where it requested to land, all
         * depending on the terrain present at its requested location
         */
        readonly position: Vector
    }
    readonly airdrop_landed: Airdrop

    readonly gas_did_tick: Gas
    readonly gas_will_advance: {
        readonly gas: Gas
        /**
         * The stage that is being transitioned to
         */
        readonly nextStage: GasStage
    }
    readonly gas_did_advance: {
        readonly gas: Gas
        /**
         * The stage that was transitioned from
         */
        readonly prevStage: GasStage
    }

    readonly game_created: Game
    readonly game_tick: Game
    readonly game_end: Game

    readonly tf_building_will_construct: {
        readonly definition: TFBuildingDefinition
        readonly owner: Player
        readonly position: Vector
        readonly rotation: number
        readonly mini: boolean
        readonly layer?: Layer | number
        readonly projectedCost: number
    }
    readonly tf_building_will_create: {
        readonly definition: TFBuildingDefinition
        readonly position: Vector
        readonly rotation: number
        readonly owner: Player
        readonly level?: number
        readonly mini: boolean
        readonly layer?: Layer | number
    }
    readonly tf_building_did_create: TFBuilding
    readonly tf_building_will_start_hauling: TFBuilding
    readonly tf_building_did_start_hauling: TFBuilding
    readonly tf_building_will_start_redeploy: {
        readonly building: TFBuilding
        readonly params: {
            readonly position: Vector
            readonly rotation: number
        }
    }
    readonly tf_building_did_start_redeploy: {
        readonly building: TFBuilding
        readonly params: {
            readonly position: Vector
            readonly rotation: number
        }
    }
    readonly tf_building_did_finish_construction: TFBuilding
    readonly tf_building_will_damage: TFBuildingDamageEvent
    readonly tf_building_did_damage: TFBuildingDamageEvent
    readonly tf_building_will_destroy: {
        readonly tfBuilding: TFBuilding
        readonly params?: Omit<DamageParams, "amount">
    }
    readonly tf_building_did_destroy: {
        readonly tfBuilding: TFBuilding
        readonly params?: Omit<DamageParams, "amount">
    }
    readonly tf_sentry_did_bullet_fire: TFBuildingForType<TFBuildingType.Sentry>
    readonly tf_sentry_did_rocket_fire: TFBuildingForType<TFBuildingType.Sentry>
}

export type EventTypes = keyof typeof Events;

type ArgsFor<Key extends EventTypes> = [EventDataMap[Key]] extends [never] ? [] : [EventDataMap[Key]];
type EventData<Key extends EventTypes> = [
    {
        /**
         * Prevents any listener after this one from executing
         */
        // you're actually so stupid
        // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
        stopImmediatePropagation(this: void): void
    } & (
        (typeof Events)[Key]["cancellable"] extends true
            ? {
                /**
                 * Marks the event as "to be cancelled", meaning that side-effects related to
                 * this event should not occur. Check each event's documentation for what exactly
                 * cancelling an event entails
                 */
                // sod off
                // eslint-disable-next-line @typescript-eslint/no-invalid-void-type
                cancel(this: void): void
                /**
                 * Whether this event has been cancelled. This value is accurate as of the start
                 * of the callback
                 */
                readonly isCancelled: boolean
            }
            : object
    )
];

export type EventHandler<Ev extends EventTypes = EventTypes> = (...[data, event]: [...ArgsFor<Ev>, ...EventData<Ev>]) => void;

type EventHandlers = {
    [K in EventTypes]?: Array<EventHandler<K>>
};

// basically file-scoped access to an emit method
const pluginDispatchers = new ExtendedMap<
    GamePlugin,
    <Ev extends EventTypes = EventTypes>(eventType: Ev, ...[data, event]: [...ArgsFor<Ev>, ...EventData<Ev>]) => void
>();

export abstract class GamePlugin {
    private readonly _events: EventHandlers = {};

    constructor(public readonly game: Game) {
        this.initListeners();
        pluginDispatchers.set(
            this,
            <Ev extends EventTypes>(eventType: Ev, ...args: [...ArgsFor<Ev>, ...EventData<Ev>]) => {
                const events = this._events[eventType];
                if (events === undefined) return;

                let i = 0;
                for (const event of events) {
                    try {
                        event(...args);
                    } catch (e) {
                        console.error(
                            `While dispatching event '${eventType}', listener at index ${i}`
                            + ` (source: ${this.constructor.name}) threw an error (provided below):`
                        );
                        console.error(e);
                    }
                    ++i;
                }
            }
        );
    }

    /**
     * Method responsible for adding any listeners regulating this plugin's behavior
     */
    protected abstract initListeners(): void;

    on<Ev extends EventTypes>(eventType: Ev, cb: EventHandler<Ev>): void {
        ((this._events[eventType] as Set<typeof cb> | undefined) ??= new Set()).add(cb);
    }

    off<Ev extends EventTypes>(eventType: Ev, cb?: EventHandler<Ev>): void {
        if (!cb) {
            this._events[eventType] = undefined;
            return;
        }

        (this._events[eventType] as Set<typeof cb> | undefined)?.delete(cb);
    }
}

/**
 * This class manages plugins and game events
 */
export class PluginManager {
    private readonly _plugins = new Set<GamePlugin>();

    constructor(readonly game: Game) {}

    /**
     * Returns the `GamePlugin` instance which cancelled the event, or `undefined`
     * if the event was not cancelled
     */
    emit<Ev extends EventTypes>(eventType: Ev, ...args: ArgsFor<Ev>): GamePlugin | undefined {
        let cancelSource = undefined;
        let isCancelled = false;
        let plugin: GamePlugin;
        let continueDispatch = true;

        const evData = [{
            stopImmediatePropagation() { continueDispatch = false; },
            ...(
                Events[eventType].cancellable
                    ? {
                        cancel() { isCancelled = true; cancelSource = plugin; },
                        isCancelled: isCancelled
                    }
                    : {}
            )
        }] as EventData<Ev>;

        for (plugin of this._plugins) {
            pluginDispatchers.get(plugin)?.(eventType, ...args, ...evData);
            if (!continueDispatch) break;
        }

        return cancelSource;
    }

    loadPlugin(pluginClass: new (game: Game) => GamePlugin): void {
        for (const plugin of this._plugins) {
            if (plugin instanceof pluginClass) {
                console.warn(`Plugin ${pluginClass.name} already loaded`);
                return;
            }
        }
        try {
            const plugin = new pluginClass(this.game);
            this._plugins.add(plugin);
            this.game.log(`Plugin ${pluginClass.name} loaded`);
        } catch (error) {
            console.error(`Failed to load plugin ${pluginClass.name}, err:`, error);
        }
    }

    unloadPlugin(plugin: GamePlugin): void {
        this._plugins.delete(plugin);
    }

    loadPlugins(): void {
        for (const plugin of Config.plugins) {
            this.loadPlugin(plugin);
        }
    }
}
