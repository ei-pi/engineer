import { StatusFXs, type StatusFXDefinition } from "../definitions/statusFX";
import { makeSchemaManager, type SchemaCollection } from "./schemaManager";

export type StatusFxCollection = SchemaCollection<StatusFXDefinition>;
export const StatusFxManager = makeSchemaManager(StatusFXs, "StatusFxManager", 0 as number);
export type StatusFxManager = InstanceType<typeof StatusFxManager>;
