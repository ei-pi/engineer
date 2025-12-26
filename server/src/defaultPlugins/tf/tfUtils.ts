import { Explosions } from "@common/definitions/explosions";
import { Ammos } from "@common/definitions/items/ammos";
import { Guns } from "@common/definitions/items/guns";
import { Melees } from "@common/definitions/items/melees";
import { Throwables } from "@common/definitions/items/throwables";
import { Logger } from "@common/utils/logging";
import type { ObjectDefinition, ObjectDefinitions, ReferenceTo } from "@common/utils/objectDefinitions";

export function verifyIdExists<
    Def extends ObjectDefinition,
    const S extends ReferenceTo<Def>
>(idString: S, schema: ObjectDefinitions<Def>, name: string): S {
    if (!schema.hasString(idString)) { Logger.warn(`Couldn't find ${name} item`); }
    return idString;
}

export const frontierJusticeId = verifyIdExists("frontier_justice", Guns, "Frontier Justice");
export const frontierJusticeAusId = verifyIdExists("frontier_justice_aus", Guns, "Australium Frontier Justice");
export const widowmakerId = verifyIdExists("widowmaker", Guns, "Widowmaker");
export const pomsonId = verifyIdExists("pomson_6000", Guns, "Pomson 6000");
export const rescueRangerId = verifyIdExists("rescue_ranger", Guns, "Rescue Ranger");
export const wranglerId = verifyIdExists("wrangler", Guns, "Wrangler");
export const shortCircuitId = verifyIdExists("short_circuit", Guns, "Short Circuit");
export const flareGunId = verifyIdExists("flare_gun", Guns, "Flare Gun");
export const crusadersCrossbowId = verifyIdExists("crusaders_crossbow", Guns, "Crusader's Crossbow");
export const cowManglerId = verifyIdExists("cow_mangler", Guns, "Cow Mangler 5000");
export const grenadeLauncherId = verifyIdExists("grenade_launcher", Guns, "Grenade Launcher");
export const rocketLauncherId = verifyIdExists("rocket_launcher", Guns, "Rocket Launcher");
export const dragonsFuryId = verifyIdExists("dragons_fury", Guns, "Dragon's Fury");

export const jagId = verifyIdExists("jag", Melees, "Jag");
export const neonAnnihilatorId = verifyIdExists("neon_annihilator", Melees, "Neon Annihilator");
export const axtinguisherId = verifyIdExists("axtinguisher", Melees, "Axtinguisher");
export const southernHospitalityId = verifyIdExists("southern_hospitality", Melees, "Southern Hospitality");
export const eurekaEffectId = verifyIdExists("eureka_effect", Melees, "Eureka Effect");
export const ullapoolCaberId = verifyIdExists("ullapool_caber", Melees, "Ullapool Caber");
export const ullapoolCaberUsedId = verifyIdExists("ullapool_caber_used", Melees, "Used Ullapool Caber");
export const gunslingerId = verifyIdExists("gunslinger", Melees, "Gunslinger");
export const disciplinaryActionId = verifyIdExists("disciplinary_action", Melees, "Disciplinary Action");

export const specialAmmoId = verifyIdExists("__special__", Ammos, "__special__");

export const scExplosionId = verifyIdExists("tf_sc_nrg_ball_explosion", Explosions, "Short Circuit explosion");
export const cowManglerExplosionId = verifyIdExists("cow_mangler_explosion", Explosions, "Cow Mangler explosion");
export const cowManglerChargeId = verifyIdExists("cow_mangler_charge_explosion", Explosions, "Cow Mangler charge-shot explosion");
export const directPillExplosionId = verifyIdExists("tf_stock_pill_explosion_direct", Explosions, "Direct pill explosion");
export const rollerPillExplosionId = verifyIdExists("tf_stock_pill_explosion_roller", Explosions, "Roller pill explosion");

export const rocketLauncherShotId = verifyIdExists("rocket_launcher_shot", Throwables, "Rocket Launcher throwable");
export const cowManglerShotId = verifyIdExists("cow_mangler_shot", Throwables, "Cow Mangler throwable");
export const cowManglerChargeShotId = verifyIdExists("cow_mangler_charge", Throwables, "Cow Mangler charge shot throwable");
export const shortCircuitProjectile = verifyIdExists("tf_short_circuit_nrg_ball", Throwables, "Short Circuit throwable");
export const grenadeLauncherPill = verifyIdExists("tf_stock_pill", Throwables, "Grenade Launcher pill");
export const dragonsFuryShotId = verifyIdExists("dragons_fury_shot", Throwables, "Dragon's Fury shot");

export const isFrontierJustice = (str?: string): str is typeof frontierJusticeId | typeof frontierJusticeAusId => {
    return str === frontierJusticeId || str === frontierJusticeAusId;
};
