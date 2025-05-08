import { svelte } from "@sveltejs/vite-plugin-svelte";
import path, { resolve } from "path";
import { type UserConfig } from "vite";
import { ViteImageOptimizer } from "vite-plugin-image-optimizer";
import pkg from "../../package.json";
import { newsPosts } from "./plugins/news-posts-plugin";
import { translations } from "./plugins/translations-plugin";
import { imageSpritesheet } from "./plugins/image-spritesheet-plugin";
import { audioSpritesheet } from "./plugins/audio-spritesheet-plugin";

const commonConfig: UserConfig = {
    server: {
        port: 3000,
        host: "0.0.0.0"
    },
    preview: {
        port: 3000,
        host: "0.0.0.0"
    },
    build: {
        chunkSizeWarningLimit: 2000,
        rollupOptions: {
            input: {
                main: resolve(import.meta.dirname, "../index.html"),
                changelog: resolve(import.meta.dirname, "../changelog/index.html"),
                news: resolve(import.meta.dirname, "../news/index.html"),
                rules: resolve(import.meta.dirname, "../rules/index.html"),
                privacy: resolve(import.meta.dirname, "../privacy/index.html"),
                editor: resolve(import.meta.dirname, "../editor/index.html")
            },
            output: {
                assetFileNames(assetInfo) {
                    let path = "assets";
                    switch (assetInfo.names[0].split(".").at(-1)) {
                        case "css":
                            path = "styles";
                            break;
                        case "ttf":
                        case "woff":
                        case "woff2":
                            path = "fonts";
                    }
                    return `${path}/[name]-[hash][extname]`;
                },
                entryFileNames: "scripts/[name]-[hash].js",
                chunkFileNames: "scripts/[name]-[hash].js",
                manualChunks(id, _chunkInfo) {
                    if (id.includes("node_modules")) {
                        return "vendor";
                    }
                }
            }
        }
    },

    plugins: [
        svelte({
            compilerOptions: {
                warningFilter(warning) {
                    // we dont care about accessibility warnings on the building editor lmao
                    return !warning.code.includes("a11y");
                }
            }
        }),
        ViteImageOptimizer({
            test: /\.(svg)$/i,
            logStats: false
        }),
        imageSpritesheet(),
        audioSpritesheet(),
        newsPosts(),
        translations()
    ],

    css: {
        preprocessorOptions: {
            scss: {
                api: "modern-compiler"
            }
        }
    },

    resolve: {
        alias: {
            "@common": path.resolve(import.meta.dirname, "../../common/src")
        }
    },

    define: {
        APP_VERSION: JSON.stringify(pkg.version)
    }
};

export default commonConfig;
