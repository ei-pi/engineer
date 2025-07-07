import { styleText } from "node:util";

interface Level {
    readonly name: string
    readonly start: number
    duration: number
    calls: number
    readonly parent: Level | undefined
    readonly subtasks: Level[]
}

export class Profiler {
    readonly name: string;

    private readonly _root: Level;
    private _current: Level | undefined;

    constructor(name: string) {
        this.name = name;
        this._root = {
            name: name,
            start: Date.now(),
            duration: 0,
            calls: 1,
            parent: undefined,
            subtasks: []
        };
    }

    start(): void {
        // @ts-expect-error start
        this._root.start = Date.now();
    }

    push(task: string): void {
        const subtasks = (this._current ?? this._root).subtasks;
        const aggregate = subtasks.find(t => t.name === task);
        if (aggregate !== undefined) {
            // @ts-expect-error restart
            aggregate.start = Date.now();
            ++aggregate.calls;
            this._current = aggregate;
        } else {
            const nextLevel: Level = {
                name: task,
                start: Date.now(),
                duration: 0,
                calls: 1,
                parent: this._current,
                subtasks: []
            };
            subtasks.push(nextLevel);
            this._current = nextLevel;
        }
    }

    pop(): void {
        if (this._current === undefined) return;
        this._current.duration += Date.now() - this._current.start;
        this._current = this._current.parent;
    }

    stop(): void {
        this._root.duration = Date.now() - this._root.start;
    }

    print(): void {
        // ┬│┐─└├

        const totalTime = this._root.duration;

        console.log(`${this.name}: ${styleText("yellow", `${this._root.duration}`)} ms`);
        (function printInternal(base: Level, dashes: boolean[] = []): void {
            const prePrefix = dashes.map(v => `${v ? "│" : " "} `).join("");

            for (let i = 0, l = base.subtasks.length; i < l; i++) {
                const message = base.subtasks[i];
                const isLast = i === l - 1;

                const basePrefix = `${isLast ? "└" : "├"}─`;
                const prefix = `${message.subtasks.length ? "┬" : "─"}─`;

                const fmt = new Intl.NumberFormat("en-UK", { style: "decimal", notation: "compact", compactDisplay: "long" });
                const count = message.calls > 1 ? ` (${styleText("yellow", fmt.format(message.calls))} calls)` : styleText("yellow", "");

                const name = `${prePrefix}${basePrefix}${prefix} ${message.name}:`;
                const duration = `${styleText("yellow", `${message.duration}`)} ms${count}`;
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
