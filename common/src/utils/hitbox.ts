import type { Orientation } from "../typings";
import { Collision, Geometry, Numeric, type CollisionRecord, type CollisionResponse, type IntersectionResponse } from "./math";
import { cloneDeepSymbol, cloneSymbol, type AreSame, type Cloneable, type DeepCloneable, type IsUnion, type Mutable } from "./misc";
import { pickRandomInArray, randomFloat, randomPointInsideCircle } from "./random";
import { Vec, type Vector } from "./vector";

export enum HitboxType {
    Circle,
    Rect,
    Group,
    Polygon
}

export interface HitboxJSONMapping {
    [HitboxType.Circle]: {
        readonly type: HitboxType.Circle
        readonly radius: number
        readonly position: Vector
    }
    [HitboxType.Rect]: {
        readonly type: HitboxType.Rect
        readonly min: Vector
        readonly max: Vector
    }
    [HitboxType.Group]: {
        readonly type: HitboxType.Group
        readonly hitboxes: Array<HitboxJSONMapping[HitboxType.Circle | HitboxType.Rect | HitboxType.Polygon]>
    }
    [HitboxType.Polygon]: {
        readonly type: HitboxType.Polygon
        readonly points: Vector[]
    }
}

export type HitboxJSON = HitboxJSONMapping[HitboxType];

export interface HitboxMapping {
    [HitboxType.Circle]: CircleHitbox
    [HitboxType.Rect]: RectangleHitbox
    [HitboxType.Group]: GroupHitbox
    [HitboxType.Polygon]: PolygonHitbox
}

export type Hitbox = HitboxMapping[HitboxType];

export type NavMeshHitbox = RectangleHitbox | GroupHitbox<RectangleHitbox[]>;

const intersectionFunctions: Array<
    Array<{
        checkFn: (a: Hitbox, b: Hitbox) => boolean
        intersectionFn: (a: Hitbox, b: Hitbox) => CollisionResponse
        containFn: (a: Hitbox, b: Hitbox, tolerance?: number) => boolean
        reverse: boolean
    }>
> = [];

type CollisionFn<
    AInst extends HitboxMapping[HitboxType] = HitboxMapping[HitboxType],
    BInst extends HitboxMapping[HitboxType] = HitboxMapping[HitboxType]
> = (a: AInst, b: BInst) => boolean;

type IntersectionFn<
    AInst extends HitboxMapping[HitboxType] = HitboxMapping[HitboxType],
    BInst extends HitboxMapping[HitboxType] = HitboxMapping[HitboxType]
> = (a: AInst, b: BInst) => CollisionResponse;

type ContainsFn<
    AInst extends HitboxMapping[HitboxType] = HitboxMapping[HitboxType],
    BInst extends HitboxMapping[HitboxType] = HitboxMapping[HitboxType]
> = (a: AInst, b: BInst, tolerance?: number) => boolean;

function setIntersectionFn<
    Type extends HitboxType,
    Inst extends HitboxMapping[Type] = HitboxMapping[Type]
>(
    // sfinae-style blocker
    // just like sfinae, it leads to horrible error messages lol
    // try to offset this by making the second parameter not match the other overload's
    // leads to worse perf but this is setup code so it's fine
    hitboxType: IsUnion<Type> extends true ? never : Type,
    checkFn: CollisionFn<Inst, Inst>,
    intersectionFn: IntersectionFn<Inst, Inst>,
    containFn: ContainsFn<Inst, Inst>
): void;
function setIntersectionFn<
    A extends HitboxType,
    B extends HitboxType,
    AInst extends HitboxMapping[A] = HitboxMapping[A],
    BInst extends HitboxMapping[B] = HitboxMapping[B]
>(
    // another sfinae blocker
    hitboxTypeA: AreSame<AInst, BInst> extends true ? never : A,
    hitboxTypeB: B,
    checkFn: CollisionFn<AInst, BInst>,
    intersectionFn: IntersectionFn<AInst, BInst>,
    containFn: ContainsFn<AInst, BInst>,
    containFnReverse: ContainsFn<BInst, AInst>
): void;
function setIntersectionFn<
    A extends HitboxType,
    B extends HitboxType,
    AInst extends HitboxMapping[A] = HitboxMapping[A],
    BInst extends HitboxMapping[B] = HitboxMapping[B]
>(
    hitboxTypeA: A,
    arg1: B | CollisionFn<AInst, BInst>,
    arg2: CollisionFn<AInst, BInst> | IntersectionFn<AInst, BInst>,
    arg3: IntersectionFn<AInst, BInst> | ContainsFn<AInst, BInst>,
    arg4?: ContainsFn<AInst, BInst>,
    arg5?: ContainsFn<BInst, AInst>
): void {
    const [
        typeA,
        typeB,
        checkFn,
        intersectionFn,
        containFn,
        containFnReverse
    ] = typeof arg1 === "number"
        ? [
            hitboxTypeA,
            arg1,
            arg2 as CollisionFn<AInst, BInst>,
            arg3 as IntersectionFn<AInst, BInst>,
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            arg4!,
            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
            arg5!
        ]
        : [
            hitboxTypeA,
            hitboxTypeA,
            arg1,
            arg2 as IntersectionFn<AInst, BInst>,
            arg3 as ContainsFn<AInst, BInst>,
            arg3 as unknown as ContainsFn<BInst, AInst>
        ];

    const setFunction = (
        typeA: HitboxType,
        typeB: HitboxType,
        reverse: boolean
    ): void => {
        intersectionFunctions[typeA] ??= [];
        intersectionFunctions[typeA][typeB] = {
            checkFn: checkFn as (a: Hitbox, B: Hitbox) => boolean,
            intersectionFn: intersectionFn as (a: Hitbox, B: Hitbox) => CollisionResponse,
            containFn: ((reverse ? containFnReverse : undefined) ?? containFn) as (a: Hitbox, b: Hitbox) => boolean,
            reverse
        };
    };
    setFunction(typeA, typeB, false);

    if (typeA !== typeB) {
        setFunction(typeB, typeA, true);
    }
}

setIntersectionFn(
    HitboxType.Circle,
    (a, b) => {
        return Collision.circleCollision(a.position, a.radius, b.position, b.radius);
    },
    (a, b) => {
        return Collision.circleCircleIntersection(a.position, a.radius, b.position, b.radius);
    },
    (a, b, t) => {
        return Collision.circleContainsCircle(a.position, a.radius, b.position, b.radius, t);
    }
);

setIntersectionFn(
    HitboxType.Circle,
    HitboxType.Rect,
    (a, b) => {
        return Collision.rectangleCollision(b.min, b.max, a.position, a.radius);
    },
    (a, b) => {
        return Collision.rectCircleIntersection(b.min, b.max, a.position, a.radius);
    },
    (a, b, t) => {
        return Collision.circleContainsRect(a.position, a.radius, b.min, b.max, t);
    },
    (a, b, t) => {
        return Collision.rectContainsCircle(a.min, a.max, b.position, b.radius, t);
    }
);

setIntersectionFn(
    HitboxType.Circle,
    HitboxType.Polygon,
    (a, b) => {
        const rect = a.toRectangle();
        if (!Collision.rectRectCollision(rect.min, rect.max, b.bounds.min, b.bounds.max)) return false;

        return Collision.circlePolygonCollision(a.position, a.radius, b.points, b.normals);
    },
    (a, b) => {
        const rect = a.toRectangle();
        if (!Collision.rectRectCollision(rect.min, rect.max, b.bounds.min, b.bounds.max)) return null;

        return Collision.circlePolygonIntersection(a.position, a.radius, b.center, b.points, b.normals);
    },
    (a, b, t) => {
        return Collision.circleContainsPolygon(a.position, a.radius, b.points, t);
    },
    (a, b, t) => {
        return Collision.polygonContainsCircle(a.points, a.normals, b.position, b.radius, t);
    }
);

setIntersectionFn(
    HitboxType.Rect,
    (a, b) => {
        return Collision.rectRectCollision(a.min, a.max, b.min, b.max);
    },
    (a, b) => {
        return Collision.rectRectIntersection(a.min, a.max, b.min, b.max);
    },
    (a, b, t) => {
        return Collision.rectContainsRect(a.min, a.max, b.min, b.max, t);
    }
);

setIntersectionFn(
    HitboxType.Rect,
    HitboxType.Polygon,
    (a, b) => {
        if (!Collision.rectRectCollision(a.min, a.max, b.bounds.min, b.bounds.max)) return false;

        // just convert the AABB to a polygon for now...
        const poly = a.toPolygon();
        return Collision.polygonPolygonCollision(poly.points, poly.normals, b.points, b.points);
    },
    (a, b) => {
        const poly = a.toPolygon();
        if (!Collision.rectRectCollision(a.min, a.max, b.bounds.min, b.bounds.max)) return null;

        return Collision.polygonPolygonIntersection(poly.points, poly.normals, poly.center, b.points, b.points, b.center);
    },
    (a, b, t) => {
        return Collision.rectContainsPolygon(a.min, a.max, b.points, t);
    },
    () => {
        throw new Error(`'${HitboxType[HitboxType.Polygon]} contains ${HitboxType[HitboxType.Rect]}' is not supported`);
    }
);

setIntersectionFn(
    HitboxType.Polygon,
    (a, b) => {
        if (!Collision.rectRectCollision(a.bounds.min, a.bounds.max, b.bounds.min, b.bounds.max)) return false;

        return Collision.polygonPolygonCollision(a.points, a.normals, b.points, b.points);
    },
    (a, b) => {
        if (!Collision.rectRectCollision(a.bounds.min, a.bounds.max, b.bounds.min, b.bounds.max)) return null;

        return Collision.polygonPolygonIntersection(a.points, a.normals, a.center, b.points, b.points, b.center);
    },
    () => {
        throw new Error(`'${HitboxType[HitboxType.Polygon]} contains ${HitboxType[HitboxType.Polygon]}' is not supported`);
    }
);

export type ShapeHitbox = CircleHitbox | RectangleHitbox | PolygonHitbox;

function collidesWith(hitboxA: ShapeHitbox, hitboxB: ShapeHitbox): boolean {
    const collisionFn = intersectionFunctions[hitboxA.type][hitboxB.type];
    if (!collisionFn) {
        throw new Error(`${HitboxType[hitboxA.type]} doesn't support collision detection with ${HitboxType[hitboxB.type]}`);
    }
    return collisionFn.reverse
        ? collisionFn.checkFn(hitboxB, hitboxA)
        : collisionFn.checkFn(hitboxA, hitboxB);
}

function getIntersection(hitboxA: ShapeHitbox, hitboxB: ShapeHitbox): CollisionResponse {
    const collisionFn = intersectionFunctions[hitboxA.type]?.[hitboxB.type];
    if (!collisionFn) {
        throw new Error(`${HitboxType[hitboxA.type]} doesn't support intersection with ${HitboxType[hitboxB.type]}`);
    }

    const response: Mutable<CollisionResponse> = collisionFn.reverse
        ? collisionFn.intersectionFn(hitboxB, hitboxA)
        : collisionFn.intersectionFn(hitboxA, hitboxB);
    if (response !== null && collisionFn.reverse) {
        Vec.scaleInPlace(response.dir, -1);
    }
    return response;
}

function contains(hitboxA: ShapeHitbox, hitboxB: ShapeHitbox, tolerance = 0): boolean {
    const collisionFn = intersectionFunctions[hitboxA.type][hitboxB.type];
    if (!collisionFn) {
        throw new Error(`${HitboxType[hitboxA.type]} doesn't support containment check with ${HitboxType[hitboxB.type]}`);
    }
    return collisionFn.containFn(hitboxA, hitboxB, tolerance);
}

export abstract class BaseHitbox<T extends HitboxType = HitboxType> implements DeepCloneable<HitboxMapping[T]>, Cloneable<HitboxMapping[T]> {
    abstract type: HitboxType;

    /**
     * Checks if this {@link Hitbox} collides with another one
     * @param that The other {@link Hitbox}
     * @return `true` if both {@link Hitbox}es collide
     */
    collidesWith(this: Hitbox, that: Hitbox): boolean {
        if (that.type === HitboxType.Group) {
            if (this.type === HitboxType.Group) {
                // check for the group hitbox AABB first as an optimization
                if (!collidesWith(this.bounds, that.bounds)) return false;

                for (const hitboxA of this.hitboxes) {
                    for (const hitboxB of that.hitboxes) {
                        if (collidesWith(hitboxA, hitboxB)) return true;
                    }
                }
            } else {
                if (!collidesWith(this, that.bounds)) return false;

                for (const hitbox of that.hitboxes) {
                    if (collidesWith(this, hitbox)) return true;
                }
            }
            return false;
        } else if (this.type === HitboxType.Group) {
            if (!collidesWith(this.bounds, that)) return false;
            for (const hitbox of this.hitboxes) {
                if (collidesWith(hitbox, that)) return true;
            }
            return false;
        }

        return collidesWith(this, that);
    }

    /**
     * Returns whether this {@link Hitbox} contains another.
     * @param that The other {@link Hitbox}
     * @param tolerance Allowed tolerance. Defaults to 0
     * @returns `true` if both {@link Hitbox}es collide
     */
    contains(this: Hitbox, that: Hitbox, tolerance = 0): boolean {
        if (this.type === HitboxType.Group) {
            this.throwUnknownSubclassError(that);
        }

        if (that.type === HitboxType.Group) {
            return that.hitboxes.every(h => this.contains(h));
        }

        return contains(this, that, tolerance);
    }

    abstract toJSON(): HitboxJSONMapping[T];

    static fromJSON<T extends HitboxType>(data: HitboxJSONMapping[T]): HitboxMapping[T];
    static fromJSON(data: HitboxJSON): Hitbox {
        switch (data.type) {
            case HitboxType.Circle:
                return new CircleHitbox(data.radius, data.position);
            case HitboxType.Rect:
                return new RectangleHitbox(data.min, data.max);
            case HitboxType.Group:
                return new GroupHitbox(
                    ...data.hitboxes.map(d => BaseHitbox.fromJSON<HitboxType.Circle | HitboxType.Rect | HitboxType.Polygon>(d))
                );
            case HitboxType.Polygon:
                return new PolygonHitbox(data.points);
        }
    }

    /**
     * Resolve collision between {@link Hitbox}es.
     * @param that The other {@link Hitbox}
     */
    abstract resolveCollision(that: Hitbox): void;

    /**
     * Get the distance from this {@link Hitbox} from another {@link Hitbox}.
     * @param that The other {@link Hitbox}
     * @return A {@link CollisionRecord} with the distance and if both {@link Hitbox}es collide
     */
    abstract distanceTo(that: Hitbox): CollisionRecord;

    /**
     * Clone this {@link Hitbox}.
     * @return a new {@link Hitbox} cloned from this one
     */
    abstract clone(deep?: boolean): HitboxMapping[T];

    [cloneSymbol](): HitboxMapping[T] { return this.clone(false); }

    [cloneDeepSymbol](): HitboxMapping[T] { return this.clone(true); }

    /**
     * Transform this {@link Hitbox} and returns a new {@link Hitbox}.
     *
     * NOTE: This doesn't change the initial {@link Hitbox}
     * @param position The position to transform the {@link Hitbox} by
     * @param scale The scale to transform the {@link Hitbox}
     * @param orientation The orientation to transform the {@link Hitbox}
     * @return A new {@link Hitbox} transformed by the parameters
     */
    abstract transform(position: Vector, scale?: number, orientation?: Orientation): Hitbox;

    /**
     * Scale this {@link Hitbox}.
     *
     * NOTE: This doesn't change the initial {@link Hitbox}
     * @param scale The scale
     */
    abstract scale(scale: number): HitboxMapping[T];

    /**
     * Checks if this {@link Hitbox} collides with another one
     * @param that The other {@link Hitbox}
     * @return An array of intersection responses, only has more than 1 item for {@link GroupHitbox}
     */
    getIntersection(this: ShapeHitbox, that: Hitbox): CollisionResponse {
        if (that.type === HitboxType.Group) {
            let intersection: CollisionResponse = null;
            for (const hitbox of that.hitboxes) {
                const hit = getIntersection(this, hitbox);
                if (intersection === null) {
                    intersection = hit;
                } else if (hit !== null && intersection.pen < hit.pen) {
                    intersection = hit;
                }
            }
            return intersection;
        } else {
            return getIntersection(this, that);
        }
    }

    /**
     * Check if a line intersects with this {@link Hitbox}.
     * @param a the start point of the line
     * @param b the end point of the line
     * @return An intersection response containing the intersection position and normal
     */
    abstract intersectsLine(a: Vector, b: Vector): IntersectionResponse;

    /**
     * Get a random position inside this {@link Hitbox}.
     * @return A Vector of a random position inside this {@link Hitbox}
     */
    abstract randomPoint(): Vector;

    abstract toRectangle(): RectangleHitbox;

    abstract isPointInside(point: Vector): boolean;

    abstract getCenter(): Vector;

    protected throwUnknownSubclassError(that: Hitbox): never {
        throw new Error(`Hitbox type ${HitboxType[this.type]} doesn't support this operation with hitbox type ${HitboxType[that.type]}`);
    }
}

export class CircleHitbox extends BaseHitbox<HitboxType.Circle> {
    override readonly type = HitboxType.Circle;

    position: Vector;
    radius: number;

    static simple(radius: number, center?: Vector): HitboxJSONMapping[HitboxType.Circle] {
        return {
            type: HitboxType.Circle,
            radius,
            position: center ?? Vec.create(0, 0)
        };
    }

    constructor(radius: number, position?: Vector) {
        super();

        this.position = position ?? Vec.create(0, 0);
        this.radius = radius;
    }

    override toJSON(): HitboxJSONMapping[HitboxType.Circle] {
        return {
            type: this.type,
            radius: this.radius,
            position: Vec.clone(this.position)
        };
    }

    override resolveCollision(that: Hitbox): void {
        switch (that.type) {
            case HitboxType.Circle: {
                const collision = Collision.circleCircleIntersection(
                    this.position,
                    this.radius,
                    that.position,
                    that.radius
                );

                if (collision) {
                    this.position = Vec.sub(this.position, Vec.scale(collision.dir, collision.pen));
                }
                break;
            }
            case HitboxType.Rect: {
                const collision = Collision.rectCircleIntersection(
                    that.min,
                    that.max,
                    this.position,
                    this.radius
                );
                if (collision) {
                    this.position = Vec.sub(this.position, Vec.scale(collision.dir, collision.pen));
                }
                break;
            }
            case HitboxType.Group: {
                for (const hitbox of that.hitboxes) {
                    if (this.collidesWith(hitbox)) {
                        this.resolveCollision(hitbox);
                    }
                }
                break;
            }
            case HitboxType.Polygon: {
                const collision = Collision.circlePolygonIntersection(
                    this.position,
                    this.radius,
                    that.center,
                    that.points,
                    that.normals,
                    that.center
                );
                if (collision) {
                    this.position = Vec.sub(this.position, Vec.scale(collision.dir, collision.pen));
                }
                break;
            }
            default: {
                this.throwUnknownSubclassError(that);
            }
        }
    }

    override distanceTo(that: Hitbox): CollisionRecord {
        switch (that.type) {
            case HitboxType.Circle:
                return Collision.distanceBetweenCircles(that.position, that.radius, this.position, this.radius);
            case HitboxType.Rect:
                return Collision.distanceBetweenRectangleCircle(that.min, that.max, this.position, this.radius);
            default:
                this.throwUnknownSubclassError(that);
        }
    }

    override clone(deep = true): CircleHitbox {
        return new CircleHitbox(this.radius, deep ? Vec.clone(this.position) : this.position);
    }

    override transform(position: Vector, scale = 1, orientation = 0 as Orientation): CircleHitbox {
        return new CircleHitbox(this.radius * scale, Vec.addAdjust(position, this.position, orientation));
    }

    override scale(scale: number): CircleHitbox {
        return new CircleHitbox(this.radius * scale, Vec.clone(this.position));
    }

    override intersectsLine(a: Vector, b: Vector): IntersectionResponse {
        return Collision.lineIntersectsCircle(a, b, this.position, this.radius);
    }

    override randomPoint(): Vector {
        return randomPointInsideCircle(this.position, this.radius);
    }

    override toRectangle(): RectangleHitbox {
        return new RectangleHitbox(Vec.create(this.position.x - this.radius, this.position.y - this.radius), Vec.create(this.position.x + this.radius, this.position.y + this.radius));
    }

    override isPointInside(point: Vector): boolean {
        return Geometry.distance(point, this.position) < this.radius;
    }

    override getCenter(): Vector {
        return this.position;
    }
}

export class RectangleHitbox extends BaseHitbox<HitboxType.Rect> {
    override readonly type = HitboxType.Rect;

    min: Vector;
    max: Vector;

    static fromLine(a: Vector, b: Vector): RectangleHitbox {
        return new RectangleHitbox(
            Vec.create(
                Numeric.min(a.x, b.x),
                Numeric.min(a.y, b.y)
            ),
            Vec.create(
                Numeric.max(a.x, b.x),
                Numeric.max(a.y, b.y)
            )
        );
    }

    static fromRect(width: number, height: number, center = Vec.create(0, 0)): RectangleHitbox {
        const size = Vec.create(width / 2, height / 2);

        return new RectangleHitbox(
            Vec.sub(center, size),
            Vec.add(center, size)
        );
    }

    static simple(width: number, height: number, center = Vec.create(0, 0)): HitboxJSONMapping[HitboxType.Rect] {
        const size = Vec.create(width / 2, height / 2);

        return {
            type: HitboxType.Rect,
            min: Vec.sub(center, size),
            max: Vec.add(center, size)
        };
    }

    constructor(min: Vector, max: Vector) {
        super();

        this.min = min;
        this.max = max;
    }

    override toJSON(): HitboxJSONMapping[HitboxType.Rect] {
        return {
            type: this.type,
            min: Vec.clone(this.min),
            max: Vec.clone(this.max)
        };
    }

    override resolveCollision(that: Hitbox): void {
        switch (that.type) {
            case HitboxType.Circle: {
                const collision = Collision.rectCircleIntersection(this.min, this.max, that.position, that.radius);
                if (collision) {
                    const rect = this.transform(Vec.scale(collision.dir, -collision.pen));
                    this.min = rect.min;
                    this.max = rect.max;
                }
                break;
            }
            case HitboxType.Rect: {
                const collision = Collision.rectRectIntersection(this.min, this.max, that.min, that.max);
                if (collision) {
                    const rect = this.transform(Vec.scale(collision.dir, -collision.pen));
                    this.min = rect.min;
                    this.max = rect.max;
                }
                break;
            }
            case HitboxType.Group: {
                for (const hitbox of that.hitboxes) {
                    if (this.collidesWith(hitbox)) this.resolveCollision(hitbox);
                }
                break;
            }
            default:
                this.throwUnknownSubclassError(that);
        }
    }

    override distanceTo(that: Hitbox): CollisionRecord {
        switch (that.type) {
            case HitboxType.Circle:
                return Collision.distanceBetweenRectangleCircle(this.min, this.max, that.position, that.radius);
            case HitboxType.Rect:
                return Collision.distanceBetweenRectangles(that.min, that.max, this.min, this.max);
        }
        this.throwUnknownSubclassError(that);
    }

    override clone(deep = true): RectangleHitbox {
        return new RectangleHitbox(
            deep ? Vec.clone(this.min) : this.min,
            deep ? Vec.clone(this.max) : this.max
        );
    }

    override transform(position: Vector, scale = 1, orientation = 0 as Orientation): RectangleHitbox {
        const rect = Geometry.transformRectangle(position, this.min, this.max, scale, orientation);

        return new RectangleHitbox(rect.min, rect.max);
    }

    override scale(scale: number): RectangleHitbox {
        const centerX = (this.min.x + this.max.x) / 2;
        const centerY = (this.min.y + this.max.y) / 2;

        return new RectangleHitbox(
            Vec.create(
                (this.min.x - centerX) * scale + centerX,
                (this.min.y - centerY) * scale + centerY
            ),
            Vec.create(
                (this.max.x - centerX) * scale + centerX,
                (this.max.y - centerY) * scale + centerY
            )
        );
    }

    override intersectsLine(a: Vector, b: Vector): IntersectionResponse {
        return Collision.lineIntersectsRect(a, b, this.min, this.max);
    }

    override randomPoint(): Vector {
        return {
            x: randomFloat(this.min.x, this.max.x),
            y: randomFloat(this.min.y, this.max.y)
        };
    }

    override toRectangle(): RectangleHitbox {
        return this.clone();
    }

    vertices(): Vector[] {
        const { min, max } = this;
        return [
            Vec.create(min.x, min.y),
            Vec.create(max.x, min.y),
            Vec.create(max.x, max.y),
            Vec.create(min.x, max.y)
        ];
    }

    toPolygon(): PolygonHitbox {
        return new PolygonHitbox(this.vertices());
    }

    override isPointInside(point: Vector): boolean {
        return point.x > this.min.x && point.y > this.min.y && point.x < this.max.x && point.y < this.max.y;
    }

    override getCenter(): Vector {
        return {
            x: this.min.x + ((this.max.x - this.min.x) / 2),
            y: this.min.y + ((this.max.y - this.min.y) / 2)
        };
    }

    isFullyWithin(that: RectangleHitbox): boolean {
        return (
            that.min.x <= this.min.x
            && that.min.y <= this.min.y
            && that.max.x >= this.max.x
            && that.max.y >= this.max.y
        );
    }

    getSide(position: Vector): Orientation | -1 {
        const { min, max } = this;
        if (position.x > min.x && position.x < max.x) {
            if (position.y < min.y) return 0;
            else if (position.y > max.y) return 2;
        } else if (position.y > min.y && position.y < max.y) {
            if (position.x > max.x) return 3;
            else if (position.x < min.x) return 1;
        }
        return -1;
    }
}

export type GroupHitboxChildren = CircleHitbox | RectangleHitbox | PolygonHitbox;
export class GroupHitbox<GroupType extends GroupHitboxChildren[] = GroupHitboxChildren[]> extends BaseHitbox<HitboxType.Group> {
    override readonly type = HitboxType.Group;

    position = Vec.create(0, 0);
    hitboxes: GroupType;

    /**
     * !!!NOTE: IF YOU UPDATE ANY HITBOX INSIDE {@link GroupHitbox.hitboxes}
     * YOU MUST CALL `{@link GroupHitbox.updateBounds} TO RECALCULATE THIS!
     */
    bounds: RectangleHitbox;

    static simple<ChildType extends readonly GroupHitboxChildren[] = readonly GroupHitboxChildren[]>(...hitboxes: ChildType): HitboxJSONMapping[HitboxType.Group] {
        return {
            type: HitboxType.Group,
            hitboxes: hitboxes.map(h => h.toJSON())
        };
    }

    constructor(...hitboxes: GroupType) {
        super();
        // yes? no? maybe?
        // if (hitboxes.length === 0) throw new class StupidityError extends Error {} ("you're stupid");
        this.hitboxes = hitboxes;

        this.bounds = this.toRectangle();
    }

    updateBounds(): void {
        this.bounds = this.toRectangle();
    }

    override toJSON(): HitboxJSONMapping[HitboxType.Group] {
        return {
            type: HitboxType.Group,
            hitboxes: this.hitboxes.map(hitbox => hitbox.toJSON())
        };
    }

    override resolveCollision(that: Hitbox): void {
        that.resolveCollision(this);
    }

    override distanceTo(that: CircleHitbox | RectangleHitbox): CollisionRecord {
        let distance = Number.MAX_VALUE;
        let record: CollisionRecord;

        for (const hitbox of this.hitboxes) {
            let newRecord: CollisionRecord;

            switch (hitbox.type) {
                case HitboxType.Circle:
                    switch (that.type) {
                        case HitboxType.Circle:
                            newRecord = Collision.distanceBetweenCircles(that.position, that.radius, hitbox.position, hitbox.radius);
                            break;
                        case HitboxType.Rect:
                            newRecord = Collision.distanceBetweenRectangleCircle(that.min, that.max, hitbox.position, hitbox.radius);
                            break;
                        default:
                            this.throwUnknownSubclassError(that);
                    }
                    break;
                case HitboxType.Rect:
                    switch (that.type) {
                        case HitboxType.Circle:
                            newRecord = Collision.distanceBetweenRectangleCircle(hitbox.min, hitbox.max, that.position, that.radius);
                            break;
                        case HitboxType.Rect:
                            newRecord = Collision.distanceBetweenRectangles(that.min, that.max, hitbox.min, hitbox.max);
                            break;
                        default:
                            this.throwUnknownSubclassError(that);
                    }
                    break;
                default:
                    this.throwUnknownSubclassError(that);
            }

            if (newRecord.distance < distance) {
                record = newRecord;
                distance = newRecord.distance;
            }
        }

        // we pray that this nna is okay (if this.hitboxes is empty, it won't be okay)
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        return record!;
    }

    override clone(deep = true): GroupHitbox {
        return new GroupHitbox(
            ...(
                deep
                    ? this.hitboxes.map(hitbox => hitbox.clone(true))
                    : this.hitboxes
            )
        );
    }

    override transform(position: Vector, scale?: number, orientation?: Orientation): GroupHitbox {
        this.position = position;

        return new GroupHitbox(
            ...this.hitboxes.map(hitbox => hitbox.transform(position, scale, orientation))
        );
    }

    override scale(scale: number): GroupHitbox {
        return new GroupHitbox(...this.hitboxes.map(h => h.scale(scale)));
    }

    override getIntersection(_hitbox: ShapeHitbox): CollisionResponse {
        throw new Error("Get intersection only supports base shapes");
    }

    override intersectsLine(a: Vector, b: Vector): IntersectionResponse {
        const intersections: Array<{ readonly point: Vector, readonly normal: Vector }> = [];

        // get the closest intersection point from the start of the line
        for (const hitbox of this.hitboxes) {
            const intersection = hitbox.intersectsLine(a, b);
            if (intersection) intersections.push(intersection);
        }

        return intersections.sort((c, d) => Geometry.distanceSquared(c.point, a) - Geometry.distanceSquared(d.point, a))[0] ?? null;
    }

    override randomPoint(): Vector {
        return pickRandomInArray(this.hitboxes).randomPoint();
    }

    override toRectangle(): RectangleHitbox {
        const min = Vec.create(Number.MAX_VALUE, Number.MAX_VALUE);
        const max = Vec.create(0, 0);
        for (const hitbox of this.hitboxes) {
            const toRect = hitbox.toRectangle();
            min.x = Numeric.min(min.x, toRect.min.x);
            min.y = Numeric.min(min.y, toRect.min.y);
            max.x = Numeric.max(max.x, toRect.max.x);
            max.y = Numeric.max(max.y, toRect.max.y);
        }

        return new RectangleHitbox(min, max);
    }

    override isPointInside(point: Vector): boolean {
        for (const hitbox of this.hitboxes) {
            if (hitbox.isPointInside(point)) return true;
        }
        return false;
    }

    override getCenter(): Vector {
        return this.toRectangle().getCenter();
    }
}

export class PolygonHitbox extends BaseHitbox<HitboxType.Polygon> {
    override readonly type = HitboxType.Polygon;

    points: Vector[];
    normals: Vector[];
    center: Vector;
    /**
     * !!!NOTE: IF YOU UPDATE ANY HITBOX INSIDE {@link GroupHitbox.hitboxes}
     * YOU MUST CALL `{@link GroupHitbox.updateBounds} TO RECALCULATE THIS!
     */
    bounds: RectangleHitbox;

    static simple(points: Vector[]): HitboxJSONMapping[HitboxType.Polygon] {
        return {
            type: HitboxType.Polygon,
            points
        };
    }

    constructor(points: Vector[]) {
        super();
        const isCCW = Geometry.isTriangleCounterClockWise(
            points[0],
            points[1],
            points[2]
        );
        this.points = isCCW ? [...points] : [...points].reverse();
        this.normals = Geometry.polygonNormals(this.points);
        this.center = Geometry.polygonCenter(this.points);
        this.bounds = this.toRectangle();
    }

    updateBounds(): void {
        this.bounds = this.toRectangle();
    }

    override toJSON(): HitboxJSONMapping[HitboxType.Polygon] {
        return {
            type: this.type,
            points: this.points.map(point => Vec.clone(point))
        };
    }

    override resolveCollision(that: Hitbox): void {
        this.throwUnknownSubclassError(that);
    }

    override distanceTo(that: Hitbox): CollisionRecord {
        this.throwUnknownSubclassError(that);
    }

    override clone(deep = true): PolygonHitbox {
        return new PolygonHitbox(
            deep
                ? this.points.map(v => Vec.clone(v))
                : this.points
        );
    }

    override transform(position: Vector, scale = 1, orientation: Orientation = 0): PolygonHitbox {
        return new PolygonHitbox(
            this.points.map(point => Vec.scale(Vec.addAdjust(position, point, orientation), scale))
        );
    }

    override scale(scale: number): PolygonHitbox {
        return new PolygonHitbox(
            this.points.map(p => Vec.scale(p, scale))
        );
    }

    override intersectsLine(a: Vector, b: Vector): IntersectionResponse {
        return Collision.lineIntersectsPolygon(a, b, this.points);
    }

    override randomPoint(): Vector {
        const rect = this.toRectangle();
        let point: Vector;

        do {
            point = rect.randomPoint();
        } while (!this.isPointInside(point));

        return point;
    }

    override toRectangle(): RectangleHitbox {
        const { min, max } = Geometry.polygonToRectangle(this.points);
        return new RectangleHitbox(min, max);
    }

    override isPointInside(point: Vector): boolean {
        return Collision.pointInsidePolygon(point, this.points);
    }

    override getCenter(): Vector {
        return this.toRectangle().getCenter();
    }
}
