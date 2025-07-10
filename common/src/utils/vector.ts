import type { Orientation } from "../typings";
import { Numeric } from "./math";

/**
 * An interface to represent a 2D vector. The x and y values are coordinates in a 2D space
 */
export interface Vector {
    x: number
    y: number
}

export const Vec = Object.freeze({
    /**
     * Creates a new `Vector`
     * @param x The horizontal (x-axis) coordinate
     * @param y The vertical (y-axis) coordinate
     * @returns A new `Vector` object with the provided x and y coordinates
     */
    create(x: number, y: number): Vector {
        return { x, y };
    },
    /**
     * Adds two `Vector`s together
     * @param a The first `Vector`
     * @param b The second `Vector`
     * @returns A new `Vector` resulting from the addition of vectors `a` and `b`
     */
    add(a: Vector, b: Vector): Vector {
        return this.create(a.x + b.x, a.y + b.y);
    },
    /**
     * Adds two `Vector`s together, writing the result into the first
     *
     * `Vector& Vector::operator+=(const Vector&)`
     * @param a The first `Vector`. Written to
     * @param b The second `Vector`. Not modified
     * @returns `a`
     */
    addInPlace(a: Vector, b: Vector): Vector {
        a.x += b.x;
        a.y += b.y;
        return a;
    },
    /**
     * Adds two `Vector`s together, writing the result into a
     * 'destination' vector
     *
     * `ADD dst, a, b`
     * @param dst The `Vector` to write the result to.
     * @param a The first `Vector`. Not modified
     * @param b The second `Vector`. Not modified
     * @returns `dst`
     */
    addInto(dst: Vector, a: Vector, b: Vector): Vector {
        dst.x = a.x - b.x;
        dst.y = a.y - b.y;
        return dst;
    },
    /**
     * Adds two vectors together
     * @param a The first `Vector`
     * @param x The x-coordinate of the second vector
     * @param y The y-coordinate of the second vector
     * @returns A new `Vector` resulting from the addition of `a`, and `x` and `y`
     */
    addComponent(a: Vector, x: number, y: number): Vector {
        return this.create(a.x + x, a.y + y);
    },
    /**
     * Subtracts one `Vector` from another
     * @param a The `Vector` to be subtracted from
     * @param b The `Vector` to subtract
     * @returns A new `Vector` resulting from the subtraction of vector `b` from vector `a`
     */
    sub(a: Vector, b: Vector): Vector {
        return this.create(a.x - b.x, a.y - b.y);
    },
    /**
     * Subtracts one `Vector` from another, writing the result into the first
     *
     * `Vector& Vector::operator-=(const Vector&)`
     * @param a The first `Vector`. Written to
     * @param b The second `Vector`. Not modified
     * @returns `a`
     */
    subInPlace(a: Vector, b: Vector): Vector {
        a.x -= b.x;
        a.y -= b.y;
        return a;
    },
    /**
     * Subtracts one `Vector` from another, writing the result into a
     * 'destination' vector
     *
     * `SUB dst, a, b`
     * @param dst The `Vector` to write the result to.
     * @param a The first `Vector`. Not modified
     * @param b The second `Vector`. Not modified
     * @returns `dst`
     */
    subInto(dst: Vector, a: Vector, b: Vector): Vector {
        dst.x = a.x - b.x;
        dst.y = a.y - b.y;
        return dst;
    },
    /**
     * Subtracts one vector from another
     * @param a The `Vector` to be subtracted from
     * @param x The x-coordinate of the second vector
     * @param y The y-coordinate of the second vector
     * @returns A new `Vector` resulting from the subtraction of `x` and `y` from `b`
     */
    subComponent(a: Vector, x: number, y: number): Vector {
        return this.create(a.x - x, a.y - y);
    },
    /**
     * Multiplies a `Vector` by a scalar
     * @param a The `Vector` to be multiplied
     * @param n The scalar value to multiply the `Vector` by
     * @returns A new `Vector` resulting from the multiplication of vector `a` and scalar `n`
     */
    scale(a: Vector, n: number): Vector {
        return this.create(a.x * n, a.y * n);
    },
    /**
     * Multiplies a `Vector` by a scalar, writing the result into the vector
     *
     * `Vector& Vector::operator*=(double)`
     * @param a The `Vector` to be multiplied. Written to
     * @param n The scalar value to multiply the `Vector` by
     * @returns `a`
     */
    scaleInPlace(a: Vector, n: number): Vector {
        a.x *= n;
        a.y *= n;
        return a;
    },
    /**
     * Multiplies a `Vector` by a scalar, writing the result into
     * a 'destination' vector
     *
     * `MUL dst, a, n`
     * @param dst Destination vector. Written to and returned
     * @param a The `Vector` to be multiplied. Not modified
     * @param n The scalar value to multiply the `Vector` by
     * @returns `dst`
     */
    scaleInto(dst: Vector, a: Vector, n: number): Vector {
        dst.x = a.x * n;
        dst.y = a.y * n;
        return dst;
    },
    /**
     * Clones a `Vector`
     * @param vector The `Vector` to be cloned
     * @returns A new `Vector` with the same components as the input `Vector`
     */
    clone(vector: Vector): Vector {
        return this.create(vector.x, vector.y);
    },
    /**
     * `Vector::operator=(const Vector&)`
     *
     * `void operator=(Vector&, const Vector&)`
     *
     * Copy the data from one instance to another instance.
     */
    copyInto(into: Vector, from: Vector): void {
        into.x = from.x;
        into.y = from.y;
    },
    /**
     * Rotates a `Vector` by a given angle
     * @param vector The `Vector` to be rotated
     * @param angle The angle in radians to rotate the `Vector` by
     * @returns A new `Vector` resulting from the rotation of the input `Vector` by the given angle
     */
    rotate(vector: Vector, angle: number): Vector {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return this.create(vector.x * cos - vector.y * sin, vector.x * sin + vector.y * cos);
    },
    /**
     * Returns the squared length of a `Vector`
     * @param a The `Vector` to be measured
     * @returns The length of the `Vector` `a`, squared
     */
    squaredLength(a: Vector): number {
        return a.x * a.x + a.y * a.y;
    },
    /**
     * Returns the length of a `Vector`
     * @param a The vector to be measured
     * @returns The length of the `Vector` `a`
     */
    length(a: Vector): number {
        return Math.sqrt(Vec.squaredLength(a));
    },
    /**
     * Returns the direction of a given vector in radians
     * @param a The vector whose direction needs to be known
     */
    direction(a: Vector) {
        return Math.atan2(a.y, a.x);
    },
    /**
     * Performs the dot product between two vectors, returning the result. This operation is commutative
     * @param a The first `Vector`
     * @param b The second `Vector`
     * @returns The result of performing the dot product using the component method
     */
    dotProduct(a: Vector, b: Vector): number {
        return a.x * b.x + a.y * b.y;
    },
    /**
     * Performs the cross product between two vectors, returning the result. This operation is anticommutative
     * @param a The first `Vector`
     * @param b The second `Vector`
     * @returns The result of performing the cross product
     */
    crossProduct(a: Vector, b: Vector): number {
        return a.x * b.y - a.y * b.x;
    },
    /**
     * Projects a `Vector` onto another
     * @param projected The `Vector` to be projected
     * @param projectOnto The `Vector` that will be projected onto
     * @returns A new `Vector` parallel to `projectOnto` which is the projection of `projected`
     */
    project(projected: Vector, projectOnto: Vector): Vector {
        return this.scale(projectOnto, this.dotProduct(projected, projectOnto) / this.squaredLength(projectOnto));
    },
    /**
     * Creates a new `Vector` parallel to the original, but whose length is 1
     * @param a The `Vector` to normalize
     * @param fallback A `Vector` to clone and return in case the normalization operation fails
     * @returns A `Vector` whose length is 1 and is parallel to the original vector
     */
    normalizeSafe(a: Vector, fallback?: Vector): Vector {
        fallback ??= this.create(1.0, 0.0);
        const eps = 0.000001;
        const len = Vec.length(a);
        return len > eps
            ? {
                x: a.x / len,
                y: a.y / len
            }
            : Vec.clone(fallback);
    },
    /**
     * Creates a new `Vector` parallel to the original, but whose length is 1
     * @param a The `Vector` to normalize
     * @returns A `Vector` whose length is 1 and is parallel to the original vector
     */
    normalize(a: Vector): Vector {
        const eps = 0.000001;
        const len = Vec.length(a);
        return len > eps
            ? {
                x: a.x / len,
                y: a.y / len
            }
            : Vec.clone(a);
    },
    /**
     * Modify the given vector such that its length is 1
     * @param a The `Vector` to normalize. Modified in-place
     * @returns The length of the original vector
     */
    normalizeInPlace(a: Vector): number {
        const eps = 0.000001;
        const len = Vec.length(a);
        if (len > eps) {
            a.x /= len;
            a.y /= len;
        }
        return len;
    },
    /**
     * Returns the additive inverse of this vector; in other words, a `Vector` that, when added to this one, gives the zero vector
     * @param a The `Vector` to invert
     * @returns A `Vector` whose components are -1 multiplied by the corresponding component in the original `Vector`
     */
    invert(a: Vector): Vector {
        return this.create(-a.x, -a.y);
    },
    /**
     * Tests whether two `Vectors` are equal, within a certain tolerance
     * @param a The first `Vector`
     * @param b The second `Vector`
     * @param epsilon The largest difference in any component that will be accepted as being "equal"
     * @returns Whether or not the two vectors are considered equal with the given epsilon
     */
    equals(a: Vector, b: Vector, epsilon = 0.001): boolean {
        return Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon;
    },
    /**
     * Returns the angle between two vectors
     * @param a The first vector
     * @param b The second vector
     */
    angleBetweenVectors(a: Vector, b: Vector): number {
        return Math.acos((a.x * b.x + a.y * b.y) / Math.sqrt(Vec.length(a) * Vec.length(b)));
    },
    /**
     * Interpolate between two `Vector`s
     * @param start The start `Vector`
     * @param end The end `Vector`
     * @param interpFactor The interpolation factor ranging from 0 to 1
     * @param out Vector to write to. If given, the result is written to it, and it's returned. If
     *            `undefined`, a new vector is created, and that is returned
     */
    lerp(start: Vector, end: Vector, interpFactor: number, out?: Vector): Vector {
        out ??= Vec.create(0, 0);
        out.x = Numeric.lerp(start.x, end.x, interpFactor);
        out.y = Numeric.lerp(start.y, end.y, interpFactor);
        return out;
    },
    /**
     * Takes a polar representation of a vector and converts it into a cartesian one
     * @param angle The vector's angle in radians
     * @param magnitude The vector's length. Defaults to 1
     * @returns A new vector whose length is `magnitude` and whose direction is `angle`
     */
    fromPolar(angle: number, magnitude = 1): Vector {
        return {
            x: Math.cos(angle) * magnitude,
            y: Math.sin(angle) * magnitude
        };
    },
    /**
     * Add a `Vector` to another one and rotate it by the given orientation
     * @param position1 The initial `Vector`
     * @param position2 The `Vector` to add to the first one
     * @param orientation The orientation to rotate the second vector by
     * @return A new `Vector`
     */
    addAdjust(position1: Vector, position2: Vector, orientation: Orientation): Vector {
        if (orientation === 0) return Vec.add(position1, position2);
        let xOffset: number, yOffset: number;
        switch (orientation) {
            case 1:
                // noinspection JSSuspiciousNameCombination
                xOffset = position2.y;
                yOffset = -position2.x;
                break;
            case 2:
                xOffset = -position2.x;
                yOffset = -position2.y;
                break;
            case 3:
                xOffset = -position2.y;
                // noinspection JSSuspiciousNameCombination
                yOffset = position2.x;
                break;
        }
        return Vec.add(position1, Vec.create(xOffset, yOffset));
    }
});
