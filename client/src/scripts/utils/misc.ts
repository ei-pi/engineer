import { Layer, ZIndexes } from "@common/constants";
import { isVisibleFromLayer } from "@common/utils/layer";
import { EaseFunctions, Geometry, HALF_PI } from "@common/utils/math";
import type { FollowTrail } from "@common/utils/objectDefinitions";
import { randomFloat, randomSign } from "@common/utils/random";
import type { TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { Color } from "pixi.js";
import { Game } from "../game";
import { ParticleManager } from "../managers/particleManager";

declare global {
    interface Element {
        requestFullscreen: (options?: FullscreenOptions) => Promise<void>
        webkitRequestFullScreen?: (options?: FullscreenOptions) => Promise<void>
    }
}

export function requestFullscreen(): void {
    const elem = document.documentElement;

    if (typeof elem.requestFullscreen === "function") {
        void elem.requestFullscreen().catch();
    } else if (typeof elem.webkitRequestFullScreen === "function") {
        void elem.webkitRequestFullScreen().catch();
    }
}

export function formatDate(seconds: number): string {
    const date = new Date(seconds * 1000);
    let timeString = "";
    const minutes = date.getMinutes();
    if (minutes > 0) timeString += `${minutes}m`;
    timeString += `${date.getSeconds()}s`;

    return timeString;
}

export function humanDate(timestamp: number | string | Date): string {
    return new Date(timestamp).toLocaleDateString("default", {
        month: "long",
        day: "numeric",
        year: "numeric"
    });
}

export function stringify(val: unknown): string {
    /* eslint-disable */
    switch (typeof val) {
        case "string":
        case "number":
        case "undefined":
        case "object":
        case "boolean": return String(val);
        case "bigint": return `${val}n`;
        case "symbol": return val.toString();
        case "function": return `function ${val.name}(${Array.from({ length: val.length }, (_, i) => `arg${i}`).join(", ")}) -> any`;
    }
    /* eslint-enable */
}

export function html(a: TemplateStringsArray, ...b: ReadonlyArray<string | number | bigint | null | undefined>): string {
    let buffer = "";
    const length = a.length;
    for (let i = 0; i < length; i++) {
        // shut the fuck up
        // eslint-disable-next-line @typescript-eslint/restrict-plus-operands
        buffer += (a[i] ?? "") + (b[i] ?? "");
    }
    return buffer;
}

export const allowedTags = Object.freeze([
    // Headings
    "h1", "h2", "h3", "h4", "h5", "h6",

    // Text stuff
    "blockquote", "p", "pre", "span",

    // List stuff
    "li", "ol", "ul",

    // Inline elements
    "a", "em", "b", "bdi", "br", "cite", "code", "del", "ins",
    "kbd", "mark", "q", "s", "samp", "small", "span", "strong",
    "sub", "sup", "time", "u", "var",

    // Detail & summary
    "details", "summary",

    // Table stuff
    "caption", "col", "colgroup", "table", "tbody", "td", "tfoot",
    "th", "thead", "tr"
]);

export function sanitizeHTML(
    message: string,
    opts?: {
        readonly strict: boolean
        readonly escapeSpaces?: boolean
        readonly escapeNewLines?: boolean
    }
): string {
    return message.replace(
        /<\/?.*?>/g,
        match => !opts?.strict && allowedTags.includes(
            match.replace(/<\/?|>/g, "").split(" ")[0]
        )
            ? match
            : match
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
    ).replace(
        / {2,}/g,
        match => opts?.escapeSpaces
            ? match.replace(/ /g, "&nbsp;")
            : match
    ).replace(
        /\n/g,
        match => opts?.escapeNewLines
            ? "<br>"
            : match
    );
}

export function updateFollowTrail(
    followTrail: FollowTrail,
    self: {
        dead: boolean
        position: Vector
        layer: number
        tfTeam: TFTeamObj
    },
    trajectory: number,
    initialPos: Vector,
    zIndex = ZIndexes.Players
): void {
    if (
        self.dead
        || !isVisibleFromLayer(Game.layer ?? Layer.Ground, self)
        || Math.random() >= (followTrail.chance ?? 1)
    ) return;

    const {
        frame = "follow_trail",
        offset = Vec.create(0, 0),
        dontOverflowOrigin,
        jitter,
        velocity,
        lifetime,
        count = 1,
        alpha,
        scale,
        angle,
        tint
    } = followTrail;

    const perp = trajectory + HALF_PI;
    const rotatedOffset = Vec.rotate(offset, trajectory);

    if (dontOverflowOrigin) {
        if (offset.x ** 2 > Geometry.distanceSquared(self.position, initialPos)) {
            return;
        }
    }

    for (let i = 0; i < count; ++i) {
        const spawnPos = jitter
            ? Vec.add(
                self.position,
                Vec.fromPolar(perp, randomFloat(0, jitter) * randomSign())
            )
            : Vec.clone(self.position);

        ParticleManager.spawnParticle({
            frames: frame,
            speed: velocity ? Vec.rotate(velocity, trajectory) : Vec.create(0, 0),
            lifetime,
            zIndex: zIndex,
            alpha: {
                start: alpha.start,
                end: alpha.end,
                ease: EaseFunctions[alpha.easing ?? "circIn"]
            },
            layer: self.layer,
            position: Vec.add(
                spawnPos,
                rotatedOffset
            ),
            rotation: {
                start: trajectory + (angle?.start ?? 0),
                end: trajectory + (angle?.end ?? 0),
                ease: EaseFunctions[angle?.easing ?? "cubicInOut"]
            },
            scale: scale === undefined
                ? 1
                : {
                    start: scale.start,
                    end: scale.end,
                    ease: EaseFunctions[scale.easing ?? "circIn"]
                },
            tint: typeof tint === "object"
                ? new Color({ h: self.tfTeam.hue, s: tint.saturation, l: tint.lightness }).toNumber()
                : tint
        });
    };
}
