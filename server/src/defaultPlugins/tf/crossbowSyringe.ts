import { Geometry, Numeric } from "@common/utils/math";
import { Bullet, type DamageRecord } from "../../objects/bullet";
import { crusadersCrossbowId } from "./tfUtils";
import { TFConstants } from "@common/definitions/tf/tfConstants";
import type { Mutable } from "@common/utils/misc";
import { Guns } from "@common/definitions/items/guns";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import type { GunItem } from "../../inventory/gunItem";

const crusadersCrossbow = Guns.fromString(crusadersCrossbowId);
const baseDamage = crusadersCrossbow.ballistics.damage;

export class TFCrossbowSyringe extends Bullet {
    override update(): DamageRecord[] {
        const records = super.update();

        for (let i = 0; i < records.length; ++i) {
            const record = records[i];

            if (
                !record.object.isPlayer
                || record.weapon.definition.idString !== crusadersCrossbowId
            ) continue;

            const distInterp = Numeric.min(1, Geometry.distance(this.initialPosition, this.position) / TFConstants.crusadersCrossbowMaxEffect);
            if (areFriendlyPlayers(record.object, (record.weapon as GunItem).owner)) {
                // we do the healing logic directly here instead of modifying amount
                // because we don't want healing to be reduced by armor
                record.object.health += Numeric.lerp(
                    TFConstants.crusadersCrossbowBaseHeal,
                    TFConstants.crusadersCrossbowMaxHeal,
                    distInterp
                ) * (1 - record.object.protectionMult() * TFConstants.healingArmorBlock);
                record.object.updateAndApplyModifiers();
                records.splice(i, 1); // remove this record
            } else {
                (record as Mutable<DamageRecord>).damage = Numeric.lerp(
                    baseDamage,
                    TFConstants.crusadersCrossbowMaxDamage,
                    distInterp
                );
            }
        }

        return records;
    }
}
