import { GameConstants } from "../../constants";
import { DefinitionType } from "../../utils/objectDefinitions";
import { Vec } from "../../utils/vector";
import type { BulletDefinition } from "../bullets";
import { TFBuildingType, TFSentryConstants } from "./tfConstants";

export const tfSentryBullet: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_bullet`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 16,
    obstacleMultiplier: 1.25,
    speed: 0.45,
    range: TFSentryConstants.detectionRadius,
    tfTeamSensitive: {
        color: {
            saturation: 50,
            lightness: 80
        },
        saturatedColor: {
            saturation: 100,
            lightness: 80
        }
    }
};

export const tfSentryBulletWrangled: BulletDefinition = {
    ...tfSentryBullet,
    idString: `${tfSentryBullet.idString}_wrangled`,
    speed: 0.35,
    range: TFSentryConstants.detectionRadius * 2
};

export const tfMiniSentryBullet: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_mini_bullet`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 8,
    obstacleMultiplier: 1.25,
    speed: 0.45,
    range: TFSentryConstants.detectionRadius,
    tfTeamSensitive: {
        color: {
            saturation: 50,
            lightness: 80
        },
        saturatedColor: {
            saturation: 100,
            lightness: 80
        }
    }
};

export const tfMiniSentryBulletWrangled: BulletDefinition = {
    ...tfMiniSentryBullet,
    idString: `${tfMiniSentryBullet.idString}_wrangled`,
    speed: 0.35,
    range: TFSentryConstants.detectionRadius * 2
};

export const tfSentryRockets: BulletDefinition = {
    idString: `${TFBuildingType.Sentry}_rockets`,
    name: "Sentry Gun",
    defType: DefinitionType.Bullet,
    damage: 0,
    obstacleMultiplier: 1.5,
    speed: 0.1,
    range: 150,
    onHitExplosion: "tf_sentry_rocket_explosion",
    explodeOnImpact: true,
    tracer: {
        image: {
            frames: [
                "tf_sentry_rocket_0",
                "tf_sentry_rocket_1",
                "tf_sentry_rocket_2",
                "tf_sentry_rocket_3",
                "tf_sentry_rocket_4",
                "tf_sentry_rocket_3",
                "tf_sentry_rocket_2",
                "tf_sentry_rocket_1",
                "tf_sentry_rocket_0"
            ],
            animTime: 500
        }
    },
    followTrail: {
        offset: Vec.create(-5.5, 0),
        count: 2,
        jitter: 1,
        lifetime: 500,
        alpha: {
            start: 0.7,
            end: 0
        },
        tint: 0x606060
    }
};

export const tfSentryRocketsWrangled: BulletDefinition = {
    ...tfSentryRockets,
    idString: `${tfSentryRockets.idString}_wrangled`,
    range: GameConstants.player.maxMouseDist,
    allowRangeOverride: true
};

export const tfShortCircuitNrgBall: BulletDefinition = {
    idString: "tf_short_circuit_nrg_ball",
    name: "Short Circuit",
    defType: DefinitionType.Bullet,
    damage: 15,
    obstacleMultiplier: 1,
    speed: 0.1,
    range: 150,
    noReflect: true,
    tracer: {
        image: "short_circuit_nrg_ball"
    },
    onHitExplosion: "tf_sc_nrg_ball_explosion",
    tfTeamSensitive: "static"
};

export const cowManglerChargeShot: BulletDefinition = {
    idString: "cow_mangler_charge",
    name: "Cow Mangler 5000",
    defType: DefinitionType.Bullet,
    damage: 0,
    obstacleMultiplier: 0.2,
    tfBuildingMultiplier: 0.2,
    speed: 0.1,
    range: 200,
    onHitExplosion: "cow_mangler_charge_explosion",
    explodeOnImpact: true,
    tfTeamSensitive: {
        color: { saturation: 80, lightness: 50 },
        saturatedColor: { saturation: 100, lightness: 50 }
    },
    tracer: {
        image: {
            frames: [
                "cow_mangler_charge_trail_0",
                "cow_mangler_charge_trail_1",
                "cow_mangler_charge_trail_2",
                "cow_mangler_charge_trail_3",
                "cow_mangler_charge_trail_4",
                "cow_mangler_charge_trail_5",
                "cow_mangler_charge_trail_4",
                "cow_mangler_charge_trail_3",
                "cow_mangler_charge_trail_2",
                "cow_mangler_charge_trail_1",
                "cow_mangler_charge_trail_0"
            ],
            animTime: 500
        }
    },
    followTrail: {
        offset: Vec.create(-5, 0),
        jitter: 2,
        lifetime: 1400,
        scale: {
            start: 3,
            end: 2,
            easing: "cubicOut"
        },
        alpha: {
            start: 0.8,
            end: 0
        },
        tint: {
            saturation: 20,
            lightness: 30
        }
    }
};
