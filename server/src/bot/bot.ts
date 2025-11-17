import { type Layer, InputActions, Layers } from "@common/constants";
import type { EmoteDefinition } from "@common/definitions/emotes";
import type { HealingItemDefinition } from "@common/definitions/items/healingItems";
import type { MeleeDefinition } from "@common/definitions/items/melees";
import type { ScopeDefinition } from "@common/definitions/items/scopes";
import type { PlayerPing } from "@common/definitions/mapPings";
import { type TFBuildingDefinition } from "@common/definitions/tf/tfBuildings";
import { TFBuildingType, TFSentryConstants, TFSentryState } from "@common/definitions/tf/tfConstants";
import { tfSentryBulletWrangled } from "@common/definitions/tf/tfEntities";
import { type InputAction, type InputData, InputPacket } from "@common/packets/inputPacket";
import { doesHitLine } from "@common/utils/gameHelpers";
import { Angle, Geometry, Numeric } from "@common/utils/math";
import type { Mutable } from "@common/utils/misc";
import { DefinitionType } from "@common/utils/objectDefinitions";
import { random, randomFloat } from "@common/utils/random";
import { areFriendlyPlayers, areFriendlyTeams } from "@common/utils/tfTeam";
import { tfBlockBullets } from "@common/utils/traceFilters";
import { type Vector, Vec } from "@common/utils/vector";
import { NavDirType } from "@nav/direction";
import type { NavArea } from "@nav/navArea";
import type { MoveToFailureReason, Path } from "@nav/path/path";
import type { PathFollower } from "@nav/path/pathFollow";
import type { Game } from "../game";
import type { GunItem } from "../inventory/gunItem";
import type { InventoryItem } from "../inventory/inventory";
import { type GameObject, BaseGameObject } from "../objects/gameObject";
import type { Loot } from "../objects/loot";
import { Player } from "../objects/player";
import { type TFBuildingForType, TFBuilding } from "../objects/tfBuilding";
import type { Team } from "../team";
import { ASSERT } from "../utils/debug";
import { BotComponent, THE_BIG_ONE } from "./botInterface";
import type { BotManager } from "./botManager";
import type { BotSquad } from "./botSquad";
import type { BotBody } from "./interfaces/botBody";
import { LookAtPriorityType } from "./interfaces/botBody";
import { type EventPropagator, type PlayerDamageEvent, type PlayerDeathEvent, implementEventPropagator } from "./interfaces/botEventPropagator";
import type { BotIntention } from "./interfaces/botIntention";
import type { BotLocomotion } from "./interfaces/botLocomotion";
import type { BotVision } from "./interfaces/botVision";
import type { GameplayEntity, KnownEntity } from "./knownEntity";
import { type ExtendedPlayerInput, ExtendedInputWrapper, InputButtons, isExtendedPlayerInput, isSimplePlayerInput } from "./playerInput";
import { CountdownTimer } from "./util/countdownTimer";
import { DowntimeActionType, DowntimeManager } from "./util/downtime/downtimeManager";
import type { DowntimeActionHandle } from "./util/downtime/handlePool";
import { IntervalTimer } from "./util/intervalTimer";
import { NoslowManager } from "./util/noslowManager";

/*

update ordering:

- upkeep
  - Components
  - downtime
  - noslow
- PlayerBot update
  - Components
    - Action tree
  - Inputs
  - Player update (superclass)
- lateUpkeep
  - Components
  - downtime
  - noslow

This means that if components do things (like set inputs) in
their update methods, those inputs are acted upon _immediately_.
It also means components can react instantly to state changes within
their lateUpkeep methods

*/

export type BotInterfaceSpecifier<
    Locomotion extends BotLocomotion,
    Body extends BotBody,
    Intention extends BotIntention,
    Vision extends BotVision
> = {
    locomotion: new (bot: PlayerBot<Locomotion, Body, Intention, Vision>) => Locomotion
    body: new (bot: PlayerBot<Locomotion, Body, Intention, Vision>) => Body
    intention: new (bot: PlayerBot<Locomotion, Body, Intention, Vision>) => Intention
    vision: new (bot: PlayerBot<Locomotion, Body, BotIntention, Vision>) => Vision
};

export const enum Difficulty {
    Easy,
    Normal,
    Hard,
    Expert,
    Cheating
}

export class PlayerBot<
    Locomotion extends BotLocomotion = BotLocomotion,
    Body extends BotBody = BotBody,
    Intention extends BotIntention = BotIntention,
    Vision extends BotVision = BotVision
> extends Player implements EventPropagator, ExtendedPlayerInput {
    readonly [isSimplePlayerInput] = true;
    readonly [isExtendedPlayerInput] = true;

    protected readonly _botId: number;
    get botId(): number { return this._botId; }

    readonly game: Game; // convenience proxy
    readonly manager: BotManager;

    /**
     * Return `player` if it is a {@link PlayerBot}, `undefined` otherwise
     */
    static asBot(player: Player): PlayerBot | undefined {
        return player instanceof PlayerBot ? player : undefined;
    }

    /**
     * Whether the given player is a bot
     */
    static isBot(player: Player): player is PlayerBot {
        return player instanceof PlayerBot;
    }

    // #region Squad
    protected _squad: BotSquad | undefined;
    getSquad(): BotSquad | undefined { return this._squad; }
    isInASquad(): boolean { return this._squad !== undefined; }
    joinSquad(squad: BotSquad): void {
        this._squad?.leave(this);

        squad.join(this);
        this._squad = squad;
    }

    leaveSquad(): void {
        this._squad?.leave(this);
        this._squad = undefined;
    }

    /**
     * For bots that are a part of a squad, the squad moves in a formation,
     * and this encapsulates (between 0 and 1) how far out of position
     * this bot is
     */
    protected _squadFormationError: number;
    getSquadFormationError(): number { return this._squadFormationError; }
    setSquadFormationError(error: number): void { this._squadFormationError = error; }

    protected _hasBrokenFormation: boolean;
    hasBrokenFormation(): boolean { return this._hasBrokenFormation; }
    setHasBrokenFormation(value: boolean): void { this._hasBrokenFormation = value; }
    // #endregion

    // #region Update bookkeeping

    protected _flaggedForUpdate: boolean;
    isFlaggedForUpdate(): boolean { return this._flaggedForUpdate; }
    flagForUpdate(update = true): void { this._flaggedForUpdate = update; }

    protected _lastUpdateTime: number;
    getLastUpdateTime(): number { return this._lastUpdateTime; }
    setLastUpdateTime(tick: number): void { this._lastUpdateTime = tick; }

    // #endregion

    // #region Immobile

    protected _immobileAnchor: Vector;
    protected readonly _immobileCheckTimer: CountdownTimer;
    protected readonly _immobileTimer: IntervalTimer;

    /**
     * Whether we haven't moved in a while
     */
    isImmobile(): boolean {
        return this._immobileTimer.hasStarted();
    }

    /**
     * How long have we been immobile (milliseconds)
     */
    getImmobileDuration(): number {
        return this._immobileTimer.getElapsedTime();
    }

    clearImmobileStatus(): void {
        this._immobileTimer.invalidate();
        this._immobileAnchor = Vec.clone(this.position);
    }

    /**
     * Return units/s below which this actor is considered "immobile"
     */
    getImmobileSpeedThreshold(): number {
        return 27.5;
    }

    // #endregion

    // #region Attention focus

    protected _attentionFocusEntity: GameplayEntity | undefined;
    setAttentionFocus(focusOn?: GameplayEntity): void { this._attentionFocusEntity = focusOn; }
    clearAttentionFocus(): void { this._attentionFocusEntity = undefined; }
    isAttentionFocused(): boolean { return this._attentionFocusEntity !== undefined; }
    isAttentionFocusedOn(who?: GameplayEntity): boolean {
        return this._attentionFocusEntity !== undefined
            && who !== undefined
            && this._attentionFocusEntity === who;
    }

    // #endregion

    // #region Input

    protected _inputs = 0;
    protected _prevInputs = 0;

    protected readonly _fireButton: ExtendedInputWrapper;
    protected readonly _altFireButton: ExtendedInputWrapper;
    protected readonly _interactButton: ExtendedInputWrapper;
    protected readonly _c4Button: ExtendedInputWrapper;
    protected readonly _reloadButton: ExtendedInputWrapper;
    protected readonly _upButton: ExtendedInputWrapper;
    protected readonly _downButton: ExtendedInputWrapper;
    protected readonly _leftButton: ExtendedInputWrapper;
    protected readonly _rightButton: ExtendedInputWrapper;

    // #endregion

    // #region Interfaces
    protected _locomotion: Locomotion | undefined;
    protected readonly _locomotionSupplier: () => Locomotion;
    getLocomotionInterface(): Locomotion {
        return this._locomotion ??= this._locomotionSupplier();
    }

    protected _body: Body | undefined;
    protected readonly _bodySupplier: () => Body;
    getBodyInterface(): Body {
        return this._body ??= this._bodySupplier();
    }

    protected _intention: Intention | undefined;
    protected readonly _intentionSupplier: () => Intention;
    getIntentionInterface(): Intention {
        return this._intention ??= this._intentionSupplier();
    }

    protected _vision: Vision | undefined;
    protected readonly _visionSupplier: () => Vision;
    getVisionInterface(): Vision {
        return this._vision ??= this._visionSupplier();
    }
    // #endregion

    // #region Path

    // const reference
    protected _currentPath: PathFollower | undefined;
    getCurrentPath(): PathFollower | undefined { return this._currentPath; }
    setCurrentPath(path: PathFollower): void { this._currentPath = path; }
    forgetPath(): void { this._currentPath = undefined; }
    // #endregion

    readonly downtime: DowntimeManager;
    readonly noslow: NoslowManager;

    // #region More events

    protected _attackingHindrance = false;
    /**
     * If this is true, then the bot is melee'ing an obstacle right now
     */
    isAttackingHindrance(): boolean { return this._attackingHindrance; }
    stopAttackingHindrance(): void {
        if (this._attackingHindrance) this.releaseFireButton();
        this._attackingHindrance = false;
    }

    onPursuedBy(chaser: PlayerBot): void { /* does nothing by default */ }

    onTouchedPotentialHindrance(hindrance: GameObject, path?: Path): void {
        if (this.isUsingHealingItem()) return;
        if (!hindrance.isObstacle) return;

        if (hindrance.isDoor) {
            if (path === undefined) {
                // if we bump into a door while following a path, the path
                // will handle opening the door
                // otherwise, if we just bump into it "out-of-context", open it
                hindrance.interact(this);
            }
            return;
        }

        const selfMelee = this.inventory.getWeapon(2);

        const definition = hindrance.definition;
        if (
            definition.indestructible
            || (definition.impenetrable && !selfMelee?.definition.stonePiercing)
        ) {
            // we can't break this…
            return;
        }

        const meleeDamage = selfMelee?.definition.damage;

        const isWindow = definition.isWindow && definition.noCollisionAfterDestroyed;
        const isWall = definition.isWall;
        const isMinorHindrance = meleeDamage !== undefined ? Math.ceil(hindrance.health / meleeDamage) : Infinity;

        // windows, walls, and things we can break in ≤ 2 hits are all
        // things we'll attack right now rather than later

        if (isWindow || isWall || isMinorHindrance) {
            this.stopLookingForEnemies();
            // this window is probably in our way
            // break it now
            this.getBodyInterface().aimTowards(hindrance.position);

            if (isWindow) {
                this.pressFireButton();
            } else if (isMinorHindrance) {
                // if the path sent us into a wall, there's probably not much point trying to
                // go around it—so start breaking it now
                // if the path sent us through something easy-to-destroy (like a fence or box),
                // then break it now

                // in both cases, it might be the case that destruction isn't needed and the bot
                // can slip through—but in such a case, onPassedHindrance will get called and
                // we'll stop attacking whatever we're attacking

                this._attackingHindrance = true;
                this.switchTo(2);
                this.spamTapFireButton(
                    (this.activeItemDefinition as MeleeDefinition).cooldown
                );
            }
        }
    }

    onHindered(hindrance: GameObject, path?: Path): void {
        if (this.isUsingHealingItem()) return;
        if (!hindrance.isObstacle) return;

        this.getBodyInterface().aimTowards(hindrance.position, LookAtPriorityType.Important);

        const selfMelee = this.inventory.getWeapon(2);

        const definition = hindrance.definition;
        if (
            selfMelee === undefined
            || definition.indestructible
            || (definition.impenetrable && !selfMelee.definition.stonePiercing)
        ) {
            // we can't break this…
            return;
        }

        this.stopLookingForEnemies();
        if (!this._attackingHindrance) {
            this._attackingHindrance = true;
            this.switchTo(2);
            this.spamTapFireButton(selfMelee.definition.cooldown);
        }
    }

    onPassedHindrance(hindrance: GameObject, path?: Path): void {
        this.startLookingForEnemies();
        if (this._attackingHindrance) {
            this._attackingHindrance = false;
            this.releaseFireButton();
        }
    }

    // #endregion

    // #region Misc stuff

    protected readonly _delayedNotices: Array<{ readonly who: GameplayEntity, when: number }>;

    protected _difficulty: Difficulty;
    get difficulty(): Difficulty { return this._difficulty; }
    set difficulty(value: Difficulty) { this._isCheating = (this._difficulty = value) === Difficulty.Cheating; }

    protected _isCheating = false;
    get isCheating(): boolean { return this._isCheating; }

    protected _lookingAroundForEnemies: boolean;
    startLookingForEnemies(): void { this._lookingAroundForEnemies = true; }
    stopLookingForEnemies(): void { this._lookingAroundForEnemies = false; }

    // #endregion

    // #region Strength

    /**
     * Multiplier
     */
    aggression: number;

    /**
     * 0 to 1
     *
     * A rough measure of how 'ready' for a fight a player is
     */
    static getStrength(player: Player): number {
        if (player.downed || player.disconnected) return 0;
        if (player.invulnerable) return 1;

        /*
            health & adren use 100 as a reference point

            gear just calculates the overall protection and uses that
            ammo capacity for guns is relative to its current max

            TODO additional stuff to account for:
            grenades
            melee
            perks
        */

        /*
            Weights:

            health: 60%
            adrenaline: 30%
            for one (of 2) guns:
                present: 2.5%
                ammo capacity: 2.5%

            if effHealth ≤ 80, gun scores are reduced by 1/2
            if effHealth ≤ 50, half of the adrenaline score is given to health (such that it becomes 75-15)
        */

        const protection = Numeric.clamp(
            player.protectionMult(),
            0, 1
        );

        if (protection === 1) return 1;

        const effHealth = player.health / (1 - protection);

        const healthScoreWeight = effHealth <= 50 ? 0.75 : 0.6;
        const adrenScoreWeight = effHealth <= 50 ? 0.15 : 0.3;

        const healthScore = healthScoreWeight * Numeric.clamp(
            0.5 * Math.log(effHealth) - 2.15,
            0, 1
        );

        const adrenScore = adrenScoreWeight * Numeric.clamp(
            0.25 * Math.log(player.adrenaline) - 0.6,
            0, 1
        );

        const gunA = player.inventory.getWeapon(0);
        const gunB = player.inventory.getWeapon(1);

        const gunScore = 0.025 * (effHealth <= 80 ? 0.5 : 1);
        const aScore = gunA === undefined ? 0 : gunScore * (1 + Numeric.clamp(gunA.ammo / (gunA.currentMaxCapacity() || 1), 0, 1));
        const bScore = gunB === undefined ? 0 : gunScore * (1 + Numeric.clamp(gunB.ammo / (gunB.currentMaxCapacity() || 1), 0, 1));

        return healthScore + adrenScore + aScore + bScore;
    }

    // #endregion

    // #region Constructor

    constructor(
        game: Game,
        position: Vector,
        interfaces: BotInterfaceSpecifier<Locomotion, Body, Intention, Vision>,
        layer?: Layer,
        team?: Team,
        difficulty: Difficulty = Difficulty.Normal
    ) {
        super(game, undefined, position, layer, team);

        this.game = game;
        this._lastUpdateTime = -999;
        this._botId = -1;
        this._componentList = undefined;
        this._flaggedForUpdate = false;
        this.manager = game.botManager;
        this._immobileTimer = new IntervalTimer(this.manager.game);
        this._immobileCheckTimer = new CountdownTimer(this.manager.game);
        this._immobileAnchor = Vec.create(0, 0);
        this._currentPath = undefined;

        this._botId = this.manager.register(this);

        this._locomotion = undefined;
        this._body = undefined;
        this._intention = undefined;
        this._vision = undefined;

        this._locomotionSupplier = () => new interfaces.locomotion(this);
        this._bodySupplier = () => new interfaces.body(this);
        this._intentionSupplier = () => new interfaces.intention(this);
        this._visionSupplier = () => new interfaces.vision(this);

        this._fireButton = new ExtendedInputWrapper(this.game);
        this._altFireButton = new ExtendedInputWrapper(this.game);
        this._interactButton = new ExtendedInputWrapper(this.game);
        this._c4Button = new ExtendedInputWrapper(this.game);
        this._reloadButton = new ExtendedInputWrapper(this.game);
        this._upButton = new ExtendedInputWrapper(this.game);
        this._downButton = new ExtendedInputWrapper(this.game);
        this._leftButton = new ExtendedInputWrapper(this.game);
        this._rightButton = new ExtendedInputWrapper(this.game);

        this.downtime = new DowntimeManager(this, { updateRate: 200 });
        this.noslow = new NoslowManager(this);

        this._difficulty = difficulty;
        this.difficulty = difficulty;
        this._squad = undefined;
        this._squadFormationError = -1;
        this._hasBrokenFormation = false;
        this._attentionFocusEntity = undefined;
        this._lookingAroundForEnemies = true;
        this._delayedNotices = [];

        this.aggression = 1;

        this.getVisionInterface().forgetAllKnownEntities();
    }

    // #endregion

    // #region Update stuff

    protected updateImmobileStatus(): void {
        if (this._immobileCheckTimer.isElapsed()) {
            this._immobileCheckTimer.start(1000);

            const position = this.position;
            if (Geometry.distanceSquared(
                position,
                this._immobileAnchor
            ) >= this.getImmobileSpeedThreshold()) {
                this._immobileAnchor = position;
                this._immobileTimer.invalidate();
            } else {
                if (!this._immobileTimer.hasStarted()) {
                    this._immobileTimer.start();
                }
            }
        }
    }

    beginUpdate(): boolean {
        if (this.manager.shouldUpdate(this)) {
            this.manager.notifyBeginUpdate(this);
            return true;
        }

        return false;
    }

    endUpdate(): void {
        this.manager.notifyEndUpdate(this);
    }

    /**
     * Reset to initial state
     */
    reset(): void {
        this._lastUpdateTime = -999;
        this._immobileTimer.invalidate();
        this._immobileCheckTimer.invalidate();
        this._immobileAnchor = Vec.create(0, 0);

        for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
            comp.reset();
        }

        this._attentionFocusEntity = undefined;
        for (const notice of this._delayedNotices) {
            // @ts-expect-error destructor
            notice.who = undefined;
        }
        this._delayedNotices.length = 0;
    }

    /**
     * Update internal state
     */
    update(): void {
        THE_BIG_ONE.resume(this.id);
        let inputs = 0;

        if (this.beginUpdate()) {
            this.updateImmobileStatus();

            for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
                if (comp.computeUpdateInterval()) {
                    THE_BIG_ONE.openSegment(this.id, "BotComponent#update");
                    comp.update();
                    THE_BIG_ONE.closeSegment(this.id, "BotComponent#update");
                }
            }

            if (this._fireButton.isActive()) {
                this._inputs |= InputButtons.Fire;
            } else {
                this._inputs &= ~InputButtons.Fire;
            }

            if (this._altFireButton.isActive()) {
                this._inputs |= InputButtons.AltFire;
            } else {
                this._inputs &= ~InputButtons.AltFire;
            }

            if (this._interactButton.isActive()) {
                this._inputs |= InputButtons.Interact;
            } else {
                this._inputs &= ~InputButtons.Interact;
            }

            if (this._reloadButton.isActive()) {
                this._inputs |= InputButtons.Reload;
            } else {
                this._inputs &= ~InputButtons.Reload;
            }

            if (this._upButton.isActive()) {
                this._inputs |= InputButtons.Up;
            } else {
                this._inputs &= ~InputButtons.Up;
            }

            if (this._downButton.isActive()) {
                this._inputs |= InputButtons.Down;
            } else {
                this._inputs &= ~InputButtons.Down;
            }

            if (this._leftButton.isActive()) {
                this._inputs |= InputButtons.Left;
            } else {
                this._inputs &= ~InputButtons.Left;
            }

            if (this._rightButton.isActive()) {
                this._inputs |= InputButtons.Right;
            } else {
                this._inputs &= ~InputButtons.Right;
            }

            this._prevInputs = this._inputs;
            inputs = this._inputs;

            this.endUpdate();
        } else {
            this.getBodyInterface().update();

            inputs = this._prevInputs | this._inputs;
        }

        // translate inputs into the correct Player:: attributes
        const actions: Mutable<InputData["actions"]> = [];

        if ((inputs & InputButtons.Interact) !== 0) {
            actions.push({ type: InputActions.Interact });
        }

        if ((inputs & InputButtons.Reload) !== 0) {
            actions.push({ type: InputActions.Reload });
        }

        if ((inputs & InputButtons.C4) !== 0) {
            actions.push({ type: InputActions.ExplodeC4 });
        }

        this.processInputs(
            InputPacket.create({
                isMobile: false,
                movement: {
                    up: (inputs & InputButtons.Up) !== 0,
                    left: (inputs & InputButtons.Left) !== 0,
                    down: (inputs & InputButtons.Down) !== 0,
                    right: (inputs & InputButtons.Right) !== 0
                },
                attacking: (inputs & InputButtons.Fire) !== 0,
                attackingAlt: (inputs & InputButtons.AltFire) !== 0,
                turning: false,
                actions,
                pingSeq: 0
            })
        );
        this._inputs = 0;

        THE_BIG_ONE.openSegment(this.id, "downtime");
        this.downtime.update();
        THE_BIG_ONE.closeSegment(this.id, "downtime");

        THE_BIG_ONE.pause(this.id);
        super.update();
    }

    /**
     * Lightweight update guaranteed to occur every server tick, _before_ `Player#update`
     */
    upkeep(): void {
        for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
            comp.upkeep();
        }
        this.downtime.upkeep();
        this.noslow.upkeep();
    }

    /**
     * Lightweight update guaranteed to occur every server tick, _after_ `Player#update`
     */
    lateUpkeep(): void {
        for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
            comp.lateUpkeep();
        }
        this.downtime.lateUpkeep();
        this.noslow.lateUpkeep();
    }
    // #endregion

    /**
     * Remove this bot when the botManager calls reset
     */
    isRemovedOnReset(): boolean { return true; }

    /**
     * Returns reference (and not a clone) to internal player position
     */
    getPosition(): Vector {
        return this.position;
    }

    setPosition(pos: Vector): boolean {
        const body = this.getBodyInterface();
        if (body !== undefined) {
            return body.setPosition(pos);
        }

        this.teleportTo(Vec.clone(pos));

        return true;
    }

    /**
     * Evaluate whether we can undertake `handle` right now. If not, writes the required range
     * and flytime into `out` if it is supplied
     * @param handle    The handle
     * @param threatEnt The current threat, if any
     * @returns Whether the handle should be taken
     */
    shouldExecuteDowntimeHandle(
        handle: DowntimeActionHandle,
        threatEnt?: GameplayEntity,
        out?: { minRange?: number, minFlyTime?: number }
    ): boolean {
        let doTake = !threatEnt?.isPlayer || handle.type === DowntimeActionType.Reload;
        if (!doTake) {
            // somehow, ts loses track of the assertion with just a little bit of indirection
            DEBUG: ASSERT(threatEnt?.isPlayer === true);

            const distToTarget = Geometry.distance(this.position, threatEnt.position);
            const targetSpeed = threatEnt.calculateSpeed();
            const flyTime = distToTarget / targetSpeed;
            const paddedDuration = 1.1 * handle.duration;

            if (flyTime >= paddedDuration && !this.targetHasLosToMe(threatEnt)) {
                doTake = true;
            } else if (out !== undefined) {
                out.minRange = distToTarget;
                out.minFlyTime = paddedDuration;
            }
        }

        return doTake;
    }

    // #region Friend queries

    isEnemy(them?: GameObject): boolean {
        if (them === undefined || !("tfTeam" in them)) { return false; }

        const player = this;
        return them.isPlayer
            ? !areFriendlyPlayers(player, them)
            : !areFriendlyTeams(player.tfTeam, them.tfTeam);
    }

    isFriend(them?: GameObject): boolean {
        if (them === undefined || !("tfTeam" in them)) { return false; }

        const player = this;
        return them.isPlayer
            ? areFriendlyPlayers(player, them)
            : areFriendlyTeams(player.tfTeam, them.tfTeam);
    }

    isSelf(them?: GameObject | PlayerBot): boolean {
        return them !== undefined && this === them;
    }

    isSquadmate(who?: PlayerBot): boolean {
        return this._squad !== undefined
            && who !== undefined
            && this.getSquad() === who.getSquad();
    }
    // #endregion

    isInCombat(): boolean {
        const now = this.game.now;
        return this.hasThreat() && this.inventory.weapons.some(
            w => w !== undefined
                && (w.category !== DefinitionType.Melee || !this._attackingHindrance)
                && now - w.lastUse < 2e3
        );
    }

    /**
     * Can we break this?
     */
    isAbleToBreak(object?: GameObject): boolean {
        return object?.damageable ?? false;
    }

    /**
     * Should we ever care about noticing physical contact with this entity
     */
    shouldTouch(object: GameObject): boolean { return true; }

    isAreaTraversable(area?: NavArea): boolean {
        if (area === undefined) return false;
        return true;
    }

    // #region Distance to target

    getDistanceBetween(other: GameObject | Vector): number {
        return Geometry.distance(
            this.position,
            other instanceof BaseGameObject ? other.position : other
        );
    }

    isDistanceLessThan(other: GameObject | Vector, dist: number): boolean {
        return Geometry.distanceSquared(
            this.position,
            other instanceof BaseGameObject ? other.position : other
        ) < dist ** 2;
    }

    isDistanceMoreThan(other: GameObject | Vector, dist: number): boolean {
        return Geometry.distanceSquared(
            this.position,
            other instanceof BaseGameObject ? other.position : other
        ) > dist ** 2;
    }

    isRangeLessThan(target: GameObject | Vector | undefined, range: number): boolean {
        if (target === undefined) return false;

        const bot = this;
        const hitbox = bot.hitbox;
        if (target instanceof BaseGameObject) {
            if (bot === undefined || target.hitbox === undefined) {
                return false;
            }

            return target.hitbox.distanceTo(hitbox).distance < range ** 2;
        } else {
            return Geometry.distance(hitbox.getCenter(), target) - hitbox.radius < range;
        }
    }

    isRangeGreaterThan(target: GameObject | Vector | undefined, range: number): boolean {
        if (target === undefined) return false;

        const bot = this;
        const hitbox = bot.hitbox;
        if (target instanceof BaseGameObject) {
            if (bot === undefined || target.hitbox === undefined) {
                return false;
            }

            return target.hitbox.distanceTo(hitbox).distance > range ** 2;
        } else {
            return Geometry.distance(hitbox.getCenter(), target) - hitbox.radius > range;
        }
    }

    getRangeTo(target?: GameObject | Vector): number {
        if (target === undefined) return 0;

        const bot = this;
        const hitbox = bot.hitbox;
        if (target instanceof BaseGameObject) {
            if (bot === undefined || target.hitbox === undefined) {
                return 0;
            }

            return Math.sqrt(target.hitbox.distanceTo(hitbox).distance);
        } else {
            return Geometry.distance(hitbox.getCenter(), target) - hitbox.radius;
        }
    }

    getRangeSquaredTo(target?: GameObject | Vector): number {
        if (target === undefined) return 0;

        const bot = this;
        const hitbox = bot.hitbox;
        if (target instanceof BaseGameObject) {
            if (bot === undefined || target.hitbox === undefined) {
                return 0;
            }

            return target.hitbox.distanceTo(hitbox).distance ** 2;
        } else {
            return Geometry.distanceSquared(hitbox.getCenter(), target) - hitbox.radius;
        }
    }
    // #endregion

    // #region Inventory & weapons

    /**
     * Precondition: If `target` is an `InventoryItem`, it needs to be in the
     * inventory
     *
     * @param force If `true`, cancel any ongoing noslow and switch. If `false`, only switch
     *              if not currently executing noslow. Defaults to `false`
     */
    switchTo(target: number | InventoryItem, force = false): void {
        if (force || !this.noslow.executingNoslow) {
            this.noslow.switchTo(target);
        }
    }

    chooseBestWeaponForThreat(who?: KnownEntity): InventoryItem {
        const ent = this;
        let primary = ent.inventory.getWeapon(0);
        let secondary = ent.inventory.getWeapon(1);
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const melee = ent.inventory.getWeapon(2)!;

        if (
            who === undefined
            || !who.wasEverVisible()
            || who.timeSinceLastSeen > 5e3
        ) {
            // no threat, try to reload something

            if (primary !== undefined) {
                if (primary.ammoNotFull()) {
                    return primary;
                }
            }

            if (secondary !== undefined) {
                if (secondary.ammoNotFull()) {
                    return secondary;
                }
            }

            // nothing to reload, and nothing to do
            return ent.activeItem;
        }

        if (primary !== undefined && primary.ammo <= 0) {
            primary = undefined;
        }

        if (secondary !== undefined && secondary.ammo <= 0) {
            secondary = undefined;
        }

        return primary ?? secondary ?? melee;
    }

    /**
     * @param force If `true`, disregard noslow. If `false`, only switch if not currently executing noslow.
     *              Defaults to `false`
     */
    equipBestWeaponForThreat(who?: KnownEntity, force = false): InventoryItem {
        const weapon = this.chooseBestWeaponForThreat(who);
        if (force || !this.noslow.executingNoslow) {
            this.noslow.switchTo(weapon);
        }
        return weapon;
    }

    hasLoadedWeapon(): boolean {
        return this.inventory.weapons.some(w => w?.isGun && !w.ammoEmpty());
    }

    hasNonFullGun(): boolean {
        return this.inventory.weapons.some(w => w?.isGun && w.ammoNotFull());
    }
    // #endregion

    // #region Ranges

    getDesiredPathLookaheadRange(): number {
        return 28 * this.sizeMod;
    }

    getMinRangeForWeapon(weapon = this.activeItem): number { return PlayerBot.getMinRangeForWeapon(weapon); }
    static getMinRangeForWeapon(weapon: InventoryItem): number {
        // TODO grenades

        if (weapon.isMelee) {
            return 0;
        }

        let min = 10;
        if (weapon.isGun) {
            min = Numeric.max(
                weapon.definition.ballistics.range * 0.05,
                min
            );
        }

        return min;
    }

    getDesiredRangeForWeapon(weapon = this.activeItem): number { return PlayerBot.getDesiredRangeForWeapon(weapon); }
    static getDesiredRangeForWeapon(weapon: InventoryItem): number {
        // TODO grenades

        if (weapon.isMelee) {
            // see comment in maxAttackRange
            return weapon.definition.radius * 2 * weapon.owner.sizeMod + 4;
        }

        if (weapon.isGun) {
            // scale it based on weapon range
            // FIXME this ignores spread and other factors
            return weapon.definition.ballistics.range * 0.5;
        }

        return 50;
    }

    getMaxRangeForWeapon(weapon = this.activeItem): number { return PlayerBot.getMaxRangeForWeapon(weapon); }
    static getMaxRangeForWeapon(weapon: InventoryItem): number {
        // TODO grenades

        if (weapon.isMelee) {
            // quick & dirty calc; take the diameter of the melee circle,
            // and add on some padding to account for the fact that melees are
            // offset
            return weapon.definition.radius * 2 * weapon.owner.sizeMod + 4;
        }

        if (weapon.isGun) {
            return weapon.definition.ballistics.range;
        }

        return 150;
    }

    static getDesiredRange(threat: GameplayEntity): number {
        if (threat.isTFBuilding) {
            const sentry = threat.castTo(TFBuildingType.Sentry);

            if (sentry === undefined) return 0;
            if (sentry.ammo === 0 && sentry.rockets === 0) return 0;

            return sentry.isWrangled ? tfSentryBulletWrangled.range : TFSentryConstants.detectionRadius;
        }

        return PlayerBot.getDesiredRangeForWeapon(threat.activeItem);
    }

    static getLongestDesiredRange(threat: GameplayEntity): number {
        if (threat.isTFBuilding) {
            const sentry = threat.castTo(TFBuildingType.Sentry);

            if (sentry === undefined) return 0;
            if (sentry.ammo === 0 && sentry.rockets === 0) return 0;

            return sentry.isWrangled ? tfSentryBulletWrangled.range : TFSentryConstants.detectionRadius;
        }

        let maxRange = 0;

        for (const weapon of threat.inventory.weapons) {
            if (weapon === undefined) continue;
            if (weapon.isGun && weapon.ammoEmpty()) continue;

            maxRange = Numeric.max(maxRange, this.getDesiredRangeForWeapon(weapon));
        }

        return maxRange;
    }

    /**
     * Get the time it would take this bot to reach `target`, if it could move in a straight line
     * without collisions, at its current speed
     * @param target The target
     * @returns Time in ms
     */
    getFlyTimeToTarget(target: Vector): number {
        return Geometry.distance(this.position, target) / this.calculateSpeed();
    }

    /**
     * Get the time it would take the given actor to reach us, if they could move
     * at us in a straight line without collisions, at their current speed
     * @param whom The player
     * @returns Time in ms
     */
    getFlyTimeForTarget(whom: Player): number {
        return Geometry.distance(this.position, whom.position) / whom.calculateSpeed();
    }

    // #endregion

    // #region Threats

    hasThreat(): boolean { return this.getVisionInterface().getPrimaryThreat() !== undefined; }

    /**
     * Notice the given threat after the given number of milliseconds
     */
    delayedThreatNotice(target: GameplayEntity, noticeDelay: number): void {
        const noticeAt = this.game.now + noticeDelay;

        for (const entry of this._delayedNotices) {
            const { who, when } = entry;

            if (who === target) {
                if (when > noticeAt) {
                    entry.when = when;
                }
                return;
            }
        }

        // new entry
        this._delayedNotices.push({ who: target, when: noticeAt });
    }

    updateDelayedThreatNotices(): void {
        const now = this.game.now;

        const noticeCount = this._delayedNotices.length;
        for (let i = 0; i < noticeCount; ++i) {
            const entry = this._delayedNotices[i];
            const { who, when } = entry;

            if (when > now) continue;

            // delay is up
            this.getVisionInterface().addKnownEntity(who);
            this._delayedNotices.splice(i, 1);
            --i;
        }
    }

    /**
     * Returns how aggressive we should be towards `player`, disregarding our
     * own aggression modifier (aka assumes no preference)
     *
     * As a convenience, an output parameter can also be passed in order to collect
     * the calculated strength values.
     *
     * `-1` in the first position indicates 'invalid'. This is returned if either
     * player is either dead or disconnected. In this case, the `out` parameter is not
     * modified
     */
    aggressionVsTarget(player: Player, out?: { selfStrength?: number, theirStrength?: number }): number {
        const ent = this;

        if (ent.dead || ent.disconnected || player.dead || player.disconnected) return -1;

        if (ent.downed || player.invulnerable) return 0;
        if (ent.invulnerable || player.downed) return 1;

        const myStrength = PlayerBot.getStrength(ent);
        const enemyStrength = PlayerBot.getStrength(player);

        if (out !== undefined) {
            out.selfStrength = myStrength;
            out.theirStrength = enemyStrength;
        }

        return Numeric.clamp(
            0.5 + (myStrength - enemyStrength) / (1 - enemyStrength),
            0, 1
        );
    }

    /**
     * - `0` = no threat
     * - `1` = immediate & deadly danger
     */
    getThreatDanger(threat?: GameplayEntity): number {
        if (threat === undefined) return 0;

        if (threat.isPlayer) {
            if (threat.dead || threat.disconnected) return 0;
            if (threat.downed) return 0.03;
            // the player themselves is not a threat, but downed = teammates

            return PlayerBot.getStrength(threat);
        }

        if (threat.isTFBuilding) {
            if (threat.tag !== TFBuildingType.Sentry) return 0;

            if (threat.dead || threat.disabled) return 0;

            if (threat.constructing) return 0.2; // imminent threat
            let level = threat.level;

            if (threat.isMini) return 0.3; // mini sentries are cute

            if (threat.upgrading) {
                level += 0.5;
                // an upgrading sentry may not be dangerous right now, but
                // the animation is short, and it's about to become a lot
                // more dangerous than it just was
            }

            return 0.4 + 0.3 * level;
            // 2/5 for a level 1 sentry, scale up to 1 for a level 3 sentry
        }

        return 0;
    }

    updateLookingForEnemies(): void {
        if (!this._lookingAroundForEnemies) return;

        const known = this.getVisionInterface().getPrimaryKnownThreat();

        if (known !== undefined) {
            const target = known.target;

            if (known.isVisibleNow()) {
                // i see you!
                this.getBodyInterface().aimTowards(
                    target,
                    LookAtPriorityType.Critical,
                    1e3,
                    undefined,
                    "Aiming at a visible threat"
                );
                return;
            }

            // i know you're around here somewhere…
            const toThreat = Vec.sub(known.lastKnownPosition, this.position);
            const threatRange = Vec.normalizeInPlace(toThreat);

            const error = threatRange * 0.5; // === sin(π / 6);
            const aimSpot = Vec.addComponent(
                known.lastKnownPosition,
                randomFloat(-error, error),
                randomFloat(-error, error)
            );
            this.getBodyInterface().aimTowards(
                aimSpot,
                LookAtPriorityType.Important,
                1e3,
                undefined,
                "Turning around to find threat behind us"
            );
        }
    }

    isImmediateThreat(threat: KnownEntity): boolean {
        const threatEnt = threat.target;

        if (
            (
                threatEnt.isPlayer
                && this.game.teamMode
                && this.team === threatEnt.team
            )
            || threatEnt.dead
            || (threatEnt.isPlayer && threatEnt.downed)
            || !threat.isVisibleRecently()
            || !this.targetHasLosToMe(threatEnt)
        ) return false;

        const threatRange = Geometry.distanceSquared(this.getPosition(), threat.lastKnownPosition);

        if (
            // very close—always dangerous
            threatRange <= 400
            // they're shooting at me!!!
            || this.isThreatFiringAtMe(threatEnt)
        ) {
            return true;
        }

        return false;
    }

    isThreatFiringAtMe(who: GameplayEntity): boolean {
        if (!this.isThreatAimingAtMe(who)) return false;

        if (who.isPlayer) {
            return who.attacking;
        }

        return who.castTo(TFBuildingType.Sentry)?.specificData.state === TFSentryState.Attacking;
    }

    isThreatAimingAtMe(who: GameplayEntity, tolerance = 0.5): boolean {
        let rotation = who.rotation;
        if (who.isTFBuilding) {
            if (who.tag !== TFBuildingType.Sentry) return false;

            rotation += (who as TFBuildingForType<TFBuildingType.Sentry>).specificData.angle;
        }

        return Math.abs(rotation - Angle.betweenPoints(this.position, who.position)) < tolerance;
    }
    // #endregion

    // #region Line-of-sight

    /**
     * Whether this bot has line-of-sight from the given position to the target. For the
     * purposes of this method, _all_ players are ignored, whereas breakable obstacles are not—
     * that is to say, if a player is between `from` and `target`, it is still counted as
     * "having line-of-sight".
     * @param from   Where to start the ray from
     * @param target Where to end the ray
     * @returns Whether the player has line-of-sight along the segment
     */
    isLosClearAlongSegment(from: Vector, target?: Vector | GameObject): boolean {
        if (target === undefined) return false;

        const self = this;
        return !doesHitLine(
            this.game.grid,
            from,
            target instanceof BaseGameObject ? target.position : target,
            tfBlockBullets(target instanceof TFBuilding ? target : undefined, false, true),
            self.layer,
            Layers.Adjacent
        );
    }

    /**
     * Whether the given target has line-of-sight to this bot. For this check, line-of-sight is checked
     * against both the target's origin and the target's weapon (if it is a player). Like {@link isLosClearAlongSegment},
     * players are ignored whereas breakables are not.
     * @param target The target
     * @returns Whether the target has line-of-sight to us
     */
    targetHasLosToMe(target: GameplayEntity): boolean {
        return this.isLosClearAlongSegment(
            target.position,
            this
        ) || (
            (target.isPlayer || false)
            && this.isLosClearAlongSegment(
                PlayerBot.getWeaponOrigin(target, Angle.betweenPoints(target.position, this.position)),
                this
            )
        );
    }

    /**
     * For a given player, get the point from which their active item "attacks". For guns, this
     * is the muzzle; for melees, it's the center of the hitarea; and for throwables, it's the origin
     * of the projectile
     * @param player    The player to query
     * @param direction The rotation to use, can be used to pretend the player is aiming in a certain direction
     * @param writeInto Optional output to write into. Returned by reference
     */
    static getWeaponOrigin(player: Player, direction = player.rotation, writeInto = Vec.create(0, 0)): Vector {
        const definition = player.activeItem.definition;

        switch (definition.defType) {
            case DefinitionType.Gun: {
                const offset = definition.isDual
                    ? ((player.activeItem as GunItem).altFire ? -1 : 1) * definition.leftRightOffset
                    : (definition.bulletOffset ?? 0);

                Vec.addInto(
                    writeInto,
                    player.position,
                    Vec.scaleInPlace(
                        Vec.rotate(
                            Vec.create(definition.length, offset),
                            direction
                        ),
                        player.sizeMod
                    )
                );

                break;
            }
            case DefinitionType.Melee: {
                Vec.addInto(
                    writeInto,
                    player.position,
                    Vec.scaleInPlace(
                        Vec.rotate(definition.offset, direction),
                        player.sizeMod
                    )
                );
                break;
            }
            case DefinitionType.Throwable: {
                Vec.addInto(
                    writeInto,
                    player.position,
                    Vec.rotate(
                        definition.animation.cook.rightFist,
                        direction
                    )
                );
                break;
            }
        }

        return writeInto;
    }

    /**
     * Whether this bot has line-of-sight to a given target, taking this bot's weapon into account.
     * Like {@link isLosClearAlongSegment}, players are ignored whereas breakables are not.
     * @param target The entity or position this bot wishes to evaluate line-of-sight to
     * @returns Whether this bot has line-of-sight to the given target
     */
    isLosClearToTarget(target?: Vector | GameObject): boolean {
        if (target === undefined) return false;

        const origin = this.getBodyInterface().getEyePosition();
        const pos = target instanceof BaseGameObject ? target.position : target;

        PlayerBot.getWeaponOrigin(this, Angle.betweenPoints(this.position, pos), origin);

        return this.isLosClearAlongSegment(
            origin,
            target
        ) && this.isLosClearAlongSegment(
            this.position,
            target
        );
    }
    // #endregion

    // #region ExtendedPlayerInput

    pressFireButton(duration = -1): void { this._fireButton.press(duration); }
    releaseFireButton(): void { this._fireButton.release(); }
    toggleFireButton(interval: number): void { this._fireButton.toggle(interval); }
    spamTapFireButton(interval: number): void { this._fireButton.spamTap(interval); }
    isFireButtonPressed(): boolean { return this._fireButton.isActiveRightNow(); }

    pressAltFireButton(duration = -1): void { this._altFireButton.press(duration); }
    releaseAltFireButton(): void { this._altFireButton.release(); }
    toggleAltFireButton(interval: number): void { this._altFireButton.toggle(interval); }
    spamTapAltFireButton(interval: number): void { this._altFireButton.spamTap(interval); }
    isAltFireButtonPressed(): boolean { return this._altFireButton.isActiveRightNow(); }

    pressInteractButton(duration = -1): void { this._interactButton.press(duration); }
    releaseInteractButton(): void { this._interactButton.release(); }
    toggleInteractButton(interval: number): void { this._interactButton.toggle(interval); }
    spamTapInteractButton(interval: number): void { this._interactButton.spamTap(interval); }
    isInteractButtonPressed(): boolean { return this._interactButton.isActiveRightNow(); }

    pressC4Button(duration = -1): void { this._c4Button.press(duration); }
    releaseC4Button(): void { this._c4Button.release(); }
    toggleC4Button(interval: number): void { this._c4Button.toggle(interval); }
    spamTapC4Button(interval: number): void { this._c4Button.spamTap(interval); }
    isC4ButtonPressed(): boolean { return this._c4Button.isActiveRightNow(); }

    pressReloadButton(duration = -1): void { this._reloadButton.press(duration); }
    releaseReloadButton(): void { this._reloadButton.release(); }
    toggleReloadButton(interval: number): void { this._reloadButton.toggle(interval); }
    spamTapReloadButton(interval: number): void { this._reloadButton.spamTap(interval); }
    isReloadButtonPressed(): boolean { return this._reloadButton.isActiveRightNow(); }

    pressUpButton(duration = -1): void { this._upButton.press(duration); }
    releaseUpButton(): void { this._upButton.release(); }
    toggleUpButton(interval: number): void { this._upButton.toggle(interval); }
    spamTapUpButton(interval: number): void { this._upButton.spamTap(interval); }
    overrideUpButton(duration?: number): void { this.releaseDownButton(); this.pressUpButton(duration); }
    isUpButtonPressed(): boolean { return this._upButton.isActiveRightNow(); }

    pressDownButton(duration = -1): void { this._downButton.press(duration); }
    releaseDownButton(): void { this._downButton.release(); }
    toggleDownButton(interval: number): void { this._downButton.toggle(interval); }
    spamTapDownButton(interval: number): void { this._downButton.spamTap(interval); }
    overrideDownButton(duration?: number): void { this.releaseUpButton(); this.pressDownButton(duration); }
    isDownButtonPressed(): boolean { return this._downButton.isActiveRightNow(); }

    pressLeftButton(duration = -1): void { this._leftButton.press(duration); }
    releaseLeftButton(): void { this._leftButton.release(); }
    toggleLeftButton(interval: number): void { this._leftButton.toggle(interval); }
    spamTapLeftButton(interval: number): void { this._leftButton.spamTap(interval); }
    overrideLeftButton(duration?: number): void { this.releaseRightButton(); this.pressLeftButton(duration); }
    isLeftButtonPressed(): boolean { return this._leftButton.isActiveRightNow(); }

    pressRightButton(duration = -1): void { this._rightButton.press(duration); }
    releaseRightButton(): void { this._rightButton.release(); }
    toggleRightButton(interval: number): void { this._rightButton.toggle(interval); }
    spamTapRightButton(interval: number): void { this._rightButton.spamTap(interval); }
    overrideRightButton(duration?: number): void { this.releaseLeftButton(); this.pressRightButton(duration); }
    isRightButtonPressed(): boolean { return this._rightButton.isActiveRightNow(); }

    useHealingItem(item: HealingItemDefinition): void { this.inventory.useItem(item); }
    setScope(scope: ScopeDefinition): void { this.inventory.useItem(scope); }
    emote(emote: EmoteDefinition): void { this.sendEmote(emote, true); }
    dropItem(item: (InputAction & { type: InputActions.DropItem })["item"]): void { this.inventory.dropItem(item); }
    sendPing(type: PlayerPing, where: Vector): void { this.sendMapPing(type, where); }
    tfDeployBuildPDA(): void { this.deployTFPda(true); }
    tfDeployDestroyPDA(): void { this.deployTFPda(false); }
    tfStartConstruct(target: TFBuildingDefinition): void { this.enterTFConstruction(target); }
    tfDestruct(target: TFBuildingDefinition): void { this.destroyTFBuilding(target.idString); }

    // #endregion

    // #region Movement

    /**
     * @param force Decides what to do if the randomly-picked key(s) conflicts (aka is opposite) to a currently-pressed key.
     *              `true` overwrites, `false` cancels the keypress
     */
    pressRandomMovementKey(allowNoMovement = false, duration = -1, force = false): void {
        switch (random(0, allowNoMovement ? 8 : 7)) {
            case 0: {
                if (force || !this.isDownButtonPressed()) {
                    this.overrideUpButton(duration);
                }
                break;
            }
            case 1: {
                if (force || !this.isDownButtonPressed()) {
                    this.overrideUpButton(duration);
                }
                if (force || !this.isRightButtonPressed()) {
                    this.overrideLeftButton(duration);
                }
                break;
            }
            case 2: {
                if (force || !this.isRightButtonPressed()) {
                    this.overrideLeftButton(duration);
                }
                break;
            }
            case 3: {
                if (force || !this.isRightButtonPressed()) {
                    this.overrideLeftButton(duration);
                }
                if (force || !this.isUpButtonPressed()) {
                    this.overrideDownButton(duration);
                }
                break;
            }
            case 4: {
                if (force || !this.isUpButtonPressed()) {
                    this.overrideDownButton(duration);
                }
                break;
            }
            case 5: {
                if (force || !this.isLeftButtonPressed()) {
                    this.overrideRightButton(duration);
                }
                if (force || !this.isUpButtonPressed()) {
                    this.overrideDownButton(duration);
                }
                break;
            }
            case 6: {
                if (force || !this.isLeftButtonPressed()) {
                    this.overrideRightButton(duration);
                }
                break;
            }
            case 7: {
                if (force || !this.isLeftButtonPressed()) {
                    this.overrideRightButton(duration);
                }
                if (force || !this.isDownButtonPressed()) {
                    this.pressUpButton(duration);
                }
                break;
            }
            case 8:
            default: {
                break;
            }
        }
    }

    /**
     * {@link NavDirType.NumDirections} does nothing
     */
    moveInDirection(direction: NavDirType, duration = -1, force = false): void {
        if (direction === NavDirType.NumDirections) return;

        switch (direction) {
            case NavDirType.North: {
                if (force) {
                    this.overrideUpButton(duration);
                } else {
                    this.pressUpButton(duration);
                }
                break;
            }
            case NavDirType.East: {
                if (force) {
                    this.overrideRightButton(duration);
                } else {
                    this.pressRightButton(duration);
                }
                break;
            }
            case NavDirType.South: {
                if (force) {
                    this.overrideDownButton(duration);
                } else {
                    this.pressDownButton(duration);
                }
                break;
            }
            case NavDirType.West: {
                if (force) {
                    this.overrideLeftButton(duration);
                } else {
                    this.pressLeftButton(duration);
                }
                break;
            }
        }
    }
    // #endregion

    // #region EventPropagator stuff

    _componentList: BotComponent | undefined;

    firstContainedResponder(): EventPropagator | undefined { return this._componentList; }
    nextContainedResponder(current: EventPropagator): EventPropagator | undefined { if (current instanceof BotComponent) return current._nextComponent; }

    // death death death
    declare ["onMoveToSuccess"]: (path: Path) => void;
    declare ["onMoveToFailure"]: (path: Path, reason: MoveToFailureReason) => void;
    declare ["onStuck"]: () => void;
    declare ["onUnStuck"]: () => void;
    declare ["onIgnite"]: () => void;
    declare ["onInjured"]: (info: PlayerDamageEvent) => void;
    declare ["onKilled"]: (info: PlayerDeathEvent) => void;
    declare ["onOtherKilled"]: (victim: Player, info: PlayerDeathEvent) => void;
    declare ["onSight"]: (subject: GameplayEntity) => void;
    declare ["onLostSight"]: (subject: GameplayEntity) => void;
    declare ["onWeaponFired"]: (whoFired: Player, weapon: InventoryItem) => void;
    declare ["onNavAreaChanged"]: (newArea?: NavArea, oldArea?: NavArea) => void;
    declare ["onPickUp"]: (item: Loot) => void;
    declare ["onDrop"]: (item: Loot) => void;
    declare ["onCommandAttack"]: (victim: GameplayEntity) => void;
    declare ["onCommandApproach"]: (pos: Vector, range?: number) => void;
    declare ["onCommandRetreat"]: (threat: GameplayEntity, range?: number) => void;
    declare ["onCommandPause"]: (duration?: number) => void;
    declare ["onCommandResume"]: () => void;
    declare ["onCommandString"]: (command: string) => void;

    // #endregion

    destroy(): void {
        this.manager.unregister(this);

        this._intention?.destroy();
        this._locomotion?.destroy();
        this._body?.destroy();
        this._vision?.destroy();

        this._intention = undefined;
        this._locomotion = undefined;
        this._body = undefined;
        this._vision = undefined;

        // @ts-expect-error destructor
        this.game = undefined;
        // @ts-expect-error destructor
        this.manager = undefined;
        this._squad = undefined;
        // @ts-expect-error destructor
        this._immobileAnchor = undefined;
        // @ts-expect-error destructor
        this._immobileCheckTimer = undefined;
        // @ts-expect-error destructor
        this._immobileTimer = undefined;
        this._attentionFocusEntity = undefined;
        // @ts-expect-error destructor
        this._fireButton = undefined;
        // @ts-expect-error destructor
        this._altFireButton = undefined;
        // @ts-expect-error destructor
        this._interactButton = undefined;
        // @ts-expect-error destructor
        this._c4Button = undefined;
        // @ts-expect-error destructor
        this._reloadButton = undefined;
        // @ts-expect-error destructor
        this._upButton = undefined;
        // @ts-expect-error destructor
        this._downButton = undefined;
        // @ts-expect-error destructor
        this._leftButton = undefined;
        // @ts-expect-error destructor
        this._rightButton = undefined;
        this._currentPath = undefined;

        this.downtime.destroy();
        // @ts-expect-error destructor
        this.downtime = undefined;

        this.noslow.destroy();
        // @ts-expect-error destructor
        this.noslow = undefined;

        for (const notice of this._delayedNotices) {
            // @ts-expect-error destructor
            notice.who = undefined;
        }
        this._delayedNotices.length = 0;
        this._componentList = undefined;
    }
}

implementEventPropagator(PlayerBot);
