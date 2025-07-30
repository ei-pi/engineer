import { Explosions, type ExplosionDefinition } from "../definitions/explosions";
import { Guns, type GunDefinition } from "../definitions/items/guns";
import { Melees, type MeleeDefinition } from "../definitions/items/melees";
import { Throwables, type ThrowableDefinition } from "../definitions/items/throwables";
import { TFBuildings, type TFBuildingDefinition } from "../definitions/tf/tfBuildings";
import { ObjectDefinitions } from "../utils/objectDefinitions";
import { DataSplitTypes, Packet, PacketType } from "./packet";

export enum DamageSources {
    Unknown,
    Gun,
    Melee,
    Throwable,
    Explosion,
    TFBuilding,
    Gas,
    Airdrop,
    BleedOut,
    FinallyKilled,
    TFTelefrag,
    TFBleeding,
    TFAfterburn
}

// probably incomplete/badly structured notes
// this packet is saddening
/*

victimId is always present

different combos of downed & killed imply different roles for the packet:

downed | killed |       implication
-------|--------|-----------------------------
 false |  false | victim struck by noisy melee
 true  |  false |      victim was downed
 false |  true  |      victim was killed
 true  |  true  |    victim was finished off

damageSource and its implications:
- Gas, Airdrop, and TFTelefrag
    - useAltFrame is ignored
- TFBuilding
    - weaponUsed is a TFBuildingDefinition
    - tfBuildingLevel can be numeric or undefined
        - if numeric  : the building had a level matching tfBuildingLevel
        - if undefined: the building is a mini building. if the building has no mini level, level 0 is used as a fallback
- any other (ex: Gun, Explosion, FinallyKilled, etc)
    - weaponUsed is either a WeaponDefinition or undefined

attackerId being absent is equivalent to the packet being for a suicide
creditedId being present implies:
    - both downed & killed are true
    - creditedId !== attackerId
    - the player pointed to by creditedId is the one who downed the victim
    - the player pointed to by attackerId is the one who killed the victim

killstreak being present implies:
- the packet is for a kill or a finish
    - weaponUsed is present and a WeaponDefinition
    - the weapon definition in question tracks kills
    - attackerId present (not a suicide)

kills being present implies:
    - the packet is for a kill or a finish
*/

export interface KillData {
    readonly type: PacketType.Kill
    readonly victimId: number
    readonly attackerId?: number
    readonly creditedId?: number
    readonly kills?: number
    readonly damageSource: DamageSources
    readonly weaponUsed?: GunDefinition | MeleeDefinition | ThrowableDefinition | ExplosionDefinition | TFBuildingDefinition
    readonly tfBuildingTarget?: TFBuildingDefinition
    readonly tfBuildingLevel?: number
    readonly tfDroppedBuilding?: boolean
    readonly killstreak?: number
    readonly useAltFrame?: boolean
    readonly isTFCrit?: boolean
    readonly downed: boolean
    readonly killed: boolean
}

const killSources = new ObjectDefinitions([
    ...Guns,
    ...Melees,
    ...Throwables,
    ...Explosions,
    ...TFBuildings
]);

export const KillPacket = new Packet<KillData>(PacketType.Kill, {
    serialize(strm, data) {
        const hasAttackerId = data.attackerId !== undefined;
        const victimIsCreditedId = data.victimId === data.creditedId;
        const hasCreditedId = data.creditedId !== undefined;
        const hasTFBuildingLevel = data.tfBuildingLevel !== undefined;
        const targetIsTFBuilding = data.tfBuildingTarget !== undefined;

        /*
            for this message type, kfData has the following format:

            DtCA llha vcdk ssss

            mnemonic | meaning
            ---------|-----------
                _    | don't care
                D    | tf building was dropped (owner died while hauling)
                t    | target is tf building (building destroyed)
                A    | use alternate killfeed frame
                C    | is tf critical
                h    | has tf building level
                l    | tf building level
                a    | attackerId present (hasAttackerId)
                v    | victimId === creditedId (victimIsCreditedId)
                c    | creditedId present (hasCreditedId)
                d    | downed
                k    | killed
                s    | damageSource
        */
        let kfData = data.damageSource;
        if (data.tfDroppedBuilding) kfData += 32768;
        if (targetIsTFBuilding) kfData += 16384;
        if (hasTFBuildingLevel) kfData += 512;
        if (hasAttackerId) kfData += 256;
        if (victimIsCreditedId) {
            kfData += 128;
        } else if (hasCreditedId) {
            kfData += 64;
        }
        if (data.downed) kfData += 32;
        if (data.killed) kfData += 16;
        if (hasTFBuildingLevel) {
            kfData += data.tfBuildingLevel << 10;
        }
        if (data.useAltFrame) {
            kfData += 4096;
        }
        if (data.isTFCrit) {
            kfData += 8192;
        }

        strm.writeUint16(kfData)
            .writeObjectId(data.victimId);

        if (targetIsTFBuilding) {
            TFBuildings.writeToStream(strm, data.tfBuildingTarget);
        }

        if (hasAttackerId) {
            strm.writeObjectId(data.attackerId);
        }

        if (hasCreditedId && !victimIsCreditedId) {
            strm.writeObjectId(data.creditedId);
        }

        if (hasAttackerId || hasCreditedId) {
            strm.writeUint8(data.kills ?? 0);
        }

        if (
            data.damageSource === DamageSources.Gun
            || data.damageSource === DamageSources.Melee
            || data.damageSource === DamageSources.Throwable
            || data.damageSource === DamageSources.Explosion
            || data.damageSource === DamageSources.TFBuilding
            || data.damageSource === DamageSources.TFBleeding
            || data.damageSource === DamageSources.TFAfterburn
        ) {
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            killSources.writeToStream(strm, data.weaponUsed!);
        }

        if (
            data.weaponUsed !== undefined
            && (
                (
                    "killstreak" in data.weaponUsed
                    && data.weaponUsed.killstreak
                ) || (
                    !data.downed && !data.killed
                )
            )
        ) {
            strm.writeUint8(data.killstreak ?? 0);
        }
    },

    deserialize(stream, data, saveIndex, recordTo) {
        saveIndex();

        // see the comments in the serialization method to
        // understand the format and what's going on
        const kfData = stream.readUint16();

        const hasAttackerId = (kfData & 256) !== 0;
        const victimIsCreditedId = (kfData & 128) !== 0;
        const hasCreditedId = (kfData & 64) !== 0;
        const hasTFBuildingLevel = (kfData & 512) !== 0;
        const targetIsTFBuilding = (kfData & 16384) !== 0;

        data.tfDroppedBuilding = (kfData & 32768) !== 0;
        data.damageSource = kfData & 0b1111;
        data.downed = (kfData & 32) !== 0;
        data.killed = (kfData & 16) !== 0;

        data.victimId = stream.readObjectId();
        if (hasTFBuildingLevel) {
            data.tfBuildingLevel = (kfData >> 10) & 0b11;
        }
        data.useAltFrame = (kfData & 4096) !== 0;
        data.isTFCrit = (kfData & 8192) !== 0;

        if (targetIsTFBuilding) {
            data.tfBuildingTarget = TFBuildings.readFromStream(stream);
        }

        if (hasAttackerId) {
            data.attackerId = stream.readObjectId();
        }

        if (victimIsCreditedId) {
            data.creditedId = data.victimId;
        } else if (hasCreditedId) {
            data.creditedId = stream.readObjectId();
        }

        if (hasAttackerId || hasCreditedId) {
            data.kills = stream.readUint8();
        }

        if (
            data.damageSource === DamageSources.Gun
            || data.damageSource === DamageSources.Melee
            || data.damageSource === DamageSources.Throwable
            || data.damageSource === DamageSources.Explosion
            || data.damageSource === DamageSources.TFBuilding
            || data.damageSource === DamageSources.TFBleeding
            || data.damageSource === DamageSources.TFAfterburn
        ) {
            data.weaponUsed = killSources.readFromStream(stream);
        }

        if (
            data.weaponUsed !== undefined
            && (
                (
                    "killstreak" in data.weaponUsed
                    && data.weaponUsed.killstreak
                ) || (
                    !data.downed && !data.killed
                )
            )
        ) {
            data.killstreak = stream.readUint8();
        }

        recordTo(DataSplitTypes.Killfeed);
    }
});
