import { Guns } from "@common/definitions/items/guns";
import { TFConstants } from "@common/definitions/tf/tfConstants";
import { Geometry, Numeric } from "@common/utils/math";
import type { Mutable } from "@common/utils/misc";
import { areFriendlyPlayers } from "@common/utils/tfTeam";
import type { GunItem } from "../../../inventory/gunItem";
import { Bullet, type DamageRecord } from "../../../objects/bullet";
import { crusadersCrossbowId } from "../tfUtils";

const crusadersCrossbow = Guns.fromString(crusadersCrossbowId);
const baseDamage = crusadersCrossbow.ballistics.damage;

export class TFCrossbowSyringe extends Bullet {
    override update(): DamageRecord[] {
        const records = super.update();

        for (let i = 0; i < records.length; ++i) {
            const record = records[i];
            const { object, weapon } = record;

            if (
                !object.isPlayer
                || weapon.definition.idString !== crusadersCrossbowId
            ) continue;

            const distInterp = Numeric.min(1, Geometry.distance(this.initialPosition, this.position) / TFConstants.crusadersCrossbowMaxEffect);
            if (areFriendlyPlayers(object, (weapon as GunItem).owner)) {
                const restoredRaw = Numeric.lerp(
                    TFConstants.crusadersCrossbowBaseHeal,
                    TFConstants.crusadersCrossbowMaxHeal,
                    distInterp
                );

                // we do the healing logic directly here instead of modifying amount
                // because we don't want healing to be reduced by armor using the normal formula
                object.health += restoredRaw * (1 - object.protectionMult() * TFConstants.healingArmorBlock);
                object.updateAndApplyModifiers();
                records.splice(i, 1); // remove this record

                const source = record.source;
                if (
                    source.isPlayer
                    && !source.dead
                    // && !source.downed
                    // ^^^^^^^^^^^^^^^^^ edge case but i'll allow it lol
                ) {
                    // restore health to the shooter
                    const hpDeficit = source.maxHealth - source.health;
                    const hpReward = restoredRaw * TFConstants.crusadersCrossbowHealHitMult;
                    let adrenReward = 0;

                    if (hpDeficit > 0) {
                        source.health += hpReward;

                        const overheal = hpReward - hpDeficit;
                        if (overheal > 0) {
                            // convert excess health to adren
                            adrenReward = overheal;
                        }
                    } else {
                        adrenReward = hpReward;
                    }

                    if (adrenReward !== 0) {
                        adrenReward *= TFConstants.crusadersCrossbowHealthToAdren;

                        source.adrenaline += adrenReward;
                    }
                }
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
