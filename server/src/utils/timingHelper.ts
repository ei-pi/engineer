import { styleText } from "node:util";

interface Level {
    readonly name: string
    readonly start: number
    duration: number
    calls: number
    readonly parent: Level | undefined
    readonly subtasks: Level[]
}

export class TimingHelper {
    readonly name: string;

    private readonly _root: Level;
    private _current: Level | undefined;
    private _total = 0;

    constructor(name: string) {
        this.name = name;
        this._root = {
            name: name,
            start: Number(process.hrtime.bigint()),
            duration: 0,
            calls: 1,
            parent: undefined,
            subtasks: []
        };
    }

    start(): void {
        // @ts-expect-error start
        this._root.start = Number(process.hrtime.bigint());
    }

    push(task: string): void {
        const subtasks = (this._current ?? this._root).subtasks;
        const aggregate = subtasks.find(t => t.name === task);
        if (aggregate !== undefined) {
            // @ts-expect-error restart
            aggregate.start = 0;
            ++aggregate.calls;
            this._current = aggregate;
        } else {
            const nextLevel: Level = {
                name: task,
                start: 0,
                duration: 0,
                calls: 1,
                parent: this._current,
                subtasks: []
            };
            subtasks.push(nextLevel);
            this._current = nextLevel;
        }
        // @ts-expect-error branching bad
        this._current.start = Number(process.hrtime.bigint());
    }

    pop(): void {
        if (this._current === undefined) return;
        this._current.duration += Number(process.hrtime.bigint()) - this._current.start;
        this._current = this._current.parent;
    }

    stop(): void {
        this._root.duration = Number(process.hrtime.bigint()) - this._root.start;
        this._total += this._root.duration;
    }

    print(): void {
        // ┬│┐─└├

        const totalTime = this._total;

        console.log(`${this.name}: ${formatNanoseconds(totalTime)}`);
        (function printInternal(base: Level, dashes: boolean[] = []): void {
            const prePrefix = dashes.map(v => `${v ? "│" : " "} `).join("");

            for (let i = 0, l = base.subtasks.length; i < l; i++) {
                const message = base.subtasks[i];
                const isLast = i === l - 1;

                const basePrefix = `${isLast ? "└" : "├"}─`;
                const prefix = `${message.subtasks.length ? "┬" : "─"}─`;

                const fmt = new Intl.NumberFormat("en-UK", { style: "decimal", notation: "compact", compactDisplay: "long" });
                const count = message.calls > 1 ? `(${styleText("yellow", fmt.format(message.calls))} calls)` : styleText("yellow", "");

                const name = `${prePrefix}${basePrefix}${prefix} ${message.name}:`;
                const duration = `${formatNanoseconds(message.duration)} ${count}`;
                const loadPercent = 100 * message.duration / totalTime;
                let color: Parameters<typeof styleText>[0]; // why is that type not exported smh cringe

                switch (true) {
                    case loadPercent >= 95: {
                        color = "redBright";
                        break;
                    }
                    case loadPercent >= 80: {
                        color = "red";
                        break;
                    }
                    case loadPercent >= 65: {
                        color = "yellow";
                        break;
                    }
                    case loadPercent >= 50: {
                        color = "yellowBright";
                        break;
                    }
                    case loadPercent >= 35: {
                        color = "green";
                        break;
                    }
                    case loadPercent >= 15: {
                        color = "greenBright";
                        break;
                    }
                    case loadPercent >= 5: {
                        color = "white";
                        break;
                    }
                    default: {
                        color = "gray";
                        break;
                    }
                }

                const load = styleText(color, `${loadPercent.toFixed(2)}%`);

                console.log(
                    `${`${name} ${duration}`.padEnd(80 + 3 * dashes.length, " ")}${load}`
                );

                if (message.subtasks.length) {
                    printInternal(message, dashes.concat(!isLast));
                }
            }
        })(this._root);
    }
}

function formatNanoseconds(ns: number): string {
    if (ns < 1e3) return `${styleText("yellow", `${ns}`)} ns`;

    const µs = ns / 1e3;
    if (µs < 1e3) return `${styleText("yellow", µs.toFixed(2))} µs`;

    const ms = µs / 1e3;
    if (ms < 1e3) return `${styleText("yellow", ms.toFixed(2))} ms`;

    const s = ms / 1e3;

    return `${styleText("yellow", s.toFixed(3))} s`;
}
