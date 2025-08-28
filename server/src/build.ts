import esbuild, { type BuildOptions } from "esbuild";
import fs from "node:fs";

if (fs.existsSync("./dist")) {
    fs.rmSync("./dist", { recursive: true });
}

const esbuildConfig: BuildOptions = {
    bundle: true,
    outdir: "./dist",
    platform: "node",
    packages: "external",
    entryNames: "[name]",
    sourcemap: "linked",
    logLevel: "info",
    format: "esm",
    treeShaking: true,
    minify: true,
    minifyIdentifiers: true,
    minifySyntax: true,
    minifyWhitespace: true,
    dropLabels: ["DEBUG"],
    define: {
        "process.env.NODE_ENV": "\"production\""
    }
};

esbuild.buildSync({
    ...esbuildConfig,
    entryPoints: [
        "./src/server.ts"
    ]
});

// export const pluginDir = path.join(import.meta.dirname, "./plugins/");
// if (fs.existsSync(pluginDir)) {
//     const pluginPaths = readDirectory(pluginDir, /.*\.(js|ts)/);

//     esbuild.buildSync({
//         ...esbuildConfig,
//         outdir: "./dist/plugins",
//         entryPoints: pluginPaths
//     });
// }
