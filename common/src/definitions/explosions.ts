import type { BaseBulletDefinition } from "../utils/baseBullet";
import type { NumericSpecifier, SimplyAnimated } from "../utils/misc";
import { DefinitionType, ObjectDefinitions, type ObjectDefinition, type ReferenceTo } from "../utils/objectDefinitions";
import type { DecalDefinition } from "./decals";

export interface ExplosionDefinition extends ObjectDefinition {
    readonly defType: DefinitionType.Explosion
    readonly damage: number
    readonly obstacleMultiplier: number
    readonly tfBuildingMultiplier?: number
    readonly radius: {
        readonly min: number
        readonly max: number
    }
    readonly cameraShake: {
        readonly duration: number
        readonly intensity: number
    }
    readonly animation: {
        readonly duration: number
        readonly tint: number | `#${string}`
        readonly scale: number
    }
    readonly sound?: string // TODO: move the barrel and super barrel destroy sounds to explosion sounds
    readonly killfeedFrame?: string

    readonly decal?: ReferenceTo<DecalDefinition>
    readonly decalFadeTime?: number
    readonly shrapnelCount: number
    readonly ballistics: Omit<BaseBulletDefinition, "goToMouse" | "lastShotFX">
    readonly tfInflictBleed?: number
    readonly tfInflictAfterburn?: number
    readonly particles?: {
        readonly frames: string | readonly string[]
        readonly count: NumericSpecifier
        readonly lifetime: number
        readonly scale?: number | SimplyAnimated<number>
        readonly rotation?: number | SimplyAnimated<number>
        readonly alpha?: number | SimplyAnimated<number>
        readonly tint?: number | {
            readonly saturation: number
            readonly lightness: number
        }
        readonly speed: NumericSpecifier
        readonly spawnRadius?: number
        readonly zIndex: number
    }
}

export const Explosions = new ObjectDefinitions<ExplosionDefinition>([
    {
        idString: "barrel_explosion",
        name: "Barrel",
        defType: DefinitionType.Explosion,
        damage: 130,
        obstacleMultiplier: 2,
        radius: {
            min: 8,
            max: 25
        },
        cameraShake: {
            duration: 250,
            intensity: 50
        },
        animation: {
            duration: 1000,
            tint: 0x91140b,
            scale: 1.5
        },
        killfeedFrame: "explosion",
        shrapnelCount: 10,
        ballistics: {
            shrapnel: true,
            damage: 2,
            obstacleMultiplier: 1,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        }
    },
    {
        idString: "stove_explosion",
        name: "Stove",
        defType: DefinitionType.Explosion,
        damage: 130,
        obstacleMultiplier: 2,
        radius: {
            min: 8,
            max: 25
        },
        cameraShake: {
            duration: 250,
            intensity: 50
        },
        animation: {
            duration: 1000,
            tint: 0xff5500,
            scale: 1.5
        },
        killfeedFrame: "explosion",
        shrapnelCount: 10,
        ballistics: {
            shrapnel: true,
            damage: 10,
            obstacleMultiplier: 1,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        }
    },
    {
        idString: "fireplace_explosion",
        name: "Fireplace",
        defType: DefinitionType.Explosion,
        damage: 180,
        obstacleMultiplier: 2,
        radius: {
            min: 10,
            max: 30
        },
        cameraShake: {
            duration: 300,
            intensity: 75
        },
        animation: {
            duration: 1000,
            tint: 0xff5500,
            scale: 2
        },
        killfeedFrame: "explosion_big",
        shrapnelCount: 20,
        ballistics: {
            shrapnel: true,
            damage: 5,
            obstacleMultiplier: 5,
            speed: 0.1,
            range: 20,
            rangeVariance: 1
        }
    },
    {
        idString: "control_panel_explosion",
        name: "Control Panel",
        defType: DefinitionType.Explosion,
        damage: 130,
        obstacleMultiplier: 2,
        radius: {
            min: 8,
            max: 25
        },
        cameraShake: {
            duration: 250,
            intensity: 50
        },
        animation: {
            duration: 1000,
            tint: 0xff5500,
            scale: 1.5
        },
        killfeedFrame: "explosion",
        shrapnelCount: 10,
        ballistics: {
            shrapnel: true,
            damage: 10,
            obstacleMultiplier: 1,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        }
    },
    {
        idString: "super_barrel_explosion",
        name: "Super Barrel",
        defType: DefinitionType.Explosion,
        damage: 160,
        obstacleMultiplier: 2,
        radius: {
            min: 8,
            max: 25
        },
        cameraShake: {
            duration: 500,
            intensity: 100
        },
        animation: {
            duration: 1500,
            tint: 0xff0000,
            scale: 2.5
        },
        killfeedFrame: "explosion_big",
        shrapnelCount: 20,
        ballistics: {
            shrapnel: true,
            damage: 4,
            obstacleMultiplier: 2,
            speed: 0.08,
            range: 30,
            rangeVariance: 1
        }
    },
    {
        idString: "small_refinery_barrel_explosion",
        name: "Small Refinery Barrel",
        defType: DefinitionType.Explosion,
        damage: 200,
        obstacleMultiplier: 2,
        radius: {
            min: 16,
            max: 40
        },
        cameraShake: {
            duration: 750,
            intensity: 100
        },
        animation: {
            duration: 1500,
            tint: 0x91140b,
            scale: 2.5
        },
        killfeedFrame: "explosion",
        shrapnelCount: 25,
        ballistics: {
            shrapnel: true,
            damage: 12,
            obstacleMultiplier: 2,
            speed: 0.08,
            range: 30,
            rangeVariance: 1
        }
    },
    {
        idString: "large_refinery_barrel_explosion",
        name: "Large Refinery Barrel",
        defType: DefinitionType.Explosion,
        damage: 10000,
        obstacleMultiplier: 3,
        radius: {
            min: 48,
            max: 58
        },
        cameraShake: {
            duration: 2000,
            intensity: 100
        },
        animation: {
            duration: 1500,
            tint: 0xff0000,
            scale: 5
        },
        killfeedFrame: "explosion_big",
        shrapnelCount: 50,
        ballistics: {
            shrapnel: true,
            damage: 15,
            obstacleMultiplier: 3,
            speed: 0.08,
            range: 60,
            rangeVariance: 1
        }
    },
    {
        idString: "silo_explosion",
        name: "Silo",
        defType: DefinitionType.Explosion,
        damage: 500,
        obstacleMultiplier: 3,
        radius: {
            min: 35,
            max: 45
        },
        cameraShake: {
            duration: 1500,
            intensity: 90
        },
        animation: {
            duration: 1500,
            tint: 0xff0000,
            scale: 5
        },
        killfeedFrame: "explosion_big",
        shrapnelCount: 50,
        ballistics: {
            shrapnel: true,
            damage: 15,
            obstacleMultiplier: 9999,
            speed: 0.8,
            range: 60,
            rangeVariance: 1
        }
    },
    {
        idString: "propane_tank_explosion",
        name: "Propane Tank",
        defType: DefinitionType.Explosion,
        damage: 80,
        obstacleMultiplier: 2,
        radius: {
            min: 5,
            max: 15
        },
        cameraShake: {
            duration: 250,
            intensity: 20
        },
        animation: {
            duration: 1000,
            tint: 0xb08b3f,
            scale: 1.5
        },
        killfeedFrame: "explosion",
        shrapnelCount: 8,
        ballistics: {
            shrapnel: true,
            damage: 2,
            obstacleMultiplier: 1,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        }
    },
    {
        idString: "usas_explosion",
        name: "USAS-12",
        defType: DefinitionType.Explosion,
        damage: 30,
        obstacleMultiplier: 1.5,
        tfBuildingMultiplier: 1.5,
        radius: {
            min: 6,
            max: 16
        },
        cameraShake: {
            duration: 100,
            intensity: 10
        },
        animation: {
            duration: 1500,
            tint: 0x6c1313,
            scale: 0.8
        },
        killfeedFrame: "usas12",
        shrapnelCount: 13,
        ballistics: {
            shrapnel: true,
            damage: 2,
            obstacleMultiplier: 1.5,
            tfBuildingMultiplier: 1.5,
            speed: 0.06,
            range: 7,
            rangeVariance: 1
        },
        sound: "12g_frag_explosion",
        decal: "explosion_decal",
        decalFadeTime: 30000
    },
    {
        idString: "m590m_explosion",
        name: "M590M",
        defType: DefinitionType.Explosion,
        damage: 40,
        obstacleMultiplier: 1.5,
        tfBuildingMultiplier: 1.5,
        radius: {
            min: 6,
            max: 16
        },
        cameraShake: {
            duration: 100,
            intensity: 10
        },
        animation: {
            duration: 1500,
            tint: 0x6c1313,
            scale: 0.8
        },
        killfeedFrame: "m590m",
        shrapnelCount: 13,
        ballistics: {
            shrapnel: true,
            damage: 3,
            obstacleMultiplier: 1.5,
            tfBuildingMultiplier: 1.5,
            speed: 0.06,
            range: 7,
            rangeVariance: 1
        },
        sound: "12g_frag_explosion",
        decal: "explosion_decal",
        decalFadeTime: 30000
    },
    {
        idString: "firework_launcher_explosion",
        name: "Firework Launcher",
        defType: DefinitionType.Explosion,
        damage: 97,
        obstacleMultiplier: 1,
        tfBuildingMultiplier: 0.85,
        radius: {
            min: 9,
            max: 19
        },
        cameraShake: {
            duration: 160,
            intensity: 10
        },
        animation: {
            duration: 1500,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "firework_launcher",
        shrapnelCount: 17,
        ballistics: {
            shrapnel: true,
            damage: 3,
            obstacleMultiplier: 1.5,
            tfBuildingMultiplier: 0.85,
            speed: 0.06,
            range: 10,
            rangeVariance: 1,
            tracer: {
                color: -1
            }
        },
        sound: "firework_rocket_explode",
        decal: "explosion_decal"
    },
    {
        idString: "confetti_grenade_explosion",
        name: "Confetti Grenade",
        defType: DefinitionType.Explosion,
        damage: 97,
        obstacleMultiplier: 1,
        tfBuildingMultiplier: 0.5,
        radius: {
            min: 9,
            max: 19
        },
        cameraShake: {
            duration: 160,
            intensity: 10
        },
        animation: {
            duration: 1500,
            tint: 0xA04412,
            scale: 0.8
        },
        shrapnelCount: 40,
        ballistics: {
            shrapnel: true,
            damage: 3,
            obstacleMultiplier: 1,
            tfBuildingMultiplier: 0.5,
            speed: 0.08,
            range: 20,
            rangeVariance: 1,
            tracer: {
                color: -1
            }
        },
        sound: "firework_rocket_explode",
        decal: "explosion_decal"
    },
    {
        idString: "seed_explosion",
        name: "Seedshot",
        defType: DefinitionType.Explosion,
        killfeedFrame: "seedshot",
        damage: 10,
        obstacleMultiplier: 3,
        radius: {
            min: 8,
            max: 16
        },
        cameraShake: {
            duration: 160,
            intensity: 5
        },
        animation: {
            duration: 1500,
            tint: 0xe3a860,
            scale: 0.8
        },
        shrapnelCount: 10,
        ballistics: {
            shrapnel: true,
            damage: 1,
            obstacleMultiplier: 3,
            speed: 0.04,
            range: 8,
            rangeVariance: 1,
            tracer: {
                color: 0xe3a860
            }
        },
        sound: "seed_explode",
        decal: "seed_explosion_decal",
        decalFadeTime: 30000
    },
    {
        idString: "coal_explosion",
        name: "Coal",
        defType: DefinitionType.Explosion,
        damage: 97,
        obstacleMultiplier: 1,
        radius: {
            min: 9,
            max: 19
        },
        cameraShake: {
            duration: 160,
            intensity: 10
        },
        animation: {
            duration: 1500,
            tint: 0xA04412,
            scale: 0.8
        },
        shrapnelCount: 40,
        ballistics: {
            shrapnel: true,
            damage: 3,
            obstacleMultiplier: 1,
            speed: 0.08,
            range: 10,
            rangeVariance: 1,
            tracer: {
                color: 0x000000
            }
        },
        killfeedFrame: "explosion",
        sound: "firework_rocket_explode",
        decal: "explosion_decal"
    },
    {
        idString: "frag_grenade_explosion",
        name: "Frag Grenade",
        defType: DefinitionType.Explosion,
        damage: 120,
        obstacleMultiplier: 1.15,
        tfBuildingMultiplier: 0.5,
        radius: {
            min: 10,
            max: 25
        },
        cameraShake: {
            duration: 200,
            intensity: 30
        },
        animation: {
            duration: 1000,
            tint: 0x91140b,
            scale: 1.5
        },
        shrapnelCount: 10,
        ballistics: {
            shrapnel: true,
            damage: 15,
            obstacleMultiplier: 1,
            tfBuildingMultiplier: 0.5,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        },
        sound: "frag_grenade",
        decal: "frag_explosion_decal"
    },
    {
        idString: "smoke_grenade_explosion",
        name: "Smoke Grenade",
        defType: DefinitionType.Explosion,
        damage: 0,
        obstacleMultiplier: 0,
        radius: {
            min: 0,
            max: 0
        },
        cameraShake: {
            duration: 0,
            intensity: 0
        },
        animation: {
            duration: 500,
            tint: 0x8A7C7B,
            scale: 0.5
        },
        shrapnelCount: 0,
        ballistics: {
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        sound: "smoke_grenade",
        decal: "smoke_explosion_decal"
    },
    {
        idString: "c4_explosion",
        name: "C4",
        defType: DefinitionType.Explosion,
        damage: 130,
        obstacleMultiplier: 1.15,
        tfBuildingMultiplier: 0.5,
        radius: {
            min: 10,
            max: 25
        },
        cameraShake: {
            duration: 200,
            intensity: 30
        },
        animation: {
            duration: 1000,
            tint: 0x91140b,
            scale: 1.5
        },
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 15,
            obstacleMultiplier: 1,
            tfBuildingMultiplier: 0.5,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        },
        sound: "frag_grenade",
        decal: "frag_explosion_decal",
        decalFadeTime: 30000
    },
    {
        idString: "pumpkin_explosion",
        name: "Pumpkin",
        defType: DefinitionType.Explosion,
        damage: 100,
        obstacleMultiplier: 1,
        radius: {
            min: 8,
            max: 25
        },
        cameraShake: {
            duration: 250,
            intensity: 50
        },
        animation: {
            duration: 1000,
            tint: 0x91140b,
            scale: 1.5
        },
        sound: "pumpkin_bomb",
        shrapnelCount: 10,
        ballistics: {
            shrapnel: true,
            damage: 2,
            obstacleMultiplier: 1,
            speed: 0.08,
            range: 20,
            rangeVariance: 1
        }
    },
    {
        idString: "tf_sentry_rocket_explosion",
        name: "Sentry Gun",
        defType: DefinitionType.Explosion,
        damage: 100,
        obstacleMultiplier: 1.25,
        radius: {
            min: 9,
            max: 19
        },
        cameraShake: {
            duration: 160,
            intensity: 10
        },
        animation: {
            duration: 1500,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "tf_sentry_2",
        shrapnelCount: 15,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 1.5,
            speed: 0.06,
            range: 10
        },
        sound: "tf_sentry_rocket_explode",
        decal: "explosion_decal"
    },
    {
        idString: "tf_sc_nrg_ball_explosion",
        name: "Short Circuit",
        defType: DefinitionType.Explosion,
        damage: 15,
        obstacleMultiplier: 1,
        tfBuildingMultiplier: 0.1,
        radius: {
            min: 9,
            max: 19
        },
        cameraShake: {
            duration: 80,
            intensity: 5
        },
        animation: {
            duration: 1500,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "short_circuit_alt",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        sound: "tf_sc_nrg_ball_explode"
    },
    {
        idString: "tf_caber_explosion",
        name: "Ullapool Caber",
        defType: DefinitionType.Explosion,
        damage: 75,
        obstacleMultiplier: 2,
        radius: {
            min: 3,
            max: 9
        },
        cameraShake: {
            duration: 100,
            intensity: 5
        },
        animation: {
            duration: 1500,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "ullapool_caber",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        decal: "frag_explosion_decal"
    },
    {
        idString: "cow_mangler_explosion",
        name: "Cow Mangler 5000",
        defType: DefinitionType.Explosion,
        damage: 90,
        obstacleMultiplier: 0.2,
        tfBuildingMultiplier: 0.2,
        radius: {
            min: 5,
            max: 15
        },
        cameraShake: {
            duration: 100,
            intensity: 5
        },
        animation: {
            duration: 500,
            tint: 0xA04412,
            scale: 0.3
        },
        killfeedFrame: "cow_mangler",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        particles: {
            frames: ["crit_0", "crit_1"],
            count: {
                min: 5,
                max: 10
            },
            lifetime: 2e3,
            speed: {
                min: 4,
                max: 8
            },
            alpha: {
                start: 0.9,
                end: 0
            },
            scale: {
                start: 1.9,
                end: 0.8
            },
            rotation: {
                start: 0,
                end: 2 * Math.PI
            },
            tint: {
                saturation: 100,
                lightness: 50
            },
            zIndex: 1
        },
        decal: "frag_explosion_decal"
    },
    {
        idString: "cow_mangler_charge_explosion",
        name: "Cow Mangler 5000",
        defType: DefinitionType.Explosion,
        damage: 90,
        obstacleMultiplier: 0.2,
        tfBuildingMultiplier: 0.2,
        tfInflictAfterburn: 6e3,
        radius: {
            min: 5,
            max: 15
        },
        cameraShake: {
            duration: 300,
            intensity: 40
        },
        animation: {
            duration: 1e3,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "cow_mangler_charge",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        particles: {
            frames: ["crit_0", "crit_1"],
            count: {
                min: 10,
                max: 15
            },
            lifetime: 2e3,
            speed: {
                min: 5,
                max: 10
            },
            alpha: {
                start: 0.9,
                end: 0
            },
            scale: {
                start: 1.9,
                end: 0.8
            },
            rotation: {
                start: 0,
                end: 2 * Math.PI
            },
            tint: {
                saturation: 100,
                lightness: 50
            },
            zIndex: 1
        },
        decal: "frag_explosion_decal"
    },
    {
        idString: "tf_stock_pill_explosion_direct",
        name: "Grenade Launcher",
        defType: DefinitionType.Explosion,
        damage: 100,
        obstacleMultiplier: 1.5,
        radius: {
            min: 4,
            max: 13.4
        },
        cameraShake: {
            duration: 200,
            intensity: 20
        },
        animation: {
            duration: 1e3,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "grenade_launcher",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        decal: "explosion_decal"
    },
    {
        idString: "tf_stock_pill_explosion_roller",
        name: "Grenade Launcher",
        defType: DefinitionType.Explosion,
        damage: 60,
        obstacleMultiplier: 1.5,
        radius: {
            min: 4,
            max: 13.4
        },
        cameraShake: {
            duration: 200,
            intensity: 20
        },
        animation: {
            duration: 1e3,
            tint: 0xA04412,
            scale: 0.8
        },
        killfeedFrame: "grenade_launcher",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        decal: "explosion_decal"
    },
    {
        idString: "tf_rocket_explosion",
        name: "Rocket Launcher",
        defType: DefinitionType.Explosion,
        damage: 90,
        obstacleMultiplier: 1,
        tfBuildingMultiplier: 1,
        radius: {
            min: 5,
            max: 15
        },
        cameraShake: {
            duration: 100,
            intensity: 5
        },
        animation: {
            duration: 500,
            tint: 0xA04412,
            scale: 0.3
        },
        killfeedFrame: "rocket_launcher",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        decal: "frag_explosion_decal"
    },
    {
        idString: "tf_dragons_fury_explosion",
        name: "Dragon's Fury",
        defType: DefinitionType.Explosion,
        damage: 0,
        obstacleMultiplier: 1,
        tfBuildingMultiplier: 1,
        radius: {
            min: 0,
            max: 0
        },
        cameraShake: {
            duration: 0,
            intensity: 0
        },
        animation: {
            duration: 500,
            tint: 0xCE7617,
            scale: 0.3
        },
        killfeedFrame: "dragons_fury",
        shrapnelCount: 0,
        ballistics: {
            shrapnel: true,
            damage: 0,
            obstacleMultiplier: 0,
            speed: 0,
            range: 0
        },
        particles: {
            frames: [
                "fire_1",
                "fire_2",
                "fire_3",
                "fire_4",
                "fire_5",
                "fire_6"
            ],
            count: {
                min: 10,
                max: 15
            },
            lifetime: 400,
            speed: {
                min: 10,
                max: 20
            },
            alpha: {
                start: 0.9,
                end: 0
            },
            scale: {
                start: 0.5,
                end: 0.1
            },
            rotation: {
                start: 0,
                end: 2 * Math.PI
            },
            zIndex: 1
        }
    }
]);
