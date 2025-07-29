import { Geometry } from "@common/utils/math";
import { areFriendlyPlayers, areFriendlyTeams } from "@common/utils/tfTeam";
import { type Vector, Vec } from "@common/utils/vector";
import type { NavArea } from "../../navigation/navArea";
import type { Path } from "../../navigation/path/path";
import type { PathFollower } from "../../navigation/path/pathFollow";
import { type GameObject, BaseGameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import type { PlayerBot } from "../integration/playerBot";
import { type BotComponent } from "./botInterface";
import type { BotManager } from "./botManager";
import type { BotBody } from "./interfaces/botBody";
import { BotEventPropagator } from "./interfaces/botEventPropagator";
import type { BotIntention } from "./interfaces/botIntention";
import type { BotLocomotion } from "./interfaces/botLocomotion";
import type { BotVision } from "./interfaces/botVision";
import { CountdownTimer } from "./util/countdownTimer";
import { IntervalTimer } from "./util/intervalTimer";

export type BotInterfaceSpecifier<
    Locomotion extends BotLocomotion,
    Body extends BotBody,
    Intention extends BotIntention,
    Vision extends BotVision
> = {
    locomotion: new (bot: AbstractBot<Locomotion, Body, Intention, Vision>) => Locomotion
    body: new (bot: AbstractBot<Locomotion, Body, Intention, Vision>) => Body
    intention: new (bot: AbstractBot<Locomotion, Body, Intention, Vision>) => Intention
    vision: new (bot: AbstractBot<Locomotion, Body, BotIntention, Vision>) => Vision
};

export class AbstractBot<
    Locomotion extends BotLocomotion = BotLocomotion,
    Body extends BotBody = BotBody,
    Intention extends BotIntention = BotIntention,
    Vision extends BotVision = BotVision
> extends BotEventPropagator {
    /**
     * You should not have to read/modify this
     */
    _componentList: BotComponent | undefined;

    private readonly _id: number;
    get id(): number { return this._id; }

    protected readonly player: Player;
    readonly manager: BotManager;

    private _flaggedForUpdate: boolean;
    isFlaggedForUpdate(): boolean { return this._flaggedForUpdate; }
    flagForUpdate(update = true): void {
        this._flaggedForUpdate = update;
    }

    private _tickLastUpdate: number;
    getTickLastUpdate(): number { return this._tickLastUpdate; }
    setTickLastUpdate(tick: number): void {
        this._tickLastUpdate = tick;
    }

    private _immobileAnchor: Vector;
    private readonly _immobileCheckTimer: CountdownTimer;
    private readonly _immobileTimer: IntervalTimer;

    private _locomotion: Locomotion | undefined;
    private readonly _locomotionSupplier: () => Locomotion;
    getLocomotionInterface(): Locomotion {
        return this._locomotion ??= this._locomotionSupplier();
    }

    private _body: Body | undefined;
    private readonly _bodySupplier: () => Body;
    getBodyInterface(): Body {
        return this._body ??= this._bodySupplier();
    }

    private _intention: Intention | undefined;
    private readonly _intentionSupplier: () => Intention;
    getIntentionInterface(): Intention {
        return this._intention ??= this._intentionSupplier();
    }

    private _vision: Vision | undefined;
    private readonly _visionSupplier: () => Vision;
    getVisionInterface(): Vision {
        return this._vision ??= this._visionSupplier();
    }

    // const reference
    private _currentPath: PathFollower | undefined;
    getCurrentPath(): PathFollower | undefined { return this._currentPath; }
    setCurrentPath(path: PathFollower): void { this._currentPath = path; }
    forgetPath(): void { this._currentPath = undefined; }

    // #region More events
    onPursuedBy(chaser: AbstractBot): void { /* does nothing by default */ }
    onTouchedPotentialHindrance(hindrance: GameObject, path?: Path): void { /* does nothing by default */ }
    onHindered(hindrance: GameObject, path?: Path): void { /* does nothing by default */ }
    onPassedHindrance(hindrance: GameObject, path?: Path): void { /* does nothing by default */ }
    // endregion

    protected constructor(
        player: Player,
        interfaces: BotInterfaceSpecifier<Locomotion, Body, Intention, Vision>
    ) {
        super();

        this.player = player;
        this._tickLastUpdate = -999;
        this._id = -1;
        this._componentList = undefined;
        this._flaggedForUpdate = false;
        this.manager = player.game.botManager;
        this._immobileTimer = new IntervalTimer(this.manager.game);
        this._immobileCheckTimer = new CountdownTimer(this.manager.game);
        this._immobileAnchor = Vec.create(0, 0);
        this._currentPath = undefined;

        this._id = this.manager.register(this);

        this._locomotion = undefined;
        this._body = undefined;
        this._intention = undefined;
        this._vision = undefined;

        this._locomotionSupplier = () => new interfaces.locomotion(this);
        this._bodySupplier = () => new interfaces.body(this);
        this._intentionSupplier = () => new interfaces.intention(this);
        this._visionSupplier = () => new interfaces.vision(this);
    }

    private updateImmobileStatus(): void {
        if (this._immobileCheckTimer.isElapsed()) {
            this._immobileCheckTimer.start(1000);

            const position = this.getEntity().position;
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
        this._tickLastUpdate = -999;
        this._immobileTimer.invalidate();
        this._immobileCheckTimer.invalidate();
        this._immobileAnchor = Vec.create(0, 0);

        for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
            comp.reset();
        }
    }

    /**
     * Update internal state
     */
    update(): void {
        this.updateImmobileStatus();

        for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
            if (comp.computeUpdateInterval()) {
                comp.update();
            }
        }
    }

    /**
     * Lightweight update guaranteed to occur every server tick
     */
    upkeep(): void {
        for (let comp = this._componentList; comp !== undefined; comp = comp._nextComponent) {
            comp.upkeep();
        }
    }

    /**
     * Remove this bot when the botManager calls reset
     */
    isRemovedOnReset(): boolean { return true; }

    getEntity(): Player { return this.player; }

    /**
     * Returns reference (and not a clone) to internal player position
     */
    getPosition(): Vector {
        return this.getEntity().position;
    }

    setPosition(pos: Vector): boolean {
        const body = this.getBodyInterface();
        if (body !== undefined) {
            return body.setPosition(pos);
        }

        this.getEntity().teleportTo(Vec.clone(pos));

        return true;
    }

    isEnemy(them?: GameObject): boolean {
        if (them === undefined || !("tfTeam" in them)) { return false; }

        const player = this.getEntity();
        return them.isPlayer
            ? !areFriendlyPlayers(player, them)
            : !areFriendlyTeams(player.tfTeam, them.tfTeam);
    }

    isFriend(them?: GameObject): boolean {
        if (them === undefined || !("tfTeam" in them)) { return false; }

        const player = this.getEntity();
        return them.isPlayer
            ? areFriendlyPlayers(player, them)
            : areFriendlyTeams(player.tfTeam, them.tfTeam);
    }

    isSelf(them?: GameObject | PlayerBot): boolean {
        return them !== undefined && this.getEntity() === them;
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
        this._immobileAnchor = Vec.clone(this.getEntity().position);
    }

    isAreaTraversable(area?: NavArea): boolean {
        if (area === undefined) return false;
        return true;
    }

    /**
     * Return units/s below which this actor is considered "immobile"
     */
    getImmobileSpeedThreshold(): number {
        return 27.5;
    }

    isRangeLessThan(target: GameObject | Vector | undefined, range: number): boolean {
        if (target === undefined) return false;

        const bot = this.getEntity();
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

        const bot = this.getEntity();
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

        const bot = this.getEntity();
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

        const bot = this.getEntity();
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
    }
}
