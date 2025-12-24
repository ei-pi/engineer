import type { Layer } from "@common/constants";
import { Guns, type GunDefinition } from "@common/definitions/items/guns";
import { Throwables, type ThrowableDefinition } from "@common/definitions/items/throwables";
import { hammerUnits } from "@common/definitions/tf/tfConstants";
import { CircleHitbox } from "@common/utils/hitbox";
import { type Vector } from "@common/utils/vector";
import type { Game } from "../../../game";
import type { Player } from "../../../objects/player";
import { type ProjectileParams } from "../../../objects/projectile";
import { cowManglerChargeShotId, cowManglerId, cowManglerShotId } from "../tfUtils";
import { TFRocket } from "./tfRocket";

const cowManglerItem = Guns.fromString(cowManglerId);
const cowManglerShot = Throwables.fromString(cowManglerShotId);
const cowManglerChargeShot = Throwables.fromString(cowManglerChargeShotId);

const damageHitboxBase = new CircleHitbox(3);

const shotMaxRangeSquared = 140 ** 2;
const chargeShotMaxRangeSquared = 200 ** 2;

const cowManglerShotVelocity = hammerUnits(1100);

export class CowManglerShot extends TFRocket {
    readonly damageHitbox = damageHitboxBase.clone();

    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player,
        params: {
            maxRangeSquared: number
            definition: ThrowableDefinition
            itemSrc: GunDefinition
            speed: number
        } = {
            maxRangeSquared: shotMaxRangeSquared,
            definition: cowManglerShot,
            itemSrc: cowManglerItem,
            speed: cowManglerShotVelocity
        },
        projectileParamOverrides: Partial<ProjectileParams> = {}
    ) {
        super(
            game,
            position,
            layer,
            item,
            owner,
            params,
            {
                tfAttributes: {
                    ...owner.statusFx.asDamageConds(),
                    tfCrit: false
                },
                ...projectileParamOverrides
            }
        );
        this._angularVelocity = 0;
        this.rotation = owner.rotation;
    }
}

export class CowManglerChargeShot extends CowManglerShot {
    constructor(
        game: Game,
        position: Vector,
        layer: Layer,
        item: ProjectileParams["source"],
        owner: Player
    ) {
        super(
            game,
            position,
            layer,
            item,
            owner,
            {
                definition: cowManglerChargeShot,
                maxRangeSquared: chargeShotMaxRangeSquared,
                itemSrc: cowManglerItem,
                speed: cowManglerShotVelocity
            },
            {
                tfAttributes: {
                    ...owner.statusFx.asDamageConds(),
                    tfMiniCrit: true,
                    tfCrit: false
                }
            }
        );
    }
}
