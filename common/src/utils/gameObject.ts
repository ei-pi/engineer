import { ObjectCategory, type Layer } from "../constants";
import type { BuildingDefinition } from "../definitions/buildings";
import type { DecalDefinition } from "../definitions/decals";
import type { MeleeDefinition } from "../definitions/items/melees";
import type { ThrowableDefinition } from "../definitions/items/throwables";
import type { LootDefinition, WeaponDefinition } from "../definitions/loots";
import type { ObstacleDefinition } from "../definitions/obstacles";
import type { SyncedParticleDefinition } from "../definitions/syncedParticles";
import type { TFBuildingDefinition } from "../definitions/tf/tfBuildings";
import type { Orientation } from "../typings";
import type { CircleHitbox, Hitbox } from "./hitbox";
import type { AbstractConstructor, Constructor, PredicateFor } from "./misc";
import type { TFTeamObj } from "./tfTeam";
import type { Vector } from "./vector";

export type BaseGameObject = InstanceType<ReturnType<typeof makeGameObjectTemplate>>;

// a simpler version of PredicateFor that typescript seems to digest better when used as a class
type LoosePredicateFor<Cat extends ObjectCategory = ObjectCategory> = { readonly type: Cat } & {
    // if Cat === ObjectCategory, then they should all be boolean; if not, narrow as appropriate
    // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
    readonly [K in (keyof typeof ObjectCategory & string) as `is${K}`]: ObjectCategory extends Cat
        ? boolean
        : (typeof ObjectCategory)[K] extends Cat
            ? true
            : false
};

type PredicateForCat<Cat extends ObjectCategory = ObjectCategory> = { readonly type: Cat } & PredicateFor<typeof ObjectCategory, Cat>;

/**
 * For each object category, we define here properties that both the server and client
 * classes have in common. Helps with portability for code in `common` such as bullets
 * and packets
 *
 * Note that this serves as an interop easer—it is not meant to
 * be exhaustive.
 */
export type CommonObjectMapping = {
    [K in ObjectCategory]: PredicateForCat<K> & {
        position: Vector
        rotation: number
        dead: boolean
        layer: Layer
        id: number
        hitbox?: Hitbox
        damageable?: boolean
        _gridQueryId: number
    }
} & {
    [ObjectCategory.Player]: {
        readonly hitbox: CircleHitbox
        readonly tfTeam: TFTeamObj
        readonly activeItemDefinition: WeaponDefinition
        readonly backEquippedMelee?: MeleeDefinition
        readonly sizeMod: number
        readonly teamID?: number
    }
    [ObjectCategory.Obstacle]: {
        readonly definition: ObstacleDefinition
        readonly hitbox: Hitbox
    }
    [ObjectCategory.DeathMarker]: object
    [ObjectCategory.Loot]: {
        readonly definition: LootDefinition
    }
    [ObjectCategory.Building]: {
        readonly definition: BuildingDefinition
        orientation: Orientation
        readonly hitbox?: Hitbox
    }
    [ObjectCategory.Decal]: {
        readonly definition: DecalDefinition
    }
    [ObjectCategory.Parachute]: object
    [ObjectCategory.Projectile]: {
        readonly definition: ThrowableDefinition
        readonly hitbox: Hitbox
    }
    [ObjectCategory.SyncedParticle]: {
        readonly definition: SyncedParticleDefinition
    }
    [ObjectCategory.TFBuilding]: {
        readonly definition: TFBuildingDefinition
        readonly tfTeam: TFTeamObj
    }
};

/**
 * Common interface by which all game object derivatives—whether they be on server or client—abide by
 */
export type CommonGameObject = CommonObjectMapping[ObjectCategory];

// lol you're so funny eslint
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export const makeGameObjectTemplate = () => {
    type RealType<Cat extends ObjectCategory = ObjectCategory> = typeof GameObjectBase<Cat> & AbstractConstructor<LoosePredicateFor<Cat>>;

    const gameObjectTypes = Object.keys(ObjectCategory).filter(v => Number.isNaN(parseInt(v)));

    abstract class GameObjectBase<Cat extends ObjectCategory = ObjectCategory> {
        abstract readonly type: Cat;
        _gridQueryId = -1;
        private static readonly _subclasses: { [K in ObjectCategory]?: Constructor<GameObjectBase<K> & PredicateForCat<K>> } = {};

        protected constructor() {
            if (
                !Object.values(GameObjectBase._subclasses).some(cls => new.target.prototype instanceof cls)
            ) {
                throw new Error(`Illegal subclass of BaseGameObject '${new.target.name}'; subclasses must be obtained by calling BaseGameObject.derive, or must be a subclass thereof`);
            }
        }

        static derive<
            This extends AbstractConstructor,
            Cat extends ObjectCategory = ObjectCategory
        >(this: This, category: Cat): new (...args: ConstructorParameters<This>) => InstanceType<This> & PredicateForCat<Cat> {
            const categoryName = ObjectCategory[category];
            if (category in GameObjectBase._subclasses) {
                throw new Error(`Subclass for category '${categoryName}' already registered`);
            }

            // @ts-expect-error i don't know
            return GameObjectBase._subclasses[category] = class extends (this as RealType<Cat>) {
                override readonly type = category;

                constructor(...args: ConstructorParameters<This>) {
                    // @ts-expect-error this has type This (no way)
                    super(...args);

                    for (const type of gameObjectTypes) {
                        // @ts-expect-error it's easier this way lol
                        this[`is${type}`] = type === categoryName;
                    }
                }
            };
        }
    }

    return GameObjectBase as RealType;
};
