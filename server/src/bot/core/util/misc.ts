/**
 * Because this language doesn't support multiple inheritance, and interfaces have no
 * identifiable bearings at runtime, we use this symbol as a tag and safety measure,
 * both at runtime and compile time. Basically, for a given interface `Foobar`:
 * 1. Define & export a constant symbol with a name of your choice (preferably related to your interface).
 *   This is the *tag*.
 * 2. If your class *directly implements* `Foobar`, then add this symbol
 * as an a field (as per the interface), and give it any value you want.
 * 3. If you want to test if an object implements `Foobar`, test for this
 * symbol's presence with `in`. If it's there, then you can use `as ContextualQuery` and continue on
 *
 * @example
 * ```ts
 * // 1. define the symbol
 * export const isFoobar: unique symbol = Symbol("foobar");
 * // now the interface
 * export interface Foo {
 *  [isFoobar]: unknown
 *  // anyone using our interface must attach this tag
 *  bar(): void
 * }
 *
 * class Base {}
 *
 * class Derived1 extends Base implements Foo {
 *   // 2. this class implements the interface, so add the tag
 *   [isFoobar] = true; // any value will do
 *   bar(): void {
 *     // some logic…
 *   }
 * }
 *
 * class Derived2 extends Base {}
 *
 * // pretend we have an entire tree of classes. these classes either implement
 * // Foo directly, through their parent, or not at all
 *
 * function query(base: Base): boolean {
 *   // 3. you can either test for the symbol directly…
 *   if (isFoobar in base) {
 *     // base implements Foo, thus we can do this:
 *     const cq = base as unknown as Foo;
 *     // and use the methods we wish
 *     cq.bar();
 *   } else {
 *     // handle other non-Foo subclasses
 *   }
 *
 *   // …or call this function to make it cleaner
 *   const cq = dynamicCast(isFoobar)<Foo>(base);
 *   if (cq !== undefined) {
 *     // use Foo methods
 *     cq.bar();
 *   } else {
 *     // tag not present -> not a Foo
 *   }
 * }
 * ```
 */
export const dynamicCast = <const Sym extends symbol>(symbol: Sym) => <T extends symbol extends Sym ? object : Record<Sym, unknown>>(value: object): T | undefined => {
    if (symbol in value) {
        return value as T;
    }
};
