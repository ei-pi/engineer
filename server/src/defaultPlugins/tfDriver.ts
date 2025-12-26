import { AnimationType } from "@common/constants";
import { Guns, type SingleGunNarrowing } from "@common/definitions/items/guns";
import { Throwables } from "@common/definitions/items/throwables";
import { Loots } from "@common/definitions/loots";
import { StatusFXIds, type TFDamageConds } from "@common/definitions/statusFX";
import { TFBuildings } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFSentryConstants } from "@common/definitions/tf/tfConstants";
import { cowManglerChargeShot, tfSentryRockets } from "@common/definitions/tf/tfEntities";
import { DamageSources, type KillData } from "@common/packets/killPacket";
import { PacketType } from "@common/packets/packet";
import { adjacentOrEqualLayer } from "@common/utils/layer";
import { Geometry, Numeric } from "@common/utils/math";
import type { Mutable, Timeout } from "@common/utils/misc";
import { DefinitionType } from "@common/utils/objectDefinitions";
import { FloorNames } from "@common/utils/terrain";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { ReloadAction } from "../inventory/action";
import type { GunItem } from "../inventory/gunItem";
import { Bullet } from "../objects/bullet";
import type { Explosion } from "../objects/explosion";
import type { DamageParams, GameObject } from "../objects/gameObject";
import { type Player } from "../objects/player";
import { TFBuilding, type TFBuildingForType } from "../objects/tfBuilding";
import { GamePlugin } from "../pluginManager";
import { CowManglerChargeShot, CowManglerShot } from "./tf/custom/cowManglerShot";
import { TFCrossbowSyringe } from "./tf/custom/crossbowSyringe";
import { DragonFuryShot } from "./tf/custom/dragonsFuryShot";
import { TFScNrgBall } from "./tf/custom/scNrgBall";
import { TFPill } from "./tf/custom/tfPill";
import { TFRocket } from "./tf/custom/tfRocket";
import { axtinguisherId, cowManglerChargeId, cowManglerChargeShotId, cowManglerExplosionId, cowManglerId, cowManglerShotId, crusadersCrossbowId, directPillExplosionId, disciplinaryActionId, dragonsFuryId, dragonsFuryShotId, eurekaEffectId, flareGunId, frontierJusticeAusId, frontierJusticeId, grenadeLauncherId, grenadeLauncherPill, gunslingerId, isFrontierJustice, jagId, neonAnnihilatorId, pomsonId, rescueRangerId, rocketLauncherId, rocketLauncherShotId, rollerPillExplosionId, scExplosionId, shortCircuitId, southernHospitalityId, specialAmmoId, ullapoolCaberId, ullapoolCaberUsedId, widowmakerId, wranglerId } from "./tf/tfUtils";

/**
 * Plugin to drive lots of the internal game logic
 */
export class TFDriver extends GamePlugin {
    protected override initListeners(): void {
        const updateSentryAmmoCount = (player: Player): void => {
            const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
            const bulletCount = sentry?.ammo ?? 0;
            const rocketCount = sentry?.levelData.rockets !== undefined ? sentry.rockets : Infinity;

            for (const weapon of player.inventory.weapons) {
                if (!weapon?.isGun || weapon.definition.idString !== wranglerId) continue;

                weapon.ammo = bulletCount;
                player.inventory.items.setItem(specialAmmoId, rocketCount);
                player.dirty.items = true;
                player.dirty.weapons = true;
                player.setPartialDirty();
            }
        };

        const wranglerMap = new Map<Player, boolean>();
        const wranglerTimeouts = new Map<Player, NodeJS.Timeout>();
        const wranglerSwitchDelay = Guns.fromStringSafe(wranglerId)?.switchDelay ?? 250;

        const gunslingerStrikeMap = new Map<Player, [number, number]>();
        //                                           ^^^^^^  ^^^^^^
        //                                           count   timestamp

        const rescueRangerMFDMap = new Map<Player, Timeout>();
        const buildingBoostTimeouts = new Map<TFBuilding, Map<Player, NodeJS.Timeout>>();
        const pomsonFireTimeouts = new Map<GameObject, Set<Timeout>>();
        const axtinguisherStrikeMap = new Map<Player, [number, number]>();
        //                                             ^^^^^^  ^^^^^^
        //                                             count   target id
        const manglerChargeShotTimeouts = new Map<Player, Set<Timeout>>();

        const makeMapClearer = <T>(targetCollection: Map<T, Set<Timeout>>) => (target: T): void => {
            const timeouts = targetCollection.get(target);
            if (timeouts === undefined) return;
            for (const timeout of timeouts) timeout.kill();
            targetCollection.delete(target);
        };

        const clearPomsonTimeouts = makeMapClearer(pomsonFireTimeouts);
        const clearManglerTimeouts = makeMapClearer(manglerChargeShotTimeouts);

        this.on("loot_will_generate", ({ definition }, ev) => {
            if (definition.idString === specialAmmoId) ev.cancel();
        });

        this.on("loot_did_interact", ({ loot, player }) => {
            const idString = loot.definition.idString;
            switch (idString) {
                case wranglerId: {
                    updateSentryAmmoCount(player);
                    break;
                }
                case gunslingerId: {
                    // when picking up a Gunslinger, detonate any leveled Sentry
                    const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
                    if (sentry !== undefined && !sentry.isMini) {
                        sentry.die();
                    }

                    if (player.tfHaulingBuilding === TFBuildings.fromString(TFBuildingType.Sentry)) {
                        player.exitTFHaulingState();
                    }
                    break;
                }
                case rescueRangerId: {
                    if (player.tfIsMovingBuilding) {
                        player.statusFx.addItem(StatusFXIds.TFMarkedForDeath);
                        player.dirty.statusFx = true;
                        player.setPartialDirty();

                        rescueRangerMFDMap.get(player)?.kill();
                    }
                    break;
                }
                default: {
                    if (loot.definition.defType !== DefinitionType.Melee || !loot.definition.tfIsWrench) {
                        player.tfIncomingMetalPenalty = 1;
                        return;
                    }

                    if (idString === eurekaEffectId) {
                        player.tfIncomingMetalPenalty = TFConstants.eurekaEffectMetalPenalty;
                    }

                    // when picking up a wrench, detonate any mini Sentry
                    const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
                    if (sentry?.isMini) {
                        sentry.die();
                    }

                    if (player.tfHaulingBuilding === TFBuildings.fromString(TFBuildingType.Sentry)) {
                        player.exitTFHaulingState();
                    }
                }
                // yes, this *does* mean that if you drop a wrench/gunslinger, your sentry will not be destroyed
                // sentry destruction only happens when picking up an incompatible item, it doesn't happen
                // when dropping a compatible one
            }
        });

        this.on("player_will_drop_weapon", ({ player, slot }, ev) => {
            const dropTargetId = player.inventory.weapons[slot]?.definition.idString;
            if (
                player.tfIsMovingBuilding
                && dropTargetId === rescueRangerId
            ) {
                // prevent dropping the rescue ranger while moving buildings
                ev.cancel();
            }

            if (
                (manglerChargeShotTimeouts.get(player)?.size ?? 0) !== 0
                && dropTargetId === cowManglerId
            ) {
                // can't drop the cow mangler while charge-shotting
                ev.cancel();
            }
        });

        this.on("player_did_drop_weapon", ({ player, item }) => {
            switch (item.definition.idString) {
                case gunslingerId: {
                    gunslingerStrikeMap.delete(player);
                    break;
                }
                case pomsonId: {
                    clearPomsonTimeouts(player);
                    break;
                }
                case cowManglerId: {
                    clearManglerTimeouts(player);
                    break;
                }
                case eurekaEffectId: {
                    player.tfIncomingMetalPenalty = 1;
                    break;
                }
            }
        });

        this.on("bullet_will_spawn", (params, ev) => {
            const game = this.game;
            const { shooter, source, options } = params;

            switch (params.source.definition.idString) {
                case pomsonId: {
                    if (params.options.reflectionCount) break;
                    ev.cancel();

                    let timeouts = pomsonFireTimeouts.get(shooter);
                    if (timeouts === undefined) {
                        pomsonFireTimeouts.set(shooter, timeouts = new Set());
                    }

                    const timeout = game.addTimeout(() => {
                        timeouts.delete(timeout);
                        if (shooter.dead || (shooter.isPlayer && shooter.activeItemDefinition.idString !== pomsonId)) return;

                        const reference = source.definition.defType === DefinitionType.Gun && source.definition.isDual
                            ? Loots.fromString<SingleGunNarrowing>(source.definition.singleVariant)
                            : source.definition;
                        const idString = options.idString ?? `${reference.idString}_bullet`;

                        const bullet = new Bullet(
                            game,
                            source,
                            shooter,
                            {
                                ...options,
                                idString
                            }
                        );

                        game.bullets.add(bullet);
                        game.newBullets.push(bullet);

                        game.pluginManager.emit("bullet_did_spawn", bullet);
                    }, 100);
                    timeouts.add(timeout);
                    break;
                }
            }
        });

        this.on("bullet_did_spawn", bullet => {
            switch (bullet.sourceGun.definition.idString) {
                case crusadersCrossbowId: {
                    Object.setPrototypeOf(bullet, TFCrossbowSyringe.prototype);
                    break;
                }
                case shortCircuitId:
                case cowManglerId: {
                    if (bullet.tfAttributes?.tfCrit) {
                        (bullet as Mutable<Bullet>).tfAttributes = { tfMiniCrit: true, tfCrit: false };
                    }
                    break;
                }
            }
        });

        this.on("inv_item_use", (item, ev) => {
            const player = item.owner;

            if (!item.isGun) return;

            const takeMetalCost = (cost: number): boolean => {
                if (player.tfMetal >= cost) {
                    player.tfMetal -= cost;
                    item.ammo = player.tfMetal + 1; // off-by-one error
                    return false;
                }

                ev.cancel();
                player.startedAttacking = false;
                player.disableInvulnerability();
                player.animation = AnimationType.GunClick;
                player.setPartialDirty();
                // @ts-expect-error silli
                item._consecutiveShots = 0;
                return true;
            };

            switch (item.definition.idString) {
                case widowmakerId: {
                    takeMetalCost(TFConstants.widowmakerShotCost);
                    break;
                }
                case shortCircuitId: {
                    takeMetalCost(TFConstants.shortCircuitTaserCost);
                    break;
                }
                case wranglerId: {
                    const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
                    if (sentry !== undefined) {
                        sentry.startWranglerAttacking();
                        updateSentryAmmoCount(player);
                        item.ammo++; // off-by-one error
                    }
                    break;
                }
                case frontierJusticeId:
                case frontierJusticeAusId: {
                    if (player.tfRevengeCrits > 0) {
                        if (player.tfRevengeCrits === 1) {
                            this.game.addTimeout(() => player.statusFx.removeItem(StatusFXIds.TFRevengeCrits), 0);
                        }

                        --player.tfRevengeCrits;
                    }
                    break;
                }
                case cowManglerId: {
                    if ((manglerChargeShotTimeouts.get(player)?.size ?? 0) !== 0) {
                        ev.cancel();
                        break;
                    }

                    const proj = new CowManglerShot(
                        player.game,
                        determineProjectileSpawn(item, player, Throwables.fromString(cowManglerShotId).hitboxRadius),
                        player.layer,
                        item,
                        player
                    );

                    player.game.grid.addObject(proj);

                    break;
                }
                case grenadeLauncherId: {
                    const proj = new TFPill(
                        player.game,
                        determineProjectileSpawn(item, player, Throwables.fromString(grenadeLauncherPill).hitboxRadius),
                        player.layer,
                        item,
                        player
                    );

                    player.game.grid.addObject(proj);
                    break;
                }
                case rocketLauncherId: {
                    const proj = new TFRocket(
                        player.game,
                        determineProjectileSpawn(item, player, Throwables.fromString(rocketLauncherShotId).hitboxRadius),
                        player.layer,
                        item,
                        player
                    );

                    player.game.grid.addObject(proj);

                    break;
                }
                case dragonsFuryId: {
                    item._currentCooldown = item.definition.fireDelay;
                    const proj = new DragonFuryShot(
                        player.game,
                        determineProjectileSpawn(item, player, Throwables.fromString(dragonsFuryShotId).hitboxRadius),
                        player.layer,
                        item,
                        player
                    );

                    player.game.grid.addObject(proj);

                    break;
                }
            }
        });

        function determineProjectileSpawn(item: GunItem, owner: Player, padding = 0.2): Vector {
            const definition = item.definition;
            const jitter = definition.jitterRadius ?? 0;

            const offset = definition.isDual
                ? (item.altFire ? -1 : 1) * definition.leftRightOffset
                : (definition.bulletOffset ?? 0);

            const ownerPos = owner.position;
            const startPosition = offset !== 0
                ? Vec.add(ownerPos, Vec.rotate(Vec.create(0, offset), owner.rotation))
                : ownerPos;

            let position = Vec.add(
                ownerPos,
                Vec.scale(Vec.rotate(Vec.create(definition.length, offset), owner.rotation), owner.sizeMod)
            );

            let distToPos = Geometry.distanceSquared(startPosition, position);
            const pad = Vec.rotate(Vec.create(padding + jitter, 0), owner.rotation);
            for (const object of owner.game.grid.intersectsLine(startPosition, position)) {
                if (
                    object.dead
                    || object.hitbox === undefined
                    || !(object.isObstacle || object.isTFBuilding || object.isBuilding)
                    || !adjacentOrEqualLayer(owner.layer, object.layer)
                    || object.definition.noCollisions
                    || (object.isObstacle && object.definition.isStair)
                ) continue;

                const intersection = object.hitbox.intersectsLine(startPosition, position);
                if (intersection === null) continue;

                if (distToPos > Geometry.distanceSquared(startPosition, intersection.point)) {
                    position = Vec.sub(intersection.point, pad);
                    distToPos = Geometry.distanceSquared(startPosition, position);
                }
            }

            return position;
        }

        this.on("inv_item_use_alt", (item, ev) => {
            const player = item.owner;

            if (player.tfIsHauling || player.tfPdaActive) return;

            switch (item.definition.idString) {
                case wranglerId: {
                    const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
                    if (sentry !== undefined) {
                        sentry.startWranglerAttackingAlt();
                        updateSentryAmmoCount(player);
                    }
                    break;
                }
                case shortCircuitId: {
                    if (player.tfMetal < TFConstants.shortCircuitNrgBallCost) {
                        ev.cancel();
                        player.startedAttackingAlt = false;
                        player.disableInvulnerability();
                        player.animation = AnimationType.GunClick;
                        player.setPartialDirty();
                        // @ts-expect-error silli
                        item._consecutiveShots = 0;
                        break;
                    }

                    player.tfMetal -= TFConstants.shortCircuitNrgBallCost;

                    player.disableInvulnerability();
                    player.animation = AnimationType.GunFireAlt;
                    player.setPartialDirty();

                    const proj = new TFScNrgBall(
                        player.game,
                        determineProjectileSpawn(item as GunItem, player),
                        player.layer,
                        item,
                        player
                    );
                    player.game.grid.addObject(proj);

                    break;
                }
                case rescueRangerId: {
                    const aimPoint = Vec.add(player.position, Vec.fromPolar(player.rotation, player.distanceToMouse));

                    const cantAfford = player.tfMetal < TFConstants.rescueRangerYoinkCost;
                    let didntYoink = true;

                    for (const [, building] of player.tfBuildings) {
                        if (
                            !building?.canInteract(player)
                            || !building.hitbox.isPointInside(aimPoint)
                        ) continue;

                        if (player.distanceToMouse > TFConstants.rescueRangerYoinkGraceDistance) {
                            /*
                                in a top-down game, it's easy to have your line-of-sight blocked without you
                                realizing it—as opposed to a first-person shooter where a blocked line of sight
                                is trivial to detect from the player's pov
                                however, zero restrictions allows you to do things like pick up a building downstairs in a
                                bunker whilst above ground
                                so, we take a middle ground—only do line-of-sight if trying to pick up a building on
                                another layer
                            */

                            if (
                                !adjacentOrEqualLayer(player.layer, building.layer) &&
                                this.game.grid.testOnLine(
                                    player.position, aimPoint,
                                    object => { // disallow yoinking if the object in question…
                                        return !object.dead                                                        // isn't dead
                                            && object.hitbox !== undefined                                         // has a hitbox
                                            && (                                                                   // is one of the following:
                                                (object.isObstacle && !object.definition.isStair)                  // a non-stair obstacle
                                                || object.isBuilding                                               // a building
                                                || (
                                                    object.isTFBuilding                                            // a tf building
                                                    && !areFriendlyPlayers(player, object.owner)                   // which is not friendly
                                                )
                                            )
                                            && adjacentOrEqualLayer(player.layer, object.layer)                    // is on an adjacent or equal layer
                                            && !object.definition.noCollisions                                     // has collisions
                                            && object.hitbox.intersectsLine(player.position, aimPoint) !== null    // and blocks our line-of-sight
                                        ;
                                    }
                                )
                            ) continue;

                            player.tfMetal -= TFConstants.rescueRangerYoinkCost;
                        }

                        didntYoink = false;
                        building.interact();
                        player.disableInvulnerability();
                        player.animation = AnimationType.GunFireAlt;
                        player.setPartialDirty();
                        player.tfYoinkTarget = building.position;
                        break;
                    }

                    if (didntYoink && cantAfford) {
                        ev.cancel();
                        player.startedAttackingAlt = false;
                        player.disableInvulnerability();
                        player.animation = AnimationType.GunClick;
                        player.setPartialDirty();
                        // @ts-expect-error silli
                        item._consecutiveShots = 0;
                        break;
                    }

                    break;
                }
                case cowManglerId: {
                    const def = Guns.fromString(cowManglerId);
                    const it = item as GunItem;

                    if (it.ammo < def.capacity) break;
                    if ((manglerChargeShotTimeouts.get(player)?.size ?? 0) !== 0) {
                        ev.cancel();
                        break;
                    }

                    player.cancelAction();
                    player.disableInvulnerability();
                    player.tfChargingShot = true;
                    player.setDirty();

                    let timeouts = manglerChargeShotTimeouts.get(player);
                    if (timeouts === undefined) {
                        manglerChargeShotTimeouts.set(player, timeouts = new Set());
                    }

                    const chargeTime = TFConstants.cowManglerChargeShotTime;
                    const timeout = this.game.addTimeout(() => {
                        timeouts.delete(timeout);

                        if (player.dead) return;

                        it.ammo = 0;
                        player.dirty.weapons = true;
                        player.tfChargingShot = false;
                        player.setDirty();

                        // @ts-expect-error silli
                        it._consecutiveShots = 0;
                        // @ts-expect-error silli
                        it._reloadTimeout?.kill();
                        // @ts-expect-error silli
                        it._reloadTimeout = this.game.addTimeout(
                            () => it.reload(true),
                            it.definition.fireDelay
                        );

                        const proj = new CowManglerChargeShot(
                            player.game,
                            determineProjectileSpawn(it, player, Throwables.fromString(cowManglerChargeShotId).hitboxRadius),
                            player.layer,
                            it,
                            player
                        );

                        player.game.grid.addObject(proj);
                    }, chargeTime);
                    timeouts.add(timeout);

                    player.recoil.active = true;
                    player.recoil.time = player.game.now + chargeTime;
                    player.recoil.multiplier = def.recoilMultiplier;
                    break;
                }
                case eurekaEffectId: {
                    const teleExit = player.tfBuildings.get(TFBuildingType.TeleExit);

                    if (
                        teleExit === undefined
                        || teleExit.dead
                        || teleExit.upgrading
                        || player.tfEurekaEffectTeleporting
                        || player.tfIsBeingTeleported
                        || player.dead
                        || player.disconnected
                        || player.downed
                    ) {
                        break;
                    }

                    player.cancelAction();
                    player.tfEurekaEffectTeleporting = true;
                    player.movement.up = false;
                    player.movement.left = false;
                    player.movement.right = false;
                    player.movement.down = false;
                    player.setDirty();

                    this.game.addTimeout(() => {
                        player.tfEurekaEffectTeleporting = false;

                        if (
                            teleExit.dead
                            || teleExit.upgrading
                            || player.tfIsBeingTeleported
                            || player.dead
                            || player.disconnected
                            || player.downed
                        ) { return; }

                        const teleEntrance = player.tfBuildings.get(TFBuildingType.TeleEntrance);

                        const target = player;
                        if (teleEntrance !== undefined) {
                            teleEntrance._doTeleportTimeout = undefined;
                            if (teleEntrance.specificData.teleportTarget?.[0] === target) {
                                teleEntrance.specificData.teleportTarget = undefined;
                            }
                        }

                        target.teleportTo(Vec.clone(teleExit.position));
                        target.rotation = teleExit.rotation;
                        target.layer = teleExit.layer;
                        target.tfIsBeingTeleported = false;
                        target.forceRotation = true;

                        // telefragging
                        for (const player of this.game.grid.intersectsHitbox(target.hitbox, target.layer)) {
                            // ignore this object if
                            if (
                                !player.isPlayer                              // it's not a player
                                || player.dead                                // they're dead
                                || areFriendlyPlayers(player, target)         // they're friendly
                                || !player.hitbox.collidesWith(target.hitbox) // the hitboxes aren't intersecting
                            ) continue;

                            // telefrag
                            player.health = 0;
                            player.piercingDamage({
                                amount: Infinity,
                                source: DamageSources.TFTelefrag,
                                tfTelefragger: target
                            });
                        }

                        this.game.grid.updateObject(target);
                    }, TFConstants.eurekaEffectTeleportAnimTime);
                    break;
                }
            }
        });

        this.on("inv_item_stop_use", item => {
            if (!item.isGun) return;

            if (item.definition.idString === wranglerId) {
                item.owner.tfBuildings.get(TFBuildingType.Sentry)?.stopWranglerAttacking();
                updateSentryAmmoCount(item.owner);
            }
        });

        this.on("inv_item_stop_use_alt", item => {
            if (!item.isGun) return;

            if (item.definition.idString === wranglerId) {
                item.owner.tfBuildings.get(TFBuildingType.Sentry)?.stopWranglerAttackingAlt();
                updateSentryAmmoCount(item.owner);
            }
        });

        // keep track of players whose wrangler reloads we need to stop
        const wranglerReloads = new Set<Player>();
        this.on("player_start_attacking", player => {
            if (
                player.activeItemDefinition.idString !== wranglerId
                || (player.activeItem as GunItem).ammo > 0
            ) return;

            // hack to make the Wrangler not fail its preflight ammo check
            (player.activeItem as GunItem).ammo = 1;
            wranglerReloads.add(player);
        });

        // the wrangler, when used with 0 ammo, will schedule a reload (as all guns do), but
        // we don't want this; keep a map of those wranglers, and manually cancel their reloads
        this.on("player_update", player => {
            if (!wranglerReloads.delete(player)) return;

            const action = player.getAction();
            if (
                action instanceof ReloadAction
                && action.item.definition.idString === wranglerId
            ) {
                action.cancel();
            }

            for (const item of player.inventory.weapons) {
                if (
                    item === undefined
                    || !item.isGun
                    || item.definition.idString !== wranglerId
                    // @ts-expect-error funny
                    || item._reloadTimeout === undefined
                ) continue;

                // @ts-expect-error funny
                item._reloadTimeout?.kill();
                // @ts-expect-error funny
                item._reloadTimeout = undefined;
            }
        });

        this.on("player_input", ({ player, packet: { actions } }) => {
            if (!wranglerMap.has(player)) wranglerMap.set(player, false);
            const hadWrangler = wranglerMap.get(player) ?? false;

            const isWrangler = player.activeItemDefinition.idString === wranglerId;
            wranglerMap.set(player, isWrangler);

            if (!isWrangler) {
                player.inventory.items.setItem(specialAmmoId, Infinity);
                player.dirty.items ||= hadWrangler !== isWrangler;
            }

            if (
                isFrontierJustice(player.activeItemDefinition.idString)
                && player.tfRevengeCrits > 0
            ) {
                player.statusFx.addItem(StatusFXIds.TFRevengeCrits);
            } else {
                player.statusFx.removeItem(StatusFXIds.TFRevengeCrits);
            }

            const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
            if (hadWrangler === isWrangler || sentry === undefined) return;

            if (isWrangler) {
                clearTimeout(wranglerTimeouts.get(player));
                updateSentryAmmoCount(player);
                wranglerTimeouts.delete(player);
                wranglerTimeouts.set(
                    player,
                    setTimeout(() => {
                        sentry.startWrangle();
                    }, wranglerSwitchDelay)
                );
            } else {
                clearTimeout(wranglerTimeouts.get(player));
                wranglerTimeouts.delete(player);
                if (sentry.constructing) {
                    sentry.wrangleAfterConstruction(false);
                } else if (sentry.activeWranglerShield) {
                    sentry.stopWranglerAttacking();
                    sentry.stopWranglerAttackingAlt();
                    sentry.endWrangle();
                }
            }
        });

        this.on("player_disconnect", player => {
            wranglerMap.delete(player);
            gunslingerStrikeMap.delete(player);
            axtinguisherStrikeMap.delete(player);
            rescueRangerMFDMap.delete(player);
            pomsonFireTimeouts.delete(player);
            clearTimeout(wranglerTimeouts.get(player));
            wranglerTimeouts.delete(player);
        });

        this.on("player_did_die", ({ player, params }) => {
            // for wrangled sentry kills, find the kill packet and change the weapon to the wrangler
            const toModify: Mutable<KillData> | undefined = player.game.packets.find(
                p => p.type === PacketType.Kill
                    && p.victimId === player.id
                    && (
                        (p.damageSource === DamageSources.TFBuilding && p.weaponUsed?.idString === TFBuildingType.Sentry)
                        || (p.damageSource === DamageSources.Explosion && p.weaponUsed?.idString === tfSentryRockets.onHitExplosion)
                    )
                    && (
                        (
                            player.killedBy ?? player
                            // suicide (aka killedBy === undefined)? check our sentry
                            // normal kill? check the killer's sentry
                        ).tfBuildings.get(TFBuildingType.Sentry)?.activeWranglerShield
                    )
            ) as KillData | undefined;

            if (toModify !== undefined) {
                toModify.damageSource = DamageSources.Gun;
                toModify.tfBuildingLevel = undefined;
                toModify.weaponUsed = Guns.fromString(wranglerId);
            }

            gunslingerStrikeMap.delete(player);
            axtinguisherStrikeMap.delete(player);
            rescueRangerMFDMap.delete(player);
            clearPomsonTimeouts(player);

            if (wranglerMap.get(player) === true) {
                wranglerMap.delete(player);
                clearTimeout(wranglerTimeouts.get(player));
                wranglerTimeouts.delete(player);
                const sentry = player.tfBuildings.get(TFBuildingType.Sentry);

                if (sentry !== undefined) {
                    sentry?.stopWranglerAttacking();
                    sentry?.stopWranglerAttackingAlt();
                    sentry?.endWrangle();
                }
            }

            const { source, weaponUsed } = params;

            if (source instanceof TFBuilding) {
                ++source.kills;
            } else if (weaponUsed !== undefined) {
                if (weaponUsed instanceof TFBuilding) {
                    ++weaponUsed.kills;
                } else if (
                    weaponUsed.definition.defType === DefinitionType.Explosion
                    && (weaponUsed as Explosion).source.isTFBuilding
                ) {
                    ++((weaponUsed as Explosion).source as TFBuilding).kills;
                }
            }

            if (
                weaponUsed?.definition.idString === axtinguisherId
                && typeof source !== "number"
                && source?.isPlayer
            ) {
                const entry = axtinguisherStrikeMap.get(source);

                if (entry !== undefined && entry[0] === this.game.now && entry[1] === player.id) {
                    source.statusFx.addItem(StatusFXIds.TFSpeedBoost);
                    source.dirty.statusFx = true;
                    source.tfSpeedBoostExpiration = this.game.now + 3e3;
                    axtinguisherStrikeMap.delete(source);
                }
            }
        });

        const takeMetal = (target: Player, amount: number): void => {
            target.tfMetal -= Math.ceil(amount);
        };

        const healWithMetal = (
            target: TFBuilding,
            healer: Player,
            spent: number,
            hpMetalRatio: number
        ): void => {
            takeMetal(healer, spent);

            const regenerated = spent * hpMetalRatio;

            target.health = Numeric.min(
                target.health + regenerated,
                (
                    target.upgrading && target.redeployData !== undefined
                        ? target.redeployData?.health
                        : undefined
                ) ?? target.levelData.maxHealth
            );

            target.setPartialDirty();
        };

        this.on("tf_building_will_damage", ({ tfBuilding, params }, ev) => {
            const { source, weaponUsed } = params;

            if (
                source === undefined
                || typeof source === "number"
            ) return;

            const ownersFriendly = "tfTeam" in source
                && areFriendlyPlayers(
                    source.isTFBuilding
                        ? source.owner
                        : source,
                    tfBuilding.owner
                );
            if (ownersFriendly) {
                ev.cancel();
            }

            const srcIsWrench = weaponUsed?.definition !== undefined
                && "tfIsWrench" in weaponUsed.definition
                && weaponUsed.definition.tfIsWrench;

            if (source.isPlayer && ownersFriendly && tfBuilding.constructing && srcIsWrench) {
                let timeouts = buildingBoostTimeouts.get(tfBuilding);

                if (timeouts === undefined) {
                    timeouts = new Map();
                    buildingBoostTimeouts.set(tfBuilding, timeouts);
                }

                clearTimeout(timeouts.get(source));
                timeouts.set(
                    source,
                    setTimeout(
                        () => { timeouts.delete(source); tfBuilding.constructionBoosts.delete(source.id); },
                        weaponUsed.definition.cooldown * 2
                    )
                );

                switch (weaponUsed.definition.idString) {
                    case jagId: {
                        tfBuilding.constructionBoosts.set(source.id, TFConstants.jagConstructionBoost);
                        break;
                    }
                    case eurekaEffectId: {
                        tfBuilding.constructionBoosts.set(source.id, TFConstants.eurekaEffectConstructionBoost);
                        break;
                    }
                    default: {
                        tfBuilding.constructionBoosts.set(source.id, TFConstants.wrenchConstructionBoost);
                        break;
                    }
                }
            }

            if (
                source.isPlayer
                && (
                    weaponUsed?.definition.idString === cowManglerChargeShot.idString
                    || weaponUsed?.definition.idString === cowManglerChargeId
                )
                && !areFriendlyPlayers(source, tfBuilding.owner)
            ) {
                tfBuilding.disable(4e3);
                return;
            }

            const redeploying = tfBuilding.upgrading && tfBuilding.redeployData !== undefined;
            if (
                !source.isPlayer
                || !ownersFriendly
                || (weaponUsed?.definition.idString !== rescueRangerId && !srcIsWrench)
                || source.tfMetal <= 0
                || tfBuilding.constructing
            ) {
                return;
            }
            ev.cancel();

            const healCurrentTarget = healWithMetal.bind(undefined, tfBuilding);
            const takeFromOwner = takeMetal.bind(undefined, source);

            /**
             * Precondition: `isTeleporter && (tfBuilding as Teleporter).specificData.other !== undefined`
             */
            const healTeleporterPair = (
                hpMetalRatio: number,
                budget: number
            ): boolean => {
                let cost = 0;
                let continueSpending = true;

                const assignCost = (target: number): void => {
                    cost = target;

                    if (source.tfMetal <= cost) {
                        cost = source.tfMetal;
                        continueSpending = false;
                    }
                };

                // teleporter pair: check the total deficit between the one
                // we're hitting and its partner, prioritize the current tele

                // we just checked it lol
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                const other = (tfBuilding as Teleporter).specificData.other!;
                const deficitOther = other.levelData.maxHealth - other.health;

                const maxMetal = budget;
                if (deficit > 0) {
                    // current tele first
                    assignCost(
                        Numeric.min(
                            maxMetal,
                            deficit / hpMetalRatio
                        )
                    );

                    healCurrentTarget(source, cost, hpMetalRatio);
                    budget -= cost;
                }

                if (continueSpending && budget > 0 && deficitOther > 0) {
                    // if we have metal left over, do the other tele
                    assignCost(
                        Numeric.min(
                            maxMetal,
                            deficitOther / hpMetalRatio
                        )
                    );

                    healWithMetal(other, source, cost, hpMetalRatio);
                }

                return continueSpending;
            };

            const deficit = (
                (
                    redeploying
                        ? tfBuilding.redeployData?.health
                        : undefined
                ) ?? tfBuilding.levelData.maxHealth
            ) - tfBuilding.health;

            const isSentryGun = tfBuilding.tag === TFBuildingType.Sentry;
            const isTeleporter = tfBuilding.tag === TFBuildingType.TeleEntrance
                || tfBuilding.tag === TFBuildingType.TeleExit;
            const efficiency = isSentryGun && (tfBuilding as TFBuildingForType<TFBuildingType.Sentry>).activeWranglerShield
                ? TFSentryConstants.wranglerDamageMod
                : 1;

            type Teleporter = TFBuildingForType<TFBuildingType.TeleEntrance | TFBuildingType.TeleExit>;

            if (srcIsWrench) {
                /*
                    Metal priority rules:
                    1. Health
                    2. Upgrade progress
                    3. Sentry gun ammo
                        a. Bullets
                        b. Rockets

                    Each function has an "effect -> metal" ratio. For example, healing
                    has a 3:1 ratio, meaning 3 health is restored for every unit of metal spent

                    1. 3 hp/metal
                    2. 1 progress/metal
                    3. Sentry gun ammo
                        a. 1 bullet/metal
                        b. 1 rocket salvo / 2 metal

                    Each function also has an upper limit on how much metal can be spent on it
                    in a single swing, termed "max metal per swing", or mmps. For example,
                    healing has an mmps of 34, meaning that a single swing of the wrench
                    can only spend up to 34 metal on healing.

                    1. 34
                    2. 25 (50 during setup time)
                    3. 56 total
                        a. 40
                        b. 16

                    The grand total MMPS is 90 for Level 3 Sentry Guns, 74 for other
                    Sentry Guns, and 34 for other buildings

                    When hitting a building, we go through the list of functions, taking & applying metal
                    as appropriate and as possible

                    source: Uncle Dane, "Engineer Rules"
                    https://www.youtube.com/watch?v=_Y5ywUe8678
                */
                let cost = 0;
                let continueSpending = true;

                const assignCost = (target: number): void => {
                    cost = target;

                    if (source.tfMetal <= cost) {
                        cost = source.tfMetal;
                        continueSpending = false;
                    }
                };

                const wrenchHealingRatio = (weaponUsed.definition.idString === jagId ? TFConstants.jagRepairModifier : 1) * TFConstants.hpMetalRatio;

                // start with health
                if (isTeleporter && (tfBuilding as Teleporter).specificData.other !== undefined) {
                    continueSpending = healTeleporterPair(TFConstants.mmpsHp, wrenchHealingRatio);
                } else if (deficit > 0) {
                    // other buildings: heal only if damage has been dealt
                    assignCost(
                        Math.ceil(
                            Numeric.min(
                                efficiency * TFConstants.mmpsHp,
                                deficit / wrenchHealingRatio
                            )
                        )
                    );
                    healCurrentTarget(source, cost, wrenchHealingRatio);
                }

                // now upgrading
                if (continueSpending && !(tfBuilding.upgrading || tfBuilding.constructing)) {
                    if (
                        !tfBuilding.isMini // can't upgrade mini buildings
                        && tfBuilding.level < tfBuilding.maxLevel // or already max level
                    ) {
                        const remaining = tfBuilding.upgradeTarget - tfBuilding.upgradeProgress;
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsUpgrade,
                                remaining / TFConstants.upgradeMetalRatio
                            )
                        );

                        takeFromOwner(cost);
                        tfBuilding.upgradeProgress = Math.ceil(tfBuilding.upgradeProgress + cost * TFConstants.upgradeMetalRatio);
                        tfBuilding.setPartialDirty();

                        if (isTeleporter) {
                            const other = (tfBuilding as Teleporter).specificData.other;

                            if (other !== undefined) {
                                other.upgradeProgress = tfBuilding.upgradeProgress;
                                other.setPartialDirty();
                            }
                        }

                        if (tfBuilding.upgradeProgress >= tfBuilding.upgradeTarget) {
                            tfBuilding.doUpgrade();
                            if (isSentryGun) updateSentryAmmoCount(tfBuilding.owner);
                            continueSpending = false;
                        }
                        tfBuilding.owner.dirty.tfHudDirty = true;
                    }
                }

                // now Sentry Gun ammo
                if (isSentryGun && continueSpending) {
                    const sentry = tfBuilding as TFBuildingForType<TFBuildingType.Sentry>;

                    const bulletsMissing = sentry.levelData.capacity - sentry.ammo;
                    const rocketsMissing = sentry.levelData.rockets === undefined
                        ? 0
                        : (sentry.levelData.rockets.capacity - sentry.rockets);

                    // bullets first
                    if (bulletsMissing > 0) {
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsBullets * efficiency,
                                bulletsMissing / TFConstants.bulletMetalRatio
                            )
                        );
                        sentry.ammo = Math.ceil(sentry.ammo + cost * TFConstants.bulletMetalRatio);
                        sentry.setPartialDirty();
                        takeFromOwner(cost);
                        updateSentryAmmoCount(sentry.owner);
                    }

                    if (rocketsMissing > 0 && continueSpending) {
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsRockets * efficiency,
                                rocketsMissing / TFConstants.rocketMetalRatio
                            )
                        );

                        sentry.rockets = Math.ceil(sentry.rockets + cost * TFConstants.rocketMetalRatio);
                        sentry.setPartialDirty();
                        takeFromOwner(cost);
                        updateSentryAmmoCount(sentry.owner);
                    }
                    tfBuilding.owner.dirty.tfHudDirty = true;
                }
            } else if (!tfBuilding.disabled) { // rescue ranger; only allow healing if not disabled
                if (isTeleporter && (tfBuilding as Teleporter).specificData.other !== undefined) {
                    healTeleporterPair(
                        TFConstants.rescueRangerHpMetalRatio,
                        TFConstants.rescueRangerMaxHpPerBolt / TFConstants.rescueRangerHpMetalRatio
                    );
                } else if (deficit > 0) {
                    healCurrentTarget(
                        source,
                        Numeric.min(
                            source.tfMetal,
                            Math.ceil(
                                Numeric.min(
                                    deficit,
                                    efficiency * TFConstants.rescueRangerMaxHpPerBolt
                                ) / TFConstants.rescueRangerHpMetalRatio
                            )
                        ),
                        TFConstants.rescueRangerHpMetalRatio
                    );
                }
            }
        });

        this.on("tf_sentry_did_bullet_fire", tfb => updateSentryAmmoCount(tfb.owner));
        this.on("tf_sentry_did_rocket_fire", tfb => updateSentryAmmoCount(tfb.owner));

        this.on("tf_building_will_construct", params => {
            const { definition, owner } = params;

            if (
                (
                    definition.idString !== TFBuildingType.TeleEntrance
                    && definition.idString !== TFBuildingType.TeleExit
                )
                || !owner.inventory.checkIfWeaponExists(eurekaEffectId)
            ) return;

            (params as Mutable<typeof params>).projectedCost *= TFConstants.eurekaEffectTeleporterCostMult;
        });

        this.on("tf_building_did_create", tfb => {
            if (
                (
                    tfb.tag !== TFBuildingType.TeleEntrance
                    && tfb.tag !== TFBuildingType.TeleExit
                )
                || !tfb.owner.inventory.checkIfWeaponExists(eurekaEffectId)
            ) return;

            (tfb as TFBuildingForType<TFBuildingType.TeleEntrance | TFBuildingType.TeleExit>).reducedCost = true;
        });

        this.on("tf_building_did_start_hauling", ({ owner }) => {
            if (owner.inventory.weapons.some(w => w?.definition.idString === rescueRangerId)) {
                rescueRangerMFDMap.get(owner)?.kill();
                rescueRangerMFDMap.delete(owner);

                owner.statusFx.addItem(StatusFXIds.TFMarkedForDeath);
                owner.dirty.statusFx = true;
                owner.setPartialDirty();
            }
        });

        this.on("tf_building_did_start_redeploy", ({ building: { owner } }) => {
            rescueRangerMFDMap.set(
                owner,
                this.game.addTimeout(() => { owner.statusFx.removeItem(StatusFXIds.TFMarkedForDeath); }, 500)
            );
        });

        this.on("explosion_did_occur", explosion => {
            if (
                explosion.weapon?.definition.idString === ullapoolCaberId
                && explosion.source.isPlayer
            ) {
                explosion.source.inventory.replaceWeapon(explosion.source.activeItemIndex, ullapoolCaberUsedId, true);
            }
        });

        this.on("tf_building_did_finish_construction", tfBuilding => {
            buildingBoostTimeouts.get(tfBuilding)?.clear();
            buildingBoostTimeouts.delete(tfBuilding);

            if (tfBuilding.tag === TFBuildingType.Sentry) {
                updateSentryAmmoCount(tfBuilding.owner);
            }
        });

        this.on("tf_building_will_destroy", ({ tfBuilding }) => {
            buildingBoostTimeouts.get(tfBuilding)?.clear();
            buildingBoostTimeouts.delete(tfBuilding);

            const { definition, kills, owner } = tfBuilding;

            if (tfBuilding.owner.tfHaulingBuilding === tfBuilding) {
                rescueRangerMFDMap.set(
                    owner,
                    this.game.addTimeout(() => { owner.statusFx.removeItem(StatusFXIds.TFMarkedForDeath); }, 500)
                );
            }

            if (
                definition.idString !== TFBuildingType.Sentry
                || !owner.inventory.weapons.some(item => isFrontierJustice(item?.definition.idString))
            ) return;

            owner.tfRevengeCrits += Math.floor(kills * TFSentryConstants.frontierJusticeCritsPerKill);
            owner.dirty.statusFx = true;
            owner.setPartialDirty();
        });

        this.on("tf_building_did_destroy", ({ tfBuilding }) => {
            const { definition, owner } = tfBuilding;
            if (definition.idString !== TFBuildingType.Sentry) return;
            updateSentryAmmoCount(owner);
            clearPomsonTimeouts(tfBuilding);
        });

        this.on("tf_building_will_start_hauling", (tfb, ev) => {
            if (tfb.owner.activeItemDefinition.idString === shortCircuitId) ev.cancel();
        });

        this.on("player_damage", ({ player, params }) => {
            const { source, weaponUsed } = params;

            if (
                source === undefined
                || typeof source === "number"
                || !source.isPlayer
            ) return;

            const selfDamage = source === player;

            const markAsMiniCrit = (): void => {
                (
                    (
                        (params as Mutable<DamageParams>).tfAttributes ??= { tfCrit: false, tfMiniCrit: false }
                    ) as Mutable<TFDamageConds>
                ).tfMiniCrit = true;
                player.forcedHitEffect = 1;
                player.setPartialDirty();
            };

            const markAsCrit = (): void => {
                (
                    (
                        (params as Mutable<DamageParams>).tfAttributes ??= { tfCrit: false, tfMiniCrit: false }
                    ) as Mutable<TFDamageConds>
                ).tfCrit = true;
                player.forcedHitEffect = 2;
                player.setPartialDirty();
            };

            const now = this.game.now;

            const idString = weaponUsed?.definition.idString;
            switch (idString) {
                case widowmakerId: {
                    if (
                        !selfDamage
                        && source.tfBuildings
                            .get(TFBuildingType.Sentry)
                            // @ts-expect-error nyaboom
                            ?._target
                            ?.[0] === player
                    ) {
                        (params as Mutable<DamageParams>).amount *= TFSentryConstants.widowmakerDamageBonus;
                    }
                    break;
                }
                case flareGunId: {
                    if (!selfDamage && player.statusFx.hasItem(StatusFXIds.TFOnFire)) {
                        markAsCrit();
                    }
                    break;
                }
                case gunslingerId: {
                    if (selfDamage) break;

                    let entry = gunslingerStrikeMap.get(player);
                    if (entry === undefined) {
                        gunslingerStrikeMap.set(player, entry = [0, now]);
                    } else if (now - entry[1] > TFConstants.gunslingerComboCooldown) {
                        gunslingerStrikeMap.delete(player);
                        break;
                    }

                    ++entry[0];
                    entry[1] = now;

                    if (entry[0] >= TFConstants.gunslingerComboCount) {
                        gunslingerStrikeMap.delete(player);
                        markAsCrit();
                        (params as Mutable<DamageParams>).useAltFrame = true;
                    }
                    break;
                }
                case neonAnnihilatorId: {
                    if (
                        !selfDamage
                        && (
                            player.floor === FloorNames.Water
                            || (player.oldFloor === FloorNames.Water && now - player.floorTransitionTime < 5e3)
                        )
                    ) {
                        markAsCrit();
                    }
                    break;
                }
                case axtinguisherId: {
                    const tfAfterburn = player.tfAfterburn;
                    if (!selfDamage && player.statusFx.hasItem(StatusFXIds.TFOnFire) && tfAfterburn !== undefined) {
                        const { start, duration } = tfAfterburn;
                        const remaining = (now - start - duration) / 1e3;

                        (params as Mutable<DamageParams>).amount = 6 * Numeric.max(0, remaining) + 64;

                        player.removeAfterburn();
                        player.dirty.statusFx = true;
                        markAsMiniCrit();
                        axtinguisherStrikeMap.set(source, [now, player.id]);

                        this.game.addTimeout(() => {
                            axtinguisherStrikeMap.delete(source);
                        });
                    }
                    break;
                }
                case scExplosionId:
                case shortCircuitId: {
                    if (params.tfAttributes?.tfCrit) {
                        (params as Mutable<DamageParams>).tfAttributes = { tfMiniCrit: true, tfCrit: false };
                    }
                    break;
                }
                case directPillExplosionId:
                case rollerPillExplosionId:
                case cowManglerExplosionId:
                case cowManglerChargeId:
                case cowManglerId:
                case grenadeLauncherId: {
                    if (selfDamage) {
                        (params as Mutable<DamageParams>).amount *= TFConstants.explosiveSelfDamage;
                    }

                    if (idString === cowManglerChargeId || idString === cowManglerId || idString === cowManglerExplosionId) {
                        (params as Mutable<DamageParams>).tfAttributes = {
                            tfMiniCrit: (params.tfAttributes?.tfMiniCrit || params.tfAttributes?.tfCrit) ?? false, tfCrit: false
                        };
                    }
                    break;
                }
            }
        });

        this.on("player_will_piercing_damaged", ({ player, params, friendlyFire }, ev) => {
            const { source, weaponUsed } = params;

            if (
                typeof source !== "number"
                && source?.isPlayer
            ) {
                switch (weaponUsed?.definition.idString) {
                    case disciplinaryActionId: {
                        if (!friendlyFire) break;

                        (params as Mutable<DamageParams>).amount = 0;
                        ev.cancel();

                        const now = player.game.now;

                        player.tfSpeedBoostExpiration = Numeric.max(player.tfSpeedBoostExpiration ?? -Infinity, now + 2e3);
                        source.tfSpeedBoostExpiration = Numeric.max(source.tfSpeedBoostExpiration ?? -Infinity, now + 3e3);

                        if (player.statusFx.addItem(StatusFXIds.TFSpeedBoost)) {
                            player.setPartialDirty();
                        }

                        if (source.statusFx.addItem(StatusFXIds.TFSpeedBoost)) {
                            source.setPartialDirty();
                        }
                        break;
                    }
                }
            }

            if (
                player.inventory.checkIfWeaponExists(southernHospitalityId)
                && source === DamageSources.TFAfterburn
                && !friendlyFire
            ) {
                (params as Mutable<DamageParams>).amount *= TFConstants.southernHospitalityFireDmgMult;
            }
        });

        this.on("player_did_piercing_damaged", ({ player, params }) => {
            const { amount, source, weaponUsed } = params;

            if (
                source === undefined
                || typeof source === "number"
                || !source.isPlayer
                || source === player
            ) return;

            const idString = weaponUsed?.definition.idString;

            if (idString === widowmakerId) {
                source.tfMetal = Numeric.clamp(Math.ceil(source.tfMetal + amount), 0, TFConstants.maxMetal);
                return;
            }
        });
    }
}
