import type { RectangleHitbox } from "@common/utils/hitbox";
import { Numeric } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";
import { ASSERT } from "../utils/debug";

export class Extent {
    /**
     * Creates a new `Extent`
     * @param lo The extent's minimum, defaults to the origin
     * @param hi The extent's maximum, defaults to the origin
     */
    constructor(
        /**
         * The extent's 'minimum' point. In this case, the 'minimum' is just the
         * vector having all the smallest components
         */
        public lo = Vec.create(0, 0),
        /**
         * The extent's 'maximum' point. In this case, the 'minimum' is just the
         * vector having all the largest components
         */
        public hi = Vec.create(0, 0)
    ) {}

    destroy(): void {
        // @ts-expect-error destructor
        this.lo = undefined;
        // @ts-expect-error destructor
        this.hi = undefined;
    }

    /**
     * Initializes this bounding box's extremums to match a given entity's
     * @param entity The entity in question that this box should encompass
     */
    init(entity?: RectangleHitbox): void {
        if (entity === undefined) {
            this.lo = Vec.create(0, 0);
            this.hi = Vec.create(0, 0);
        } else {
            const { min, max } = entity;
            this.lo = min;
            this.hi = max;
        }
    }

    /**
     * This box's span along the x-axis
     */
    sizeX(): number {
        return this.hi.x - this.lo.x;
    }

    /**
     * This box's span along the y-axis
     */
    sizeY(): number {
        return this.hi.y - this.lo.y;
    }

    /**
     * This extent's area on the xy place (in other words, the area
     * of its 'shadow' on the xy-plane, the `sizeZ` has no effect on it)
     */
    area(): number {
        return this.sizeX() * this.sizeY();
    }

    /**
     * Adjust this extent's extremums such that `vector` is minimally
     * contained (which is to say, grow it by the smallest possible amount—if at all—in order to contain `point`)
     * @param target The point or box that this box should adjust itself in order to contain
     */
    encompass(target: Vector | Extent): void {
        if (target instanceof Extent) {
            this.encompass(target.lo);
            this.encompass(target.hi);
            return;
        }

        this.lo.x = Numeric.min(this.lo.x, target.x);
        this.hi.x = Numeric.max(this.hi.x, target.x);
        this.lo.y = Numeric.min(this.lo.y, target.y);
        this.hi.y = Numeric.max(this.hi.y, target.y);
    }

    /**
     * Tests whether this extent contains the given point
     * @param pos The point to test for
     * @returns `true` iff the given point is within this box's area (or on its border/surface)
     */
    contains(pos: Vector): boolean {
        const { lo, hi } = this;

        return lo.x <= pos.x && pos.x <= hi.x
            && lo.y <= pos.y && pos.y <= hi.y;
    }

    /**
     * Tests whether this extent overlaps another extent
     * @param other The other extent
     * @returns `true` iff the two extents overlap. Note that if
     * two extents share a border/surface, they're considered to 'overlap'
     */
    isOverlapping(other: Extent): boolean {
        return this.lo.x <= other.hi.x && this.hi.x >= other.lo.x
            && this.lo.y <= other.hi.y && this.hi.y >= other.lo.y;
    }

    /**
     * Tests whether this extent completely encompasses another
     * @param other     The other extent to check
     * @param tolerance A padding applied to `other`'s bounds, such that if `other` sticks
     *                  out of `this` by up to `padding` in a cardinal direction (up, down,
     *                  left, right), it is still considered 'encompassed'. `0` by default
     */
    isEncompassing(other: Extent, tolerance = 0): boolean {
        DEBUG: ASSERT(tolerance >= 0, `isEncompassing: invalid negative tolerance '${tolerance}'`);
        return this.lo.x <= other.lo.x + tolerance && this.hi.x >= other.hi.x - tolerance
            && this.lo.y <= other.lo.y + tolerance && this.hi.y >= other.hi.y - tolerance;
    }
}
