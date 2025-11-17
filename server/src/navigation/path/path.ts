import type { PlayerBot } from "@bot/bot";
import { nb_path_segment_influenced_rad } from "@bot/debugControl";
import type { GameplayEntity } from "@bot/knownEntity";
import { IntervalTimer } from "@bot/util/intervalTimer";
import { Collision, Geometry, Numeric } from "@common/utils/math";
import { deleteAndDestroy, type DoublyLinkedList } from "@common/utils/misc";
import { Vec, type Vector } from "@common/utils/vector";
import { ASSERT } from "../../utils/debug";
import type { NavDirType } from "../direction";
import { NavTraverseType } from "../direction";
import { NavArea } from "../navArea";
import type { NavMesh } from "../navMesh";
import { navAreaBuildPath } from "../pathfind";
import { THE_BIG_ONE } from "@bot/botInterface";

export type PathCost = (area: NavArea, fromArea: NavArea | undefined, length: number) => number;
export type PathOpenGoalSelector = (currentGoal: NavArea | undefined, newArea: NavArea) => NavArea | undefined;
export type OpenGoalFinalizer = (currentGoal: NavArea | undefined) => boolean;

export const enum MoveToFailureReason {
    NoPathExists,
    Stuck,
    FellOff
}

export class Segment {
    constructor(
        /**
         * The area along the path. Not owned
         */
        public area: NavArea,
        /**
         * How to enter this area from the previous one
         */
        public how: NavTraverseType = NavTraverseType.NumTraverseTypes,
        /**
         * Our movement goal position at this point in the path
         */
        public pos: Vector = Vec.create(0, 0),

        /**
         * Unit vector along the segment
         */
        public forward: Vector = Vec.create(0, 0),
        /**
         * Length of this segment
         */
        public length = 0,
        /**
         * Distance of this node from the start of the path
         */
        public distFromStart = 0,
        /**
         * How much the path curves at this point
         *
         * - `0` = not at all,
         * - `1` = 180-degree turn (U-turn)
         */
        public curvature = 0,

        /**
         * Position of the center of the 'portal' between the
         * previous area and this area. A 'portal' is the portion
         * of perimeter that two connected nav areas share
         */
        public portalCenter: Vector = Vec.create(0, 0),
        /**
         * Half-width of the 'portal' between the previous area
         * and this area
         */
        public portalHalfWidth = 0,

        /**
         * To create a linked list for traversal. Links are invalidated
         * on destruction, but their neighbors' links aren't restitched—
         * in other words, if you destroy this segment, its neighbors will
         * still be pointing to it! It's your responsibility to manage the
         * list's integrity
         */
        public _prev: Segment | undefined = undefined,
        /**
         * To create a linked list for traversal. Links are invalidated
         * on destruction, but their neighbors' links aren't restitched—
         * in other words, if you destroy this segment, its neighbors will
         * still be pointing to it! It's your responsibility to manage the
         * list's integrity
         */
        public _next: Segment | undefined = undefined
    ) {}

    /**
     * Clones this segment. The area is not cloned (since it's a reference and not owned),
     * but any Vector is cloned. **`_prev` and `_next` are set to `undefined`**. You'll have
     * to stitch any links you want to make yourself
     */
    clone(): Segment {
        return new Segment(
            this.area,
            this.how,
            Vec.clone(this.pos),
            Vec.clone(this.forward),
            this.length,
            this.distFromStart,
            this.curvature,
            Vec.clone(this.portalCenter),
            this.portalHalfWidth,
            undefined,
            undefined
        );
    }

    destroy(): void {
        // @ts-expect-error destructor
        this.area = undefined;
        // @ts-expect-error destructor
        this.pos = undefined;
        // @ts-expect-error destructor
        this.forward = undefined;
        // @ts-expect-error destructor
        this.portalCenter = undefined;

        this._prev = undefined;
        this._next = undefined;
    }
}

export class CursorData {
    constructor(
        /**
         * Position along the path
         */
        public pos: Vector,
        /**
         * Unit vector along the path direction
         */
        public forward: Vector,
        /**
         * How much the path curves at this point
         *
         * - `0` = not at all,
         * - `1` = 180-degree turn (U-turn)
         */
        public curvature: number,
        /**
         * {@link Segment} just before this position
         */
        public segmentPrior: Segment | undefined
    ) {}

    destroy(): void {
        // @ts-expect-error destructor
        this.pos = undefined;
        // @ts-expect-error destructor
        this.forward = undefined;
        this.segmentPrior = undefined;
    }
}

export const enum SeekType {
    EntirePath,
    Ahead,
    Behind
}

export const enum PathResultType {
    CompletePath,
    PartialPath,
    NoPath
}

/**
 * Represents a path through the world. Encapsulates both the start/end points,
 * and the selection process for the specific route to take
 */
export class Path {
    /**
     * Nav mesh this path is within
     */
    readonly navMesh: NavMesh;

    protected _path: Segment[];
    get path(): readonly Segment[] { return this._path; }

    protected _segmentCount: number;

    protected _pathPos: Vector;
    protected _closePos: Vector;

    /**
     * Current cursor position (distance along path)
     */
    protected _cursorPos: number;
    getCursorPosition(): number { return this._cursorPos; }

    protected _cursorData: CursorData;
    /**
     * Path state at current cursor position
     */
    getCursorData(): CursorData {
        const data = this._cursorData;
        if (this._segmentCount <= 0) {
            // path not valid
            data.pos.x = 0;
            data.pos.y = 0;
            data.forward.x = 0;
            data.forward.y = 0;
            data.curvature = 0;
            data.segmentPrior = undefined;

            return data;
        }

        if (!this._cursorDataDirty) {
            return data;
        }

        const epsilon = 1e-4;

        if (this._cursorPos < epsilon || this._segmentCount < 2) {
            // start of path
            const fst = this._path[0];
            Vec.copyInto(data.pos, fst.pos);
            Vec.copyInto(data.forward, fst.forward);
            data.curvature = fst.curvature;
            data.segmentPrior = fst;
        } else if (this._cursorPos > this.getLength() - epsilon) {
            // end of path
            const lst = this._path[this._segmentCount - 1];

            Vec.copyInto(data.pos, lst.pos);
            Vec.copyInto(data.forward, lst.forward);
            data.curvature = lst.curvature;
            data.segmentPrior = lst;
        } else {
            // somewhere along the path
            let lengthSoFar = 0;
            let segment = this._path[0];
            let next = segment._next;

            while (next !== undefined) {
                const length = segment.length;
                if (lengthSoFar + length < this._cursorPos) {
                    // cursor isn't on this segment, keep going
                    lengthSoFar += length;
                    segment = next;
                    next = segment._next;
                    continue;
                }

                // cursor is on this segment

                const overlap = this._cursorPos - lengthSoFar;
                let t = 1;
                if (length > 0) { // prevent NaN
                    t = overlap / length;
                }

                Vec.lerp(segment.pos, next.pos, t, data.pos);
                Vec.lerp(segment.forward, next.forward, t, data.forward);
                data.segmentPrior = segment;

                // curvature fades to zero along midpoint of long straight segments,
                // and is influenced as it nears the ends of a segment
                const startCurvature = segment.curvature * (1 - overlap / nb_path_segment_influenced_rad);
                const endCurvature = next.curvature * (1 - (length - overlap) / nb_path_segment_influenced_rad);

                const influencedByStart = overlap < nb_path_segment_influenced_rad;
                const influencedByEnd = length - overlap < nb_path_segment_influenced_rad;

                if (influencedByStart) {
                    if (influencedByEnd) {
                        // near both start & end
                        data.curvature = (startCurvature + endCurvature) / 2;
                    } else {
                        // near start only
                        data.curvature = startCurvature;
                    }
                } else if (influencedByEnd) {
                    // near end only
                    data.curvature = endCurvature;
                }

                // we're done
                break;
            }
        }

        this._cursorDataDirty = false;

        return data;
    }

    protected _cursorDataDirty: boolean;

    /**
     * Timer encompassing how old this path is
     */
    protected readonly _ageTimer: IntervalTimer;
    getAge(): number { return this._ageTimer.getElapsedTime(); }

    /**
     * The subject this path leads to
     */
    protected _subject: GameplayEntity | undefined;
    getSubject(): GameplayEntity | undefined { return this._subject; }

    constructor(navMesh: NavMesh) {
        this.navMesh = navMesh;

        this._path = [];
        this._segmentCount = 0;

        this._ageTimer = new IntervalTimer(navMesh.map.game);
        this._cursorPos = 0;
        this._cursorDataDirty = true;
        this._cursorData = new CursorData(
            Vec.create(0, 0),
            Vec.create(0, 0),
            0,
            undefined
        );

        this._pathPos = Vec.create(0, 0);
        this._closePos = Vec.create(0, 0);
    }

    /**
     * Path's length from start to finish
     */
    getLength(): number {
        if (this._segmentCount <= 0) {
            return 0;
        }

        return this._path[this._segmentCount - 1].distFromStart;
    }

    /**
     * Return a position on the path at the given distance. If the path isn't
     * valid, the origin (0, 0) is returned
     */
    getPosition(distanceFromStart: number, start?: Segment): Vector {
        if (this._segmentCount <= 0) return Vec.create(0, 0);

        let lengthSoFar = 0;
        let segment: Segment;

        if (start !== undefined) {
            segment = start;
            lengthSoFar = start.distFromStart;
        } else {
            segment = this._path[0];
        }

        if (segment.distFromStart > distanceFromStart) {
            // you overshot!
            return segment.pos;
        }

        let next = segment._next;
        const delta = Vec.create(0, 0);
        let length = 0;

        while (next !== undefined) {
            Vec.subInto(delta, next.pos, segment.pos);
            length = segment.length;

            if (lengthSoFar + length >= distanceFromStart) {
                // desired point is on this segment
                const overlap = distanceFromStart - lengthSoFar;
                const t = overlap / length;

                Vec.addInto(this._pathPos, segment.pos, Vec.scaleInPlace(delta, t));
                return this._pathPos;
            }

            lengthSoFar += length;
            segment = next;
            next = segment._next;
        }

        return segment.pos;
    }

    getClosestPosition(pos: Vector, start?: Segment, alongLimit = 0): Vector {
        let segment = start ?? this._path[0];

        if (segment === undefined) {
            return pos;
        }

        Vec.copyInto(this._closePos, pos);
        let closeRangeSq = Infinity;
        let distanceSoFar = 0;
        const noLimit = alongLimit === 0;

        while (noLimit || distanceSoFar <= alongLimit) {
            const nextSegment = segment._next;

            if (nextSegment === undefined) {
                // end of path
                break;
            }

            const close = Collision.closestPointOnLineSegment(pos, segment.pos, nextSegment.pos).point;
            const rangeSq = Geometry.distanceSquared(close, pos);
            if (rangeSq < closeRangeSq) {
                Vec.copyInto(this._closePos, close);
                closeRangeSq = rangeSq;
            }

            distanceSoFar += segment.length;
            segment = nextSegment;
        }

        return this._closePos;
    }

    /**
     * Calling this on an invalid path returns the origin (0, 0)
     */
    getStartPosition(): Vector {
        return this.isValid()
            ? this._path[0].pos
            : Vec.create(0, 0);
    }

    /**
     * Calling this on an invalid path returns the origin (0, 0)
     */
    getEndPosition(): Vector {
        return this.isValid()
            ? this._path[this._segmentCount - 1].pos
            : Vec.create(0, 0);
    }

    // what
    getCurrentGoal(): Segment | undefined { return; }

    moveCursorToClosestPosition(
        pos: Vector,
        type: SeekType = SeekType.EntirePath,
        alongLimit = 0
    ): void {
        if (this._segmentCount <= 0) return;

        let segment: Segment;
        const data = this._cursorData;

        if (type === SeekType.EntirePath || type === SeekType.Ahead) {
            if (type === SeekType.Ahead && data.segmentPrior !== undefined) {
                segment = data.segmentPrior;
            } else {
                segment = this._path[0];
            }

            Vec.copyInto(data.pos, pos);
            // edge case where we're already at the end
            data.segmentPrior = segment;

            let closeRangeSq = Infinity;
            let distanceSoFar = 0;
            const noLimit = alongLimit === 0;

            while (noLimit || distanceSoFar <= alongLimit) {
                const nextSegment = segment._next;

                if (nextSegment === undefined) {
                    // end of path
                    break;
                }

                const close = Collision.closestPointOnLineSegment(pos, segment.pos, nextSegment.pos).point;
                const rangeSq = Geometry.distanceSquared(close, pos);
                if (rangeSq < closeRangeSq) {
                    Vec.copyInto(data.pos, close);
                    data.segmentPrior = segment;
                    closeRangeSq = rangeSq;
                }

                distanceSoFar += segment.length;
                segment = nextSegment;
            }

            // move cursor to closest point on path
            segment = data.segmentPrior;

            this._cursorPos = segment.distFromStart + Geometry.distance(data.pos, segment.pos);
            this._cursorDataDirty = true;
        } else {
            DEBUG: ASSERT(false, "SeekType.Behind not implemented"); // … and therefore prolly never used anywhere
            // TODO implement it for the sake of completion, once everything else is done
        }
    }

    moveCursorToStart(): void {
        this._cursorPos = 0;
        this._cursorDataDirty = true;
    }

    moveCursorToEnd(): void {
        this._cursorPos = this.getLength();
        this._cursorDataDirty = true;
    }

    moveCursor(value: number, useAbsoluteDistance = true): void {
        if (useAbsoluteDistance) {
            this._cursorPos = value;
        } else {
            this._cursorPos += value;
        }

        this._cursorPos = Numeric.clamp(this._cursorPos, 0, this.getLength());
        this._cursorDataDirty = true;
    }

    isValid(): boolean {
        return this._segmentCount > 0;
    }

    invalidate(): void {
        this._segmentCount = 0;
        deleteAndDestroy(this._path);
        this._cursorPos = 0;

        const data = this._cursorData;
        data.pos.x = 0;
        data.pos.y = 0;
        data.forward.x = 1;
        data.forward.y = 0;
        data.curvature = 0;
        data.segmentPrior = undefined;

        this._cursorDataDirty = true;
        this._subject = undefined;
    }

    /**
     * Pretty much copy-assignment (aka kinda `void Path::operator=(const Path&)`)
     */
    copy(bot: PlayerBot, from: Path): void {
        this.invalidate();

        const { _segmentCount, _path } = from;

        for (let i = 0; i < _segmentCount; ++i) {
            const segment = _path[i].clone();
            this._path[i] = segment;

            if (i === 0) continue;

            // create pointers
            const prev = this._path[i - 1];
            segment._prev = prev;
            prev._next = segment;
        }
        this._segmentCount = from._segmentCount;

        this.onPathChanged(bot, PathResultType.CompletePath);
    }

    /**
     * Compute the shortest path from bot to `target` using A*.
     * If `true` is returned, a path to the position was found.
     * If `false` is returned, the path is either invalid (use {@link isValid()} to check),
     * or doesn't reach all the way to the goal
     */
    computeToPos(
        bot: PlayerBot,
        goal: Vector,
        costFunc: PathCost,
        maxPathLength = 0,
        includeGoalIfPathFails = true,
        requireGoalArea = false
    ): boolean {
        THE_BIG_ONE.openSegment(bot.id, "computeToPos");
        this.invalidate();

        const start = bot.getPosition();
        const startArea = bot.lastNavArea;
        if (startArea === undefined) {
            this.onPathChanged(bot, PathResultType.NoPath);
            THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
            return false;
        }

        const goalArea = this.navMesh.getClosestNavArea(goal);
        if (goalArea === undefined && requireGoalArea) {
            // target is inaccessible
            this.onPathChanged(bot, PathResultType.NoPath);
            THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
            return false;
        }

        if (startArea === goalArea) {
            // well that's cool
            THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
            return this._buildTrivialPathWithAreas(bot, start, goal, startArea, goalArea);
        }

        const res = navAreaBuildPath(startArea, goalArea, goal, costFunc, maxPathLength, bot.id);
        const { success: pathResult, closestArea } = res;

        if (closestArea === undefined) {
            // failed
            THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
            return false;
        }

        // now create our path by following 'parent' links from goalArea to startArea

        let count = 0;
        let area: NavArea | undefined;

        for (area = closestArea; area !== undefined; area = area.getParent()) {
            ++count;

            if (area === startArea) {
                // startArea can be re-evaluated during the pathfind, and be given a parent
                break;
            }
        }

        if (count === 1) {
            this.buildTrivialPath(bot, goal);
            THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
            return pathResult;
        }

        this._segmentCount = count;
        for (
            area = closestArea;
            count > 0 && area !== undefined;
            area = area.getParent()
        ) {
            --count;

            const segment = new Segment(
                area,
                area.getParentHow()
            );

            const next = this._path[count + 1];
            if (next !== undefined) {
                segment._next = next;
                next._prev = segment;
            }

            this._path[count] = segment;
        }

        if (pathResult || includeGoalIfPathFails) {
            const segment = new Segment(
                closestArea,
                NavTraverseType.NumTraverseTypes,
                goal
            );

            const last = this._path.at(-1);
            if (last !== undefined) {
                segment._prev = last;
                last._next = segment;
            }

            this._path.push(segment);
            ++this._segmentCount;
        }
        DEBUG: ASSERT(this._segmentCount === this._path.length, `Path#computeToPos: segmentCount ≠ path length (${this._segmentCount} ≠ ${this._path.length})`);

        if (!this.computePathDetails(bot, start)) {
            this.invalidate();
            this.onPathChanged(bot, PathResultType.NoPath);
            THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
            return false;
        }

        this.optimize(bot);
        this.postProcess();
        this.onPathChanged(bot, pathResult ? PathResultType.CompletePath : PathResultType.PartialPath);
        THE_BIG_ONE.closeSegment(bot.id, "computeToPos");
        return pathResult;
    }

    /**
     * Compute the shortest path from bot to `subject` using A*.
     * If `true` is returned, a path to the position was found.
     * If `false` is returned, the path is either invalid (use {@link isValid()} to check),
     * or doesn't reach all the way to the goal
     */
    computeToEntity(
        bot: PlayerBot,
        subject: GameplayEntity,
        costFunc: PathCost,
        maxPathLength = 0,
        includeGoalIfPathFails = true
    ): boolean {
        return this.computeToPos(
            bot,
            subject.position,
            costFunc,
            maxPathLength,
            includeGoalIfPathFails,
            true
        );
    }

    /**
     * Build a path from the bot's current position to some undetermined goal area,
     * while minimizing the given cost and respecting the given selector
     */
    computeWithOpenGoal(
        bot: PlayerBot,
        costFunc: PathCost,
        goalSelector: PathOpenGoalSelector,
        goalFinalizer?: OpenGoalFinalizer,
        maxSearchRadius = 0
    ): boolean {
        THE_BIG_ONE.openSegment(bot.id, "computeWithOpenGoal");
        const startArea = bot.lastNavArea;

        if (startArea === undefined) {
            THE_BIG_ONE.closeSegment(bot.id, "computeWithOpenGoal");
            return false;
        }

        startArea.setParent(undefined);

        const list: {
            head?: DoublyLinkedList<NavArea>
            tail?: DoublyLinkedList<NavArea>
        } = {
            head: undefined,
            tail: undefined
        };
        NavArea.makeNewMarker();

        const initialCost = costFunc(startArea, undefined, -1);
        if (initialCost < 0) {
            THE_BIG_ONE.closeSegment(bot.id, "computeWithOpenGoal");
            return false;
        }

        startArea.totalCost = initialCost;
        startArea.addToList(list);

        const startPos = bot.position;
        const hasSearchRad = maxSearchRadius > 0;
        const sqMaxRad = maxSearchRadius ** 2;

        let goalArea: NavArea | undefined;

        // Dijkstra's algorithm (since we don't know our goal)
        while (list.tail !== undefined) {
            const area = NavArea.popHeadFromList(list);

            area.mark();

            if (area.isBlocked) {
                continue;
            }

            const adjacents = area.collectAdjacentAreas();
            for (const adj of adjacents) {
                const newArea = adj.area;

                if (
                    newArea.isClosed()
                    || newArea.isBlocked
                    || (
                        hasSearchRad
                        && Geometry.distanceSquared(
                            newArea.center,
                            startPos
                        ) > sqMaxRad
                    )
                ) continue;

                const newCost = costFunc(newArea, area, adj.length);
                if (newCost < 0) continue;

                if (newArea.isOpen() && newArea.totalCost <= newCost) {
                    // already came here, and there's a better path
                    continue;
                }

                // overwrite parent cause we know that we are the cheapest path to 'newArea'
                newArea.setParent(area, adj.how);
                newArea.totalCost = newCost;

                if (newArea.isOpen()) {
                    newArea.updateOnList(list);
                } else {
                    newArea.addToList(list);
                }

                goalArea = goalSelector(goalArea, newArea);
            }

            deleteAndDestroy(adjacents);

            if (goalFinalizer?.(goalArea)) {
                NavArea.destroyList(list);
                break;
            }
        }

        if (goalArea !== undefined) {
            this.assemblePrecomputedPath(bot, goalArea.center, goalArea);
            THE_BIG_ONE.closeSegment(bot.id, "computeWithOpenGoal");
            return true;
        }
        THE_BIG_ONE.closeSegment(bot.id, "computeWithOpenGoal");
        return false;
    }

    /**
     * Given the last area of a path with valid 'parent' pointers,
     * construct the actual path
     */
    assemblePrecomputedPath(
        bot: PlayerBot,
        goal: Vector,
        endArea: NavArea | undefined
    ): void {
        THE_BIG_ONE.openSegment(bot.id, "assemblePrecomputedPath");
        if (endArea === undefined) {
            THE_BIG_ONE.closeSegment(bot.id, "assemblePrecomputedPath");
            return;
        }

        const start = bot.getPosition();

        if (endArea.getParent() === undefined) {
            this.buildTrivialPath(bot, goal);
            THE_BIG_ONE.closeSegment(bot.id, "assemblePrecomputedPath");
            return;
        }

        let count = 0;
        let area: NavArea | undefined;

        for (area = endArea; area !== undefined; area = area.getParent()) {
            ++count;
        }

        this._segmentCount = count;
        // fill in the _path array, destroying old data
        for (
            area = endArea;
            count > 0 && area !== undefined;
            area = area.getParent()
        ) {
            --count;

            const segment = new Segment(
                area,
                area.getParentHow()
            );

            const next: Segment | undefined = this._path[count + 1];
            if (next !== undefined) {
                segment._next = next;
                next._prev = segment;
            }

            this._path[count]?.destroy();
            this._path[count] = segment;
        }

        if (this._path.length > this._segmentCount) {
            // if the new path is shorter than the old path,
            // then some segments won't have been destroyed
            // more critically, this._path.length ≠ this.segmentCount

            // rectify both issues
            deleteAndDestroy(this._path.splice(this._segmentCount));
            DEBUG: ASSERT(this._segmentCount === this._path.length, `Path#assemblePrecomputedPath: segmentCount ≠ path length (${this._segmentCount} ≠ ${this._path.length})`);
        }

        { // append goal area
            const segment = new Segment(
                endArea,
                NavTraverseType.NumTraverseTypes,
                goal
            );

            const last = this._path.at(-1);
            if (last !== undefined) {
                segment._prev = last;
                last._next = segment;
            }

            this._path.push(segment);
            ++this._segmentCount;
        }

        if (!this.computePathDetails(bot, start)) {
            this.invalidate();
            this.onPathChanged(bot, PathResultType.NoPath);
            THE_BIG_ONE.closeSegment(bot.id, "assemblePrecomputedPath");
            return;
        }

        this.optimize(bot);
        this.postProcess();
        this.onPathChanged(bot, PathResultType.CompletePath);
        THE_BIG_ONE.closeSegment(bot.id, "assemblePrecomputedPath");
    }

    /**
     * Convenience method for when the bot and its goal are in the
     * same nav area (it's the caller's responsibility to check this!)
     * Returns `true` if path creation was successful, `false` otherwise
     */
    buildTrivialPath(
        bot: PlayerBot,
        goal: Vector
    ): boolean {
        const start = bot.getPosition();

        this._segmentCount = 0;

        const startArea = this.navMesh.getClosestNavArea(start);
        const goalArea = this.navMesh.getClosestNavArea(goal);

        if (startArea === undefined || goalArea === undefined) {
            return false;
        }

        return this._buildTrivialPathWithAreas(
            bot, start, goal, startArea, goalArea
        );
    }

    /**
     * Variant of {@link buildTrivialPath} for when you already have
     * the nav areas on-hand. Same precondition as that method.
     */
    protected _buildTrivialPathWithAreas(
        bot: PlayerBot,
        start: Vector,
        goal: Vector,
        startArea: NavArea,
        goalArea: NavArea
    ): true {
        this._segmentCount = 2;
        deleteAndDestroy(this._path);

        const fst = new Segment(
            startArea,
            NavTraverseType.NumTraverseTypes,
            Vec.clone(start)
        );

        const snd = new Segment(
            goalArea,
            NavTraverseType.NumTraverseTypes,
            Vec.clone(goal)
        );

        fst._next = snd;
        snd._prev = fst;

        Vec.copyInto(fst.forward, Vec.sub(goal, start));
        fst.length = Vec.normalizeInPlace(fst.forward);

        Vec.copyInto(snd.forward, fst.forward);
        snd.distFromStart = fst.length;

        this._path[0] = fst;
        this._path[1] = snd;

        this.onPathChanged(bot, PathResultType.CompletePath);

        return true;
    }

    /**
     * Determine exactly where the path goes between the two given areas
     * on the path
     * @param writeInto Optional output parameter. If passed, this method
     *                  will return that parameter; otherwise, a new Vector
     *                  is created and returned
     */
    computeAreaCrossing(
        bot: PlayerBot,
        from: NavArea,
        fromPos: Vector,
        to: NavArea,
        dir: NavDirType,
        writeInto?: Vector
    ): Vector {
        return from.computeClosestPointInPortal(to, dir, fromPos, writeInto);
    }

    onPathChanged(bot: PlayerBot, res: PathResultType): void { /* nothing by default */ }

    /**
     * Determine actual path positions
     */
    protected computePathDetails(bot: PlayerBot, start: Vector): boolean {
        if (this._segmentCount <= 0) return false;
        DEBUG: ASSERT(this._segmentCount === this._path.length, `Path#computePathDetails: segmentCount ≠ path length (${this._segmentCount} ≠ ${this._path.length})`);

        const fst = this._path[0];

        if (fst.area.contains(start)) {
            Vec.copyInto(fst.pos, start);
        } else {
            Vec.copyInto(fst.pos, fst.area.center);
        }

        fst.how = NavTraverseType.NumTraverseTypes;

        const segCnt = this._segmentCount;
        for (let i = 1; i < segCnt; ++i) {
            const from = this._path[i - 1];
            const to = this._path[i];

            [, to.portalHalfWidth] = from.area.computePortal(
                to.area,
                to.how as unknown as NavDirType,
                to.portalCenter
            );

            this.computeAreaCrossing(
                bot,
                from.area,
                from.pos,
                to.area,
                to.how as unknown as NavDirType,
                to.pos
            );
        }

        return true;
    }

    /**
     * Smooth out path and remove redundant nodes
     */
    protected optimize(bot: PlayerBot): void {
        if (this._segmentCount < 3) return;

        // warning: potentially expensive
        let anchor = 0;
        while (anchor < this._segmentCount - 1) {
            const occluded = this.findNextOccludedNode(bot, anchor);
            const nextAnchor = occluded - 1;

            if (nextAnchor > anchor) {
                // update pointers
                this._path[anchor]._next = this._path[nextAnchor];
                this._path[nextAnchor]._prev = this._path[anchor];

                const toRemove = this._path.splice(anchor + 1, nextAnchor - anchor - 1);
                // remove redundant nodes between anchor and nextAnchor
                for (const node of toRemove) {
                    node.destroy();
                }
                this._segmentCount -= toRemove.length;

                DEBUG: ASSERT(this._segmentCount === this._path.length, `Path#optimize: segmentCount ≠ path length (${this._segmentCount} ≠ ${this._path.length})`);
            }

            ++anchor;
        }
    }

    /**
     * Compute final data for completed path
     */
    protected postProcess(): void {
        this._ageTimer.start();
        DEBUG: ASSERT(this._segmentCount === this._path.length, `Path#postProcess: segmentCount ≠ path length (${this._segmentCount} ≠ ${this._path.length})`);

        const segCnt = this._segmentCount;
        if (segCnt === 0) {
            return;
        }

        if (segCnt === 1) {
            const fst = this._path[0];
            fst.forward.x = 0;
            fst.forward.y = 0;
            fst.length = 0;
            fst.distFromStart = 0;
            fst.curvature = 0;
        }

        let distanceSoFar = 0;
        let i: number;
        const m1 = segCnt - 1;
        for (i = 0; i < m1; ++i) {
            const from = this._path[i];
            const to = this._path[i + 1];

            Vec.subInto(from.forward, to.pos, from.pos);
            from.length = Vec.normalizeInPlace(from.forward);
            from.distFromStart = distanceSoFar;
            distanceSoFar += from.length;
        }

        // compute curvature
        for (i = 1; i < m1; ++i) {
            const from = this._path[i];
            const to = this._path[i + 1];

            from.curvature = 0.5 * (1 - Vec.dotProduct(from.forward, to.forward));

            const right = Vec.create(-from.pos.y, from.pos.x);
            if (Vec.dotProduct(to.pos, right) < 0) {
                from.curvature *= -1;
            }
        }

        // first segment has no curvature
        this._path[0].curvature = 0;

        // last segment maintains direction
        const last = this._path[i];
        Vec.copyInto(last.forward, this._path[i - 1].forward);
        last.length = 0;
        last.distFromStart = distanceSoFar;
        last.curvature = 0;
    }

    /**
     * Check line of sight from 'anchor' node on path to subsequent nodes until
     * we find a node that can't been seen from 'anchor'.
     */
    protected findNextOccludedNode(bot: PlayerBot, anchorIdx: number): number {
        const move = bot.getLocomotionInterface();
        const anchor = this._path[anchorIdx];
        DEBUG: ASSERT(anchor !== undefined, `Path#findNextOccludedNode: Bad index '${anchorIdx}' (path length: ${this._path.length})`);
        const anchorIsWater = anchor.area.isWater;

        for (let i = anchorIdx + 1; i < this._segmentCount; ++i) {
            const to = this._path[i];
            DEBUG: ASSERT(to !== undefined, `Path#findNextOccludedNode: While following path, met bad index '${i}' (path length: ${this._path.length})`);
            // don't optimize through 'water boundaries'
            if (to.area.isWater !== anchorIsWater) return i;

            if (!move.isPotentiallyTraversable(anchor.pos, to.pos, false)) {
                // can't reach 'to' from the anchor
                return i;
            }
        }

        return this._segmentCount;
    }

    protected insertSegment(newSegment: Segment, idx: number): void {
        if (idx === 0) {
            this._path.unshift(newSegment);
            newSegment._next = this._path[1];
            this._path[1]._prev = newSegment;
            return;
        }

        ++this._path.length;
        this._path.copyWithin(idx + 1, idx);

        // update pointers
        this._path[idx] = newSegment;
        newSegment._next = this._path[idx + 1];
        this._path[idx + 1]._prev = newSegment;
        this._path[idx - 1]._next = newSegment;
        newSegment._prev = this._path[idx - 1];
    }

    destroy(): void {
        deleteAndDestroy(this._path);

        this._subject = undefined;
        this._cursorData.destroy();

        // @ts-expect-error destructor
        this._pathPos = undefined;
        // @ts-expect-error destructor
        this._closePos = undefined;
        // @ts-expect-error destructor
        this._ageTimer = undefined;

        // @ts-expect-error destructor
        this.navMesh = undefined;
    }
}
