import { AnimationType } from "@common/constants";
import { Explosions } from "@common/definitions/explosions";
import { Ammos } from "@common/definitions/items/ammos";
import { Guns } from "@common/definitions/items/guns";
import { Melees } from "@common/definitions/items/melees";
import { StatusFXIds, type TFDamageConds } from "@common/definitions/statusFX";
import { tfSentryRocket } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFConstants, TFSentryConstants } from "@common/definitions/tf/tfConstants";
import { DamageSources, type KillData } from "@common/packets/killPacket";
import { PacketType } from "@common/packets/packet";
import { Logger } from "@common/utils/logging";
import { Numeric } from "@common/utils/math";
import type { Mutable } from "@common/utils/misc";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import { Vec } from "@common/utils/vector";
import { ReloadAction } from "../inventory/action";
import type { GunItem } from "../inventory/gunItem";
import type { DamageParams } from "../objects/gameObject";
import { type Player } from "../objects/player";
import { TFBuilding, type TFBuildingForType } from "../objects/tfBuilding";
import { GamePlugin } from "../pluginManager";
import { TFScNrgBall } from "./tf/scNrgBall";

/**
 * Plugin to drive lots of the internal game logic
 */
export class TFDriver extends GamePlugin {
    protected override initListeners(): void {
        const frontierJusticeId = "frontier_justice";
        const frontierJusticeAusId = "frontier_justice_aus";
        const widowmakerId = "widowmaker";
        const rescueRangerId = "rescue_ranger";
        const wranglerId = "wrangler";
        const shortCircuitId = "short_circuit";
        const flareGunId = "flare_gun";
        if (!Guns.hasString(frontierJusticeId)) { Logger.warn("Couldn't find Frontier Justice item"); }
        if (!Guns.hasString(frontierJusticeAusId)) { Logger.warn("Couldn't find Australium Frontier Justice item"); }
        if (!Guns.hasString(widowmakerId)) { Logger.warn("Couldn't find Widowmaker item"); }
        if (!Guns.hasString(rescueRangerId)) { Logger.warn("Couldn't find Rescue Ranger item"); }
        if (!Guns.hasString(wranglerId)) { Logger.warn("Couldn't find Wrangler item"); }
        if (!Guns.hasString(shortCircuitId)) { Logger.warn("Couldn't find Short Circuit item"); }
        if (!Guns.hasString(flareGunId)) { Logger.warn("Couldn't find Flare Gun item"); }

        const southernHospitalityId = "southern_hospitality";
        const ullapoolCaberId = "ullapool_caber";
        const ullapoolCaberUsedId = "ullapool_caber_used";
        const gunslingerId = "gunslinger";
        const disciplinaryActionId = "disciplinary_action";
        if (!Melees.hasString(southernHospitalityId)) { Logger.warn("Couldn't find Southern Hospitality item"); }
        if (!Melees.hasString(ullapoolCaberId)) { Logger.warn("Couldn't find Ullapool Caber item"); }
        if (!Melees.hasString(ullapoolCaberUsedId)) { Logger.warn("Couldn't find Used Ullapool Caber item"); }
        if (!Melees.hasString(gunslingerId)) { Logger.warn("Couldn't find Gunslinger item"); }
        if (!Melees.hasString(disciplinaryActionId)) { Logger.warn("Couldn't find Disciplinary Action item"); }

        const specialAmmoId = "__special__";
        if (!Ammos.hasString(specialAmmoId)) { Logger.warn("Couldn't find __special__ ammo"); }

        const scExplosionId = "tf_sc_nrg_ball_explosion";
        if (!Explosions.hasString(scExplosionId)) { Logger.warn("Couldn't find Short Circuit explosion entity"); }

        const isFrontierJustice = (str?: string): str is typeof frontierJusticeId | typeof frontierJusticeAusId => {
            return str === frontierJusticeId || str === frontierJusticeAusId;
        };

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
            if (loot.definition.idString === wranglerId) {
                updateSentryAmmoCount(player);
                return;
            }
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

            if (
                isFrontierJustice(item.definition.idString)
                && player.tfRevengeCrits > 0
                && --player.tfRevengeCrits <= 0
            ) {
                player.statusFx.removeItem(StatusFXIds.TFCritBoosted);
            }
        });

        this.on("inv_item_use_alt", (item, ev) => {
            const player = item.owner;

            if (!item.isGun) return;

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
                if (sentry.isWrangled) {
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
                        ).tfBuildings.get(TFBuildingType.Sentry)?.isWrangled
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

            const { source } = params;
            if (source instanceof TFBuilding) {
                ++source.kills;
            }
        });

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

            const srcIsWrench = weaponUsed?.definition !== undefined && "tfIsWrench" in weaponUsed.definition && weaponUsed.definition.tfIsWrench;
            if (
                !source.isPlayer
                || !ownersFriendly
                || (weaponUsed?.definition.idString !== rescueRangerId && !srcIsWrench)
                || source.tfMetal <= 0
            ) {
                return;
            }
            ev.cancel();

            const deficit = tfBuilding.levelData.maxHealth - tfBuilding.health;
            const isSentryGun = tfBuilding.definition.idString === TFBuildingType.Sentry;
            const healWithMetal = (
                spent: number,
                hpMetalRatio: number
            ): void => {
                takeMetal(Math.floor(spent));

                let regenerated = spent * hpMetalRatio;

                if (isSentryGun) {
                    regenerated *= TFSentryConstants.wranglerDamageMod;
                }

                tfBuilding.health = Numeric.min(
                    tfBuilding.health + regenerated,
                    tfBuilding.levelData.maxHealth
                );

                tfBuilding.setPartialDirty();
            };

            const takeMetal = (amount: number): void => {
                source.tfMetal -= Math.floor(amount);
                source.dirty.tfMetal = true;
                source.setPartialDirty();
            };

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

                // start with health
                // heal only if damage has been dealt
                if (deficit > 0) {
                    assignCost(
                        Numeric.min(
                            TFConstants.mmpsHp,
                            deficit / TFConstants.hpMetalRatio
                        )
                    );
                    healWithMetal(cost, TFConstants.hpMetalRatio);
                }

                // now upgrading
                // if (continueSpending) {
                //     if (
                //         !tfBuilding.isMini // can't upgrade mini buildings
                //         && tfBuilding.level < tfBuilding.definition.levels.length - 1 // or already max level
                //     ) {
                //         // TODO upgrade logic
                //     }
                // }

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
                                TFConstants.mmpsBullets,
                                bulletsMissing / TFConstants.bulletMetalRatio
                            )
                        );
                        sentry.ammo = Math.ceil(sentry.ammo + cost * TFConstants.bulletMetalRatio);
                        takeMetal(cost);
                        updateSentryAmmoCount(sentry.owner);
                    }

                    if (rocketsMissing > 0 && continueSpending) {
                        assignCost(
                            Numeric.min(
                                TFConstants.mmpsRockets,
                                rocketsMissing / TFConstants.rocketMetalRatio
                            )
                        );
                        sentry.rockets = Math.ceil(sentry.rockets + cost * TFConstants.rocketMetalRatio);
                        takeMetal(cost);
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

                healWithMetal(spent, TFConstants.rescueRangerHpMetalRatio);
            }
        });

        this.on("explosion_did_occur", explosion => {
            if (
                explosion.weapon?.definition.idString === ullapoolCaberId
                && explosion.source.isPlayer
            ) {
                explosion.source.inventory.replaceWeapon(explosion.source.activeItemIndex, ullapoolCaberUsedId, true);
            }
        });

        this.on("tf_building_did_destroy", ({ tfBuilding: { definition, kills, owner } }) => {
            if (
                definition.idString !== TFBuildingType.Sentry
                || !owner.inventory.weapons.some(item => isFrontierJustice(item?.definition.idString))
            ) return;

            owner.tfRevengeCrits = Math.floor(kills * TFSentryConstants.frontierJusticeCritsPerKill);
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
                && areFriendlyPlayers(source, player)
                && weaponUsed?.definition.idString === disciplinaryActionId
            ) {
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
            }

            if (
                player.inventory.checkIfWeaponExists(southernHospitalityId)
                && source === DamageSources.TFAfterburn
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

        // let p: Player | undefined;
        let i = 0;
        this.on("player_did_emote", ({ player }) => {
            player.statusFx.removeItem(StatusFXIds.TFCritBoosted);
            player.statusFx.removeItem(StatusFXIds.TFMiniCritBoosted);
            player.statusFx.removeItem(StatusFXIds.TFMarkedForDeath);

            switch (i = (i + 1) % 5) {
                case 0: {
                    return;
                }
                case 1: {
                    player.statusFx.addItem(StatusFXIds.TFCritBoosted);
                    break;
                }
                case 2: {
                    player.statusFx.addItem(StatusFXIds.TFMiniCritBoosted);
                    break;
                }
                case 3: {
                    player.statusFx.addItem(StatusFXIds.TFMarkedForDeath);
                    break;
                }
            }
            // if (player !== (p ??= player)) return;
            return;

            // const level = random(0, 2);
            // const pos = this.game.map.getRandomPosition(
            //     TFBuildings.fromString(TFBuildingType.Sentry).levels[level].hitbox,
            //     {
            //         getPosition: () => {
            //             return Vec.add(
            //                 player.position,
            //                 Vec.fromPolar(player.rotation, player.distanceToMouse)
            //             );
            //         },
            //         spawnMode: MapObjectSpawnMode.GrassAndSand,
            //         collidableObjects: {
            //             [ObjectCategory.Building]: false
            //         },
            //         layer: player.layer,
            //         ignoreClearings: true
            //     }
            // );

            // if (pos === undefined) {
            //     Logger.error("Couldn't spawn sentry :<");
            // } else {
            //     player.build(
            //         TFBuildingType.Sentry,
            //         pos,
            //         randomRotation(),
            //         level
            //     );
            // }
        });
    }
}
