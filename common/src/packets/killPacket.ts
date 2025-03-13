import { Explosions, type ExplosionDefinition } from "../definitions/explosions";
import { Guns, type GunDefinition } from "../definitions/items/guns";
import { Melees, type MeleeDefinition } from "../definitions/items/melees";
import { Throwables, type ThrowableDefinition } from "../definitions/items/throwables";
import { TFBuildings, type TFBuildingDefinition } from "../definitions/tf/tfBuildings";
import { DataSplitTypes, Packet, PacketType } from "./packet";

export enum DamageSources {
    Gun,
    Melee,
    Throwable,
    Explosion,
    TFBuilding,
    Gas,
    Airdrop,
    BleedOut,
    FinallyKilled,
    TFTelefrag
}

export interface KillData {
    readonly type: PacketType.Kill
    readonly victimId: number
    readonly attackerId?: number
    readonly creditedId?: number
    readonly kills?: number
    readonly damageSource: DamageSources
    readonly weaponUsed?: GunDefinition | MeleeDefinition | ThrowableDefinition | ExplosionDefinition | TFBuildingDefinition
    readonly tfBuildingLevel?: number
    readonly killstreak?: number
    readonly downed: boolean
    readonly killed: boolean
}

export const KillPacket = new Packet<KillData>(PacketType.Kill, {
    serialize(strm, data) {
        const hasAttackerId = data.attackerId !== undefined;
        const victimIsCreditedId = data.victimId === data.creditedId;
        const hasCreditedId = data.creditedId !== undefined;
        const hasTFBuildingLevel = data.tfBuildingLevel !== undefined;

        /*
            for this message type, kfData has the following format:

            ____ llha vcdk ssss

            mnemonic | meaning
            ---------|-----------
                _    | don't care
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

        strm.writeUint16(kfData)
            .writeObjectId(data.victimId);

        if (hasAttackerId) {
            strm.writeObjectId(data.attackerId);
        }

        if (hasCreditedId && !victimIsCreditedId) {
            strm.writeObjectId(data.creditedId);
        }

        if (hasAttackerId || hasCreditedId) {
            strm.writeUint8(data.kills ?? 0);
        }

        switch (data.damageSource) {
            case DamageSources.Gun:
                Guns.writeToStream(strm, data.weaponUsed as GunDefinition);
                break;
            case DamageSources.Melee:
                Melees.writeToStream(strm, data.weaponUsed as MeleeDefinition);
                break;
            case DamageSources.Throwable:
                Throwables.writeToStream(strm, data.weaponUsed as ThrowableDefinition);
                break;
            case DamageSources.Explosion:
                Explosions.writeToStream(strm, data.weaponUsed as ExplosionDefinition);
                break;
            case DamageSources.TFBuilding:
                TFBuildings.writeToStream(strm, data.weaponUsed as TFBuildingDefinition);
                break;
        }

        if (
            data.weaponUsed !== undefined
            && "killstreak" in data.weaponUsed
            && data.weaponUsed.killstreak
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

        data.damageSource = kfData & 0b1111;
        data.downed = (kfData & 32) !== 0;
        data.killed = (kfData & 16) !== 0;

        data.victimId = stream.readObjectId();
        if (hasTFBuildingLevel) {
            data.tfBuildingLevel = (kfData >> 10) & 0b11;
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

        switch (data.damageSource) {
            case DamageSources.Gun:
                data.weaponUsed = Guns.readFromStream(stream);
                break;
            case DamageSources.Melee:
                data.weaponUsed = Melees.readFromStream(stream);
                break;
            case DamageSources.Throwable:
                data.weaponUsed = Throwables.readFromStream(stream);
                break;
            case DamageSources.Explosion:
                data.weaponUsed = Explosions.readFromStream(stream);
                break;
            case DamageSources.TFBuilding:
                data.weaponUsed = TFBuildings.readFromStream(stream);
                break;
        }

        if (
            data.weaponUsed
            && "killstreak" in data.weaponUsed
            && data.weaponUsed.killstreak
        ) {
            data.killstreak = stream.readUint8();
        }

        recordTo(DataSplitTypes.Killfeed);
    }
});
