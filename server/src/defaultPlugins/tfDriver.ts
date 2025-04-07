import { AnimationType } from "@common/constants";
import { Guns } from "@common/definitions/items/guns";
import { StatusFXIds, type TFDamageConds } from "@common/definitions/statusFX";
import { tfSentryRocket } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFSentryConstants } from "@common/definitions/tf/tfConstants";
import { DamageSources, type KillData } from "@common/packets/killPacket";
import { PacketType } from "@common/packets/packet";
import { Numeric } from "@common/utils/math";
import type { Mutable } from "@common/utils/misc";
import { ItemType } from "@common/utils/objectDefinitions";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { Vec } from "@common/utils/vector";
import { ReloadAction } from "../inventory/action";
import type { GunItem } from "../inventory/gunItem";
import type { Explosion } from "../objects/explosion";
import type { DamageParams } from "../objects/gameObject";
import { type Player } from "../objects/player";
import { TFBuilding, type TFBuildingForType } from "../objects/tfBuilding";
import { GamePlugin } from "../pluginManager";
import { TFCrossbowSyringe } from "./tf/crossbowSyringe";
import { TFScNrgBall } from "./tf/scNrgBall";
import { disciplinaryActionId, eurekaEffectId, flareGunId, gunslingerId, isFrontierJustice, jagId, rescueRangerId, scExplosionId, shortCircuitId, southernHospitalityId, specialAmmoId, ullapoolCaberId, ullapoolCaberUsedId, widowmakerId, wranglerId } from "./tf/tfUtils";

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

        this.on("loot_will_generate", ({ definition }, ev) => {
            if (definition.idString === specialAmmoId) ev.cancel();
        });

        this.on("loot_did_interact", ({ loot, player }) => {
            switch (loot.definition.idString) {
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
                    break;
                }
                default: {
                    // when picking up a wrench, detonate any mini Sentry
                    if (loot.definition.itemType !== ItemType.Melee || !loot.definition.tfIsWrench) {
                        return;
                    }
                }
                // yes, this *does* mean that if you drop a wrench/gunslinger, your sentry will not be destroyed
                // sentry destruction only happens when picking up an incompatible item, it doesn't happen
                // when dropping a compatible one
            }
        });

        this.on("bullet_did_spawn", bullet => {
            Object.setPrototypeOf(bullet, TFCrossbowSyringe.prototype);
        });

        this.on("inv_item_use", (item, ev) => {
            const player = item.owner;

            if (!item.isGun) return;

            if (item.definition.idString === widowmakerId) {
                if (player.tfMetal < TFConstants.widowmakerShotCost) {
                    ev.cancel();
                    player.startedAttacking = false;
                    player.disableInvulnerability();
                    player.animation = AnimationType.GunClick;
                    player.setPartialDirty();
                    // @ts-expect-error silli
                    item._consecutiveShots = 0;
                    return;
                }

                player.tfMetal -= TFConstants.widowmakerShotCost;

                item.ammo = player.tfMetal + 1; // off-by-one error
                return;
            }

            if (item.definition.idString === shortCircuitId) {
                if (player.tfMetal < TFConstants.shortCircuitTaserCost) {
                    ev.cancel();
                    player.startedAttacking = false;
                    player.disableInvulnerability();
                    player.animation = AnimationType.GunClick;
                    player.setPartialDirty();
                    // @ts-expect-error silli
                    item._consecutiveShots = 0;
                    return;
                }

                player.tfMetal -= TFConstants.shortCircuitTaserCost;

                item.ammo = player.tfMetal + 1; // off-by-one error
                return;
            }

            if (item.definition.idString === wranglerId) {
                const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
                if (sentry !== undefined) {
                    sentry.startWranglerAttacking();
                    updateSentryAmmoCount(player);
                    item.ammo++; // off-by-one error
                }
                return;
            }

            if (isFrontierJustice(item.definition.idString)) {
                if (player.tfRevengeCrits > 0) {
                    if (player.tfRevengeCrits === 1) {
                        this.game.addTimeout(() => player.statusFx.removeItem(StatusFXIds.TFCritBoosted), 0);
                    }

                    --player.tfRevengeCrits;
                }
            }
        });

        this.on("inv_item_use_alt", (item, ev) => {
            const player = item.owner;

            if (!item.isGun || item.owner.tfIsHauling) return;

            if (item.definition.idString === wranglerId) {
                const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
                if (sentry !== undefined) {
                    sentry.startWranglerAttackingAlt();
                    updateSentryAmmoCount(player);
                }
                return;
            }

            if (item.definition.idString === shortCircuitId) {
                if (player.tfMetal < TFConstants.shortCircuitNrgBallCost) {
                    ev.cancel();
                    player.startedAttackingAlt = false;
                    player.disableInvulnerability();
                    player.animation = AnimationType.GunClick;
                    player.setPartialDirty();
                    // @ts-expect-error silli
                    item._consecutiveShots = 0;
                    return;
                }

                player.tfMetal -= TFConstants.shortCircuitNrgBallCost;
                const definition = item.definition;

                const position = Vec.add(
                    player.position,
                    Vec.scale(
                        Vec.rotate(
                            Vec.create(
                                definition.length,
                                definition.bulletOffset ?? 0
                            ), player.rotation
                        ),
                        player.sizeMod
                    )
                );

                const proj = new TFScNrgBall(player.game, position, player.layer, item, player);
                player.game.grid.addObject(proj);

                return;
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

            if (
                player.action instanceof ReloadAction
                && player.action.item.definition.idString === wranglerId
            ) {
                player.action.cancel();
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

        const wranglerMap = new Map<Player, boolean>();
        const wranglerTimeouts = new Map<Player, NodeJS.Timeout>();
        const wranglerSwitchDelay = Guns.fromStringSafe(wranglerId)?.switchDelay ?? 250;

        const gunslingerStrikeMap = new Map<Player, [number, number]>();
        //                                           ^^^^^^  ^^^^^^
        //                                           count   timestamp

        this.on("player_input", ({ player }) => {
            if (!wranglerMap.has(player)) wranglerMap.set(player, false);
            const oldVal = wranglerMap.get(player) ?? false;

            const isWrangler = player.activeItemDefinition.idString === wranglerId;
            wranglerMap.set(player, isWrangler);

            if (!isWrangler) {
                player.inventory.items.setItem(specialAmmoId, Infinity);
                player.dirty.items ||= oldVal !== isWrangler;
            }

            if (
                isFrontierJustice(player.activeItemDefinition.idString)
                && player.tfRevengeCrits > 0
            ) {
                player.statusFx.addItem(StatusFXIds.TFCritBoosted);
            } else {
                player.statusFx.removeItem(StatusFXIds.TFCritBoosted);
            }

            const sentry = player.tfBuildings.get(TFBuildingType.Sentry);
            if (oldVal === isWrangler || sentry === undefined) return;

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
                        || (p.damageSource === DamageSources.Explosion && p.weaponUsed?.idString === tfSentryRocket.onHitExplosion)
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
                } else if (!("itemType" in weaponUsed.definition) && (weaponUsed as Explosion).source.isTFBuilding) {
                    ++((weaponUsed as Explosion).source as TFBuilding).kills;
                }
            }
        });

        const takeMetal = (target: Player, amount: number): void => {
            target.tfMetal -= Math.ceil(amount);
        };

        const healWithMetal = (
            target: TFBuilding,
            spent: number,
            hpMetalRatio: number
        ): void => {
            takeMetal(target.owner, Math.ceil(spent));

            let regenerated = spent * hpMetalRatio;

            if (
                target.tag === TFBuildingType.Sentry
                && (target as TFBuildingForType<TFBuildingType.Sentry>).activeWranglerShield
            ) {
                regenerated *= TFSentryConstants.wranglerDamageMod;
            }

            target.health = Numeric.min(
                target.health + regenerated,
                target.levelData.maxHealth
            );

            target.setPartialDirty();
        };

        const buildingBoostTimeouts = new Map<TFBuilding, Map<Player, NodeJS.Timeout>>();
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
                !source.isPlayer
                || !ownersFriendly
                || (weaponUsed?.definition.idString !== rescueRangerId && !srcIsWrench)
                || source.tfMetal <= 0
                || tfBuilding.constructing
                || tfBuilding.upgrading
            ) {
                return;
            }
            ev.cancel();

            const healCurrentTarget = healWithMetal.bind(undefined, tfBuilding);
            const takeFromOwner = takeMetal.bind(undefined, source);

            const deficit = tfBuilding.levelData.maxHealth - tfBuilding.health;
            const isSentryGun = tfBuilding.tag === TFBuildingType.Sentry;
            const isTeleporter = tfBuilding.tag === TFBuildingType.TeleEntrance
                || tfBuilding.tag === TFBuildingType.TeleExit;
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
                    // teleporter pair: check the total deficit between the one
                    // we're hitting and its partner, prioritize the current tele

                    // we just checked it lol
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    const other = (tfBuilding as Teleporter).specificData.other!;
                    const deficitOther = other.levelData.maxHealth - other.health;

                    let budget = TFConstants.mmpsHp - cost;
                    if (deficit > 0) {
                        // current tele first
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsHp,
                                deficit / wrenchHealingRatio
                            )
                        );

                        healCurrentTarget(cost, wrenchHealingRatio);
                        budget -= cost;
                    }

                    if (continueSpending && budget > 0 && deficitOther > 0) {
                        // if we have metal left over, do the other tele
                        assignCost(
                            Numeric.min(
                                budget,
                                deficitOther / wrenchHealingRatio
                            )
                        );

                        healWithMetal(other, cost, wrenchHealingRatio);
                    }
                } else if (deficit > 0) {
                    // other buildings: heal only if damage has been dealt
                    assignCost(
                        Numeric.min(
                            TFConstants.mmpsHp,
                            deficit / wrenchHealingRatio
                        )
                    );
                    healCurrentTarget(cost, wrenchHealingRatio);
                }

                // now upgrading
                if (continueSpending && !tfBuilding.upgrading) {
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

                        if (isTeleporter) {
                            const other = (tfBuilding as Teleporter).specificData.other;

                            if (other !== undefined) {
                                other.upgradeProgress = tfBuilding.upgradeProgress;
                            }
                        }

                        if (tfBuilding.upgradeProgress >= tfBuilding.upgradeTarget) {
                            tfBuilding.doUpgrade();
                            if (isSentryGun) updateSentryAmmoCount(tfBuilding.owner);
                            continueSpending = false;
                        }
                    }
                }

                // now Sentry Gun ammo
                if (isSentryGun && continueSpending) {
                    const sentry = tfBuilding as TFBuildingForType<TFBuildingType.Sentry>;

                    const bulletsMissing = sentry.levelData.capacity - sentry.ammo;
                    const rocketsMissing = sentry.levelData.rockets === undefined
                        ? 0
                        : (sentry.levelData.rockets.capacity - sentry.rockets);

                    const efficiency = sentry.activeWranglerShield ? TFSentryConstants.wranglerDamageMod : 1;

                    // bullets first
                    if (bulletsMissing > 0) {
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsBullets,
                                bulletsMissing / TFConstants.bulletMetalRatio
                            )
                        );
                        sentry.ammo = Math.ceil(sentry.ammo + cost * TFConstants.bulletMetalRatio * efficiency);
                        takeFromOwner(cost);
                        updateSentryAmmoCount(sentry.owner);
                    }

                    if (rocketsMissing > 0 && continueSpending) {
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsRockets,
                                rocketsMissing / TFConstants.rocketMetalRatio
                            )
                        );

                        sentry.rockets = Math.ceil(sentry.rockets + cost * TFConstants.rocketMetalRatio * efficiency);
                        takeFromOwner(cost);
                        updateSentryAmmoCount(sentry.owner);
                    }
                }
            } else {
                const canRegen = Numeric.min(
                    deficit,
                    TFConstants.rescueRangerMaxHpPerBolt
                );
                const spent = Numeric.min(
                    source.tfMetal,
                    canRegen / TFConstants.rescueRangerHpMetalRatio
                );

                healCurrentTarget(spent, TFConstants.rescueRangerHpMetalRatio);
            }
        });

        this.on("tf_sentry_did_fire", tfb => updateSentryAmmoCount(tfb.owner));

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

            if (
                definition.idString !== TFBuildingType.Sentry
                || !owner.inventory.weapons.some(item => isFrontierJustice(item?.definition.idString))
            ) return;

            owner.tfRevengeCrits += Math.floor(kills * TFSentryConstants.frontierJusticeCritsPerKill);
            owner.dirty.statusFx = true;
            owner.setPartialDirty();
        });

        this.on("player_damage", ({ player, params }) => {
            const { source, weaponUsed } = params;

            if (
                source === undefined
                || typeof source === "number"
                || !source.isPlayer
                || source === player
            ) return;

            const markAsCrit = (): void => {
                (
                    (
                        (params as Mutable<DamageParams>).tfAttributes ??= { tfCrit: false, tfMiniCrit: false }
                    ) as Mutable<TFDamageConds>
                ).tfCrit = true;
                player.forcedHitEffect = 2;
                player.setPartialDirty();
            };

            switch (weaponUsed?.definition.idString) {
                case widowmakerId: {
                    if (
                        source.tfBuildings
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
                    if (player.statusFx.hasItem(StatusFXIds.TFOnFire)) {
                        markAsCrit();
                    }
                    break;
                }
                case gunslingerId: {
                    let entry = gunslingerStrikeMap.get(player);
                    const now = player.game.now;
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
                case scExplosionId:
                case shortCircuitId: {
                    if (params.tfAttributes?.tfCrit) {
                        (params as Mutable<DamageParams>).tfAttributes = { tfMiniCrit: true, tfCrit: false };
                    }
                    break;
                }
            }
        });

        this.on("player_will_piercing_damaged", ({ player, params }, ev) => {
            const { source, weaponUsed } = params;

            if (
                typeof source !== "number"
                && source?.isPlayer
            ) {
                switch (weaponUsed?.definition.idString) {
                    case disciplinaryActionId: {
                        if (!areFriendlyPlayers(source, player)) {
                            break;
                        }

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
            ) {
                (params as Mutable<DamageParams>).amount *= TFConstants.southernHospitalityFireDmgMult;
            }

            if (params.amount < 0) {
                // base game makes it so that negative damage is ignored and doesn't heal
                // this is a patch for that
                // (to be clear though, disallowing negative damage is okay in the base game
                // since a lot of code doesn't make sense for negative values, regardless of
                // if you interpret negative damage as healing or not—for example, updating
                // damage taken, updating weapon stats, etc)

                player.health -= params.amount;

                // we'll skip out on emitting player_did_piercing_damaged because users of
                // that event would probably (reasonably) expect all values to be strictly positive

                player.updateAndApplyModifiers();

                ev.cancel();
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
