import { Numeric, Statistics, type Percentiles } from "@common/utils/math";
import { formatNanoseconds, noAnsiStringLength } from "./misc";

type SimpleProfilerEntry = {
    calls: number
    total: number
    _segStart: number
};

// cumulative totals
export class SimpleReentrantProfiler {
    protected _total: number;
    protected readonly _categories: Map<string, SimpleProfilerEntry>;

    private _curSegStart: number;

    constructor() {
        this._total = 0;
        this._categories = new Map();
        this._curSegStart = 0;
    }

    resume(): void {
        this._curSegStart = Number(process.hrtime.bigint());
    }

    pause(): void {
        this._total += Number(process.hrtime.bigint()) - this._curSegStart;
    }

    protected _getOrCreateEntry(name: string): SimpleProfilerEntry {
        let entry = this._categories.get(name);
        if (entry === undefined) {
            entry = {
                calls: 0,
                total: 0,
                _segStart: 0
            };
            this._categories.set(name, entry);
        }

        return entry;
    }

    openSegment(name: string): void {
        const entry = this._getOrCreateEntry(name);

        ++entry.calls;
        entry._segStart = Number(process.hrtime.bigint());
    }

    closeSegment(name: string): void {
        const entry = this._getOrCreateEntry(name);
        entry.total += Number(process.hrtime.bigint()) - entry._segStart;
    }

    toString(): string {
        let str = `Total: ${formatNanoseconds(this._total)}`;

        const entries = [...this._categories.entries()].sort(([, a], [, b]) => { return b.total - a.total; });

        let longestName = -1;
        const names: string[] = [];

        let longestDuration = -1;
        const durations: string[] = [];

        // let longestCall = -1;
        const calls: string[] = [];

        const average: string[] = [];

        for (const [name, { calls: callCount, total }] of entries) {
            longestName = Numeric.max(longestName, noAnsiStringLength(name));
            names.push(name);

            const durationStr = formatNanoseconds(total);
            longestDuration = Numeric.max(longestDuration, noAnsiStringLength(durationStr));
            durations.push(durationStr);

            const callStr = `(${callCount} call${callCount === 1 ? "" : "s"})`;
            // longestCall = Numeric.max(longestCall, strlen(callStr));
            calls.push(callStr);

            average.push(`Average: ${formatNanoseconds(total / callCount)} / call`);
        }

        const entryCount = entries.length;
        for (let i = 0; i < entryCount; ++i) {
            str += `\n\t${names[i].padEnd(longestName)} ${durations[i].padEnd(longestDuration)} ${calls[i]}`;
            str += `\n\t\t${average[i]}`;
        }

        return str;
    }
}

type SegmentedProfilerEntry = {
    calls: number
    total: number
    segments: number[]
    _segStart: number
};

// cumulative totals & data about segments
export class SegmentedReentrantProfiler {
    private _curSegStart: number;
    private readonly _segments: number[];

    protected _total: number;
    protected readonly _categories: Map<string, SegmentedProfilerEntry>;

    constructor() {
        this._total = 0;
        this._categories = new Map();
        this._curSegStart = 0;
        this._segments = [];
    }

    resume(): void {
        this._curSegStart = Number(process.hrtime.bigint());
    }

    pause(): void {
        const diff = Number(process.hrtime.bigint()) - this._curSegStart;
        this._total += diff;
        this._segments.push(diff);
    }

    protected _getOrCreateEntry(name: string): SegmentedProfilerEntry {
        let entry = this._categories.get(name);
        if (entry === undefined) {
            entry = {
                calls: 0,
                total: 0,
                segments: [],
                _segStart: 0
            };
            this._categories.set(name, entry);
        }

        return entry;
    }

    openSegment(name: string): void {
        const entry = this._getOrCreateEntry(name);

        ++entry.calls;
        entry._segStart = Number(process.hrtime.bigint());
    }

    closeSegment(name: string): void {
        const entry = this._getOrCreateEntry(name);
        const diff = Number(process.hrtime.bigint()) - entry._segStart;
        entry.total += diff;
        entry.segments.push(diff);
    }

    toString(): string {
        return stringifySegmentsAndCategories(
            this._total,
            this._segments,
            this._categories
        );
    }
}

type ById<T> = T[];

// cumulative totals & data about segments, also supports opening/closing multiple "namespaces" at the same time
export class SegmentedNamespacedReentrantProfiler {
    private _curSegStart: ById<number>;
    private readonly _segments: ById<number[]>;

    protected _total: number;
    protected readonly _categories: ById<Map<string, SegmentedProfilerEntry>>;

    constructor() {
        this._total = 0;
        this._categories = [];
        this._curSegStart = [];
        this._segments = [];
    }

    resume(ns: number): void {
        this._curSegStart[ns] = Number(process.hrtime.bigint());
    }

    pause(ns: number): void {
        const diff = Number(process.hrtime.bigint()) - this._curSegStart[ns];
        this._total += diff;
        (this._segments[ns] ??= []).push(diff);
    }

    protected _getOrCreateEntry(ns: number, name: string): SegmentedProfilerEntry {
        let map = this._categories[ns];
        if (map === undefined) {
            map = new Map();
            this._categories[ns] = map;
        }

        let entry = map.get(name);
        if (entry === undefined) {
            entry = {
                calls: 0,
                total: 0,
                segments: [],
                _segStart: 0
            };
            map.set(name, entry);
        }

        return entry;
    }

    openSegment(ns: number, name: string): void {
        const entry = this._getOrCreateEntry(ns, name);

        ++entry.calls;
        entry._segStart = Number(process.hrtime.bigint());
    }

    closeSegment(ns: number, name: string): void {
        const entry = this._getOrCreateEntry(ns, name);
        const diff = Number(process.hrtime.bigint()) - entry._segStart;
        entry.total += diff;
        entry.segments.push(diff);
    }

    toString(): string {
        const segments = this._segments.flat();
        const categories = new Map<string, SegmentedProfilerEntry>();

        const getOrMake = (name: string): SegmentedProfilerEntry => {
            let entry = categories.get(name);
            if (entry === undefined) {
                entry = {
                    calls: 0,
                    total: 0,
                    segments: [],
                    _segStart: 0
                };
                categories.set(name, entry);
            }

            return entry;
        };

        for (const ns of this._categories) {
            if (ns === undefined) continue;

            for (const [name, entry] of ns) {
                const curr = getOrMake(name);
                curr.calls += entry.calls;
                curr.total += entry.total;

                // for extremely large segments, using .push(…) breaks the call stack
                for (const segment of entry.segments) {
                    curr.segments.push(segment);
                }
            }
        }

        return `${this._segments.filter(i => i !== undefined).length} namespaces\n${
            stringifySegmentsAndCategories(
                this._total,
                segments,
                categories
            )
        }`;
    }
}

function stringifySegmentsAndCategories(
    total: number,
    segments: readonly number[],
    categories: ReadonlyMap<string, SegmentedProfilerEntry>
): string {
    const segCount = segments.length;
    let str = `Total: ${formatNanoseconds(total)} (${segCount} segment${segCount === 1 ? "" : "s"})`;
    if (segCount > 1) {
        const stats = Statistics.fullStats(segments);
        str += `\n\t${formatNanoseconds(stats.mean)} ± ${formatNanoseconds(stats.stddev)}`;
        str += `\n\t${percentileToString(stats.percentiles, formatNanoseconds).replace(/\n/g, "\n\t")}\n`;
    }

    const entries = [...categories.entries()].sort(([, a], [, b]) => { return b.total - a.total; });

    let longestName = -1;
    const names: string[] = [];

    let longestDuration = -1;
    const durations: string[] = [];

    // let longestCall = -1;
    const calls: string[] = [];

    const average: string[] = [];
    const percentile: string[] = [];

    for (const [name, { calls: callCount, total, segments }] of entries) {
        longestName = Numeric.max(longestName, noAnsiStringLength(name));
        names.push(name);

        const durationStr = formatNanoseconds(total);
        longestDuration = Numeric.max(longestDuration, noAnsiStringLength(durationStr));
        durations.push(durationStr);

        const callStr = `(${callCount} call${callCount === 1 ? "" : "s"})`;
        // longestCall = Numeric.max(longestCall, strlen(callStr));
        calls.push(callStr);

        const stats = Statistics.fullStats(segments);
        average.push(`Average: (${formatNanoseconds(stats.mean)} ± ${formatNanoseconds(stats.stddev)}) / call`);
        percentile.push(percentileToString(stats.percentiles, formatNanoseconds));
    }

    const entryCount = entries.length;
    for (let i = 0; i < entryCount; ++i) {
        str += `\n\t${names[i].padEnd(longestName)} ${durations[i].padEnd(longestDuration)} ${calls[i]}`;
        str += `\n\t\t${average[i]}`;
        str += `\n\t\t${percentile[i].replace(/\n/g, "\n\t\t")}\n`;
    }

    return str;
}

function percentileToString(percentiles: Readonly<Percentiles>, fmt: (n: number) => string): string {
    const count = percentiles.length;

    const headers: string[] = [];
    const datas: string[] = [];
    let maxCellLength = -1;

    for (let i = 0; i < count; ++i) {
        const header = `${(percentiles[i][0] * 100).toFixed(2)}%`;
        const data = fmt(percentiles[i][1]);

        maxCellLength = Numeric.max(maxCellLength, noAnsiStringLength(header));
        maxCellLength = Numeric.max(maxCellLength, noAnsiStringLength(data));

        headers.push(header);
        datas.push(data);
    }

    let str = "| ";
    str += headers.map(h => {
        const diff = maxCellLength - noAnsiStringLength(h);
        if (diff === 0) return h;
        return `${" ".repeat(Math.floor(diff / 2))}${h}${" ".repeat(Math.ceil(diff / 2))}`;
    }).join(" | ");
    str += " |\n| ";
    str += datas.map(d => {
        const diff = maxCellLength - noAnsiStringLength(d);
        if (diff === 0) return d;
        return `${" ".repeat(Math.floor(diff / 2))}${d}${" ".repeat(Math.ceil(diff / 2))}`;
    }).join(" | ");
    str += " |";

    return str;
}
