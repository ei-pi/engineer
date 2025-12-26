import { GameConstants } from "../../constants";
import { DefinitionType } from "../../utils/objectDefinitions";
import { Vec } from "../../utils/vector";
import type { BulletDefinition } from "../bullets";
import { Tier } from "../items/guns";
import { DEFAULT_HAND_RIGGING } from "../items/melees";
import type { ThrowableDefinition } from "../items/throwables";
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

export const shortCircuitNrgBall: ThrowableDefinition = {
    idString: "tf_short_circuit_nrg_ball",
    name: "Short Circuit",
    defType: DefinitionType.Throwable,
    tier: Tier.S,
    speedMultiplier: 1,
    cookable: false,
    fuseTime: 0,
    cookTime: 0,
    throwTime: 0,
    fireDelay: 0,
    cookSpeedMultiplier: 1,
    hitboxRadius: 1.5,
    impactDamage: 15,
    killfeedFrame: "short_circuit_alt",
    tfTeamSensitive: "static",
    image: {
        position: Vec.create(0, 0),
        zIndex: 5,
        scale: 2
    },
    detonation: {
        explosion: "tf_sc_nrg_ball_explosion"
    },
    physics: {
        maxThrowDistance: GameConstants.player.maxMouseDist,
        initialZVelocity: 0,
        initialAngularVelocity: 0,
        initialHeight: 0.5,
        floating: true
    },
    animation: {
        pinImage: "",
        liveImage: "short_circuit_nrg_ball",
        leverImage: "",
        cook: {
            cookingImage: "",
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        },
        throw: {
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        }
    }
};

export const stockPill: ThrowableDefinition = {
    idString: "tf_stock_pill",
    name: "Grenade Launcher",
    defType: DefinitionType.Throwable,
    tier: Tier.S,
    speedMultiplier: 1,
    cookable: false,
    fuseTime: 0,
    cookTime: 0,
    throwTime: 0,
    fireDelay: 0,
    cookSpeedMultiplier: 1,
    hitboxRadius: 1.5,
    killfeedFrame: "grenade_launcher",
    tfTeamSensitive: "static",
    image: {
        position: Vec.create(0, 0),
        zIndex: 5,
        scale: 2
    },
    detonation: {
        explosion: "tf_stock_pill_explosion_roller"
    },
    physics: {
        maxThrowDistance: GameConstants.player.maxMouseDist,
        initialZVelocity: 3,
        initialAngularVelocity: 0,
        initialHeight: 4,
        drag: {
            air: 0.02,
            ground: 3,
            water: 3
        },
        elasticity: 0.4
    },
    animation: {
        pinImage: "",
        liveImage: {
            frames: [
                "pill_0",
                "pill_1",
                "pill_2",
                "pill_3",
                "pill_3",
                "pill_3",
                "pill_2",
                "pill_1",
                "pill_0"
            ],
            animTime: 500
        },
        leverImage: "",
        cook: {
            cookingImage: "",
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        },
        throw: {
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        }
    }
};

export const rocketLauncherShot: ThrowableDefinition = {
    idString: "rocket_launcher_shot",
    name: "Rocket Launcher",
    defType: DefinitionType.Throwable,
    tier: Tier.S,
    speedMultiplier: 1,
    cookable: false,
    fuseTime: 0,
    cookTime: 0,
    throwTime: 0,
    fireDelay: 0,
    cookSpeedMultiplier: 1,
    hitboxRadius: 1.5,
    killfeedFrame: "rocket_launcher",
    image: {
        position: Vec.create(0, 0),
        zIndex: 5,
        scale: 1,
        anchor: Vec.create(0.7, 0.5)
    },
    detonation: {
        explosion: "tf_rocket_explosion"
    },
    physics: {
        maxThrowDistance: GameConstants.player.maxMouseDist,
        initialZVelocity: 0,
        initialAngularVelocity: 0,
        initialHeight: 0.5,
        floating: true
    },
    animation: {
        pinImage: "",
        liveImage: "rocket_launcher_trail",
        leverImage: "",
        cook: {
            cookingImage: "",
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        },
        throw: {
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        }
    },
    followTrail: {
        offset: Vec.create(-5, 0),
        dontOverflowOrigin: true,
        jitter: 0.3,
        count: 2,
        lifetime: 800,
        scale: {
            start: 2,
            end: 1,
            easing: "cubicOut"
        },
        alpha: {
            start: 0.3,
            end: 0
        },
        tint: {
            saturation: 0,
            lightness: 35
        }
    }
};

export const cowManglerShot: ThrowableDefinition = {
    ...rocketLauncherShot,
    idString: "cow_mangler_shot",
    name: "Cow Mangler 5000",
    killfeedFrame: "cow_mangler",
    tfTeamSensitive: {
        saturation: 70,
        lightness: 50
    },
    detonation: {
        explosion: "cow_mangler_explosion"
    },
    animation: {
        pinImage: "",
        liveImage: "cow_mangler_trail",
        leverImage: "",
        cook: {
            cookingImage: "",
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        },
        throw: {
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        }
    },
    followTrail: {
        offset: Vec.create(-2, 0),
        dontOverflowOrigin: true,
        jitter: 1,
        lifetime: 800,
        scale: {
            start: 2.5,
            end: 1.5,
            easing: "cubicOut"
        },
        alpha: {
            start: 0.6,
            end: 0
        },
        tint: {
            saturation: 10,
            lightness: 30
        }
    }
};

export const cowManglerChargeShot: ThrowableDefinition = {
    idString: "cow_mangler_charge",
    name: "Cow Mangler 5000",
    defType: DefinitionType.Throwable,
    tier: Tier.S,
    speedMultiplier: 1,
    cookable: false,
    fuseTime: 0,
    cookTime: 0,
    throwTime: 0,
    fireDelay: 0,
    cookSpeedMultiplier: 1,
    hitboxRadius: 1.5,
    killfeedFrame: "cow_mangler",
    tfTeamSensitive: {
        saturation: 80,
        lightness: 50
    },
    image: {
        position: Vec.create(0, 0),
        zIndex: 5,
        scale: 1,
        anchor: Vec.create(0.7, 0.5)
    },
    detonation: {
        explosion: "cow_mangler_charge_explosion"
    },
    physics: {
        maxThrowDistance: GameConstants.player.maxMouseDist,
        initialZVelocity: 0,
        initialAngularVelocity: 0,
        initialHeight: 0.5,
        floating: true
    },
    animation: {
        pinImage: "",
        liveImage: {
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
        },
        leverImage: "",
        cook: {
            cookingImage: "",
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        },
        throw: {
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        }
    },
    followTrail: {
        offset: Vec.create(-5, 0),
        dontOverflowOrigin: true,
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

export const dragonsFuryShot: ThrowableDefinition = {
    idString: "dragons_fury_shot",
    name: "Dragon's Fury",
    defType: DefinitionType.Throwable,
    tier: Tier.S,
    speedMultiplier: 1,
    cookable: false,
    fuseTime: 0,
    cookTime: 0,
    throwTime: 0,
    fireDelay: 0,
    cookSpeedMultiplier: 1,
    hitboxRadius: 2,
    killfeedFrame: "dragons_fury",
    image: {
        position: Vec.create(0, 0),
        zIndex: 5,
        scale: 2
    },
    detonation: {
        explosion: "tf_dragons_fury_explosion"
    },
    physics: {
        maxThrowDistance: GameConstants.player.maxMouseDist,
        initialZVelocity: 0,
        initialAngularVelocity: 0,
        initialHeight: 0.5,
        floating: true
    },
    animation: {
        pinImage: "",
        liveImage: "dragons_fury_projectile",
        leverImage: "",
        cook: {
            cookingImage: "",
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        },
        throw: {
            leftFist: DEFAULT_HAND_RIGGING.left,
            rightFist: DEFAULT_HAND_RIGGING.right
        }
    },
    followTrail: {
        offset: Vec.create(-2, 0),
        dontOverflowOrigin: true,
        jitter: 1,
        count: 4,
        lifetime: 500,
        scale: {
            start: 1,
            end: 2,
            easing: "cubicOut"
        },
        alpha: {
            start: 0.8,
            end: 0,
            easing: "cubicIn"
        },
        tint: {
            saturation: 0,
            lightness: 30
        }
    }
};
