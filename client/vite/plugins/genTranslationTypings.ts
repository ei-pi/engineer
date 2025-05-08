import { parse } from "hjson";
import { buildTypings, keyFilter, LANGUAGES_DIRECTORY, REFERENCE_LANGUAGE } from "./translations-plugin";
import { readFileSync } from "fs";

const keys = Object.keys(
    parse(
        readFileSync(`${LANGUAGES_DIRECTORY + REFERENCE_LANGUAGE}.hjson`, "utf8")
    ) as Record<string, unknown>
).filter(keyFilter);

await buildTypings(keys);
