import { InputActions, Layers } from "@common/constants";
import { PerkIds } from "@common/definitions/items/perks";
import { TFBuildingType } from "@common/definitions/tf/tfConstants";
import { InputPacket, type InputData } from "@common/packets/inputPacket";
import { traceLine, type RaycastResponse } from "@common/utils/gameHelpers";
import { Logger } from "@common/utils/logging";
import { Geometry, Numeric } from "@common/utils/math";
import type { Mutable } from "@common/utils/misc";
import { randomFloat } from "@common/utils/random";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../../game";
import type { InventoryItem } from "../../inventory/inventory";
import type { NavArea } from "../../navigation/navArea";
import { BaseGameObject, type GameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import { AbstractBot, type BotInterfaceSpecifier } from "../core/bot";
import { LookAtPriorityType } from "../core/interfaces/botBody";
import type { BotIntention } from "../core/interfaces/botIntention";
import type { GameplayEntity, KnownEntity } from "../core/knownEntity";
import { CountdownTimer } from "../core/util/countdownTimer";
import type { BotSquad } from "./botSquad";
import type { PlayerBody } from "./playerBody";
import type { PlayerLocomotion } from "./playerLocomotion";
import type { PlayerVision } from "./playerVision";

export const isSimplePlayerInput: unique symbol = Symbol("SimplePlayerInput");
const nbDebugVision = true;

/**
 * Simplified interface for performing player inputs
 *
 * For all methods, the duration is in *milliseconds*, and
 * defaults to 0 (release next frame). The 'release' variants
 * allow for releasing an input earlier than anticipated
 */
export interface SimplePlayerInput {
    [isSimplePlayerInput]: unknown

    pressFireButton(duration?: number): void
    releaseFireButton(): void

    pressAltFireButton(duration?: number): void
    releaseAltFireButton(): void

    pressInteractButton(duration?: number): void
    releaseInteractButton(): void

    pressC4Button(duration?: number): void
    releaseC4Button(): void

    pressReloadButton(duration?: number): void
    releaseReloadButton(): void

    pressUpButton(duration?: number): void
    releaseUpButton(): void

    pressDownButton(duration?: number): void
    releaseDownButton(): void

    pressLeftButton(duration?: number): void
    releaseLeftButton(): void

    pressRightButton(duration?: number): void
    releaseRightButton(): void
}

const enum InputButtons {
    Fire = 1 << 0,
    AltFire = 1 << 1,
    Interact = 1 << 2,
    Reload = 1 << 3,
    Up = 1 << 4,
    Down = 1 << 5,
    Left = 1 << 6,
    Right = 1 << 7,
    C4 = 1 << 8
}

export const enum Difficulty {
    Easy,
    Normal,
    Hard,
    Expert,
    Cheating
}

// i love no multiple inheritance!!
export class PlayerBot<
    Locomotion extends PlayerLocomotion = PlayerLocomotion,
    Body extends PlayerBody = PlayerBody,
    Intention extends BotIntention = BotIntention,
    Vision extends PlayerVision = PlayerVision
> extends AbstractBot<Locomotion, Body, Intention, Vision> implements SimplePlayerInput {
    readonly [isSimplePlayerInput] = true;

    private inputs = 0;
    private prevInputs = 0;

    private readonly _fireButtonTimer: CountdownTimer;
    private readonly _altFireButtonTimer: CountdownTimer;
    private readonly _interactButtonTimer: CountdownTimer;
    private readonly _c4ButtonTimer: CountdownTimer;
    private readonly _reloadButtonTimer: CountdownTimer;
    private readonly _upButtonTimer: CountdownTimer;
    private readonly _downButtonTimer: CountdownTimer;
    private readonly _leftButtonTimer: CountdownTimer;
    private readonly _rightButtonTimer: CountdownTimer;

    readonly game: Game; // convenience proxy

    private _squad: BotSquad | undefined;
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
    private _squadFormationError: number;
    getSquadFormationError(): number { return this._squadFormationError; }
    setSquadFormationError(error: number): void { this._squadFormationError = error; }

    private _hasBrokenFormation: boolean;
    hasBrokenFormation(): boolean { return this._hasBrokenFormation; }
    setHasBrokenFormation(value: boolean): void { this._hasBrokenFormation = value; }

    private _attentionFocusEntity: GameplayEntity | undefined;
    setAttentionFocus(focusOn?: GameplayEntity): void { this._attentionFocusEntity = focusOn; }
    clearAttentionFocus(): void { this._attentionFocusEntity = undefined; }
    isAttentionFocused(): boolean { return this._attentionFocusEntity !== undefined; }
    isAttentionFocusedOn(who?: GameplayEntity): boolean {
        return this._attentionFocusEntity !== undefined
            && who !== undefined
            && this._attentionFocusEntity === who;
    }

    protected readonly _delayedNotices: Array<{ readonly who: GameplayEntity, when: number }>;

    difficulty: Difficulty;

    protected _lookingAroundForEnemies: boolean;
    startLookingForEnemies(): void { this._lookingAroundForEnemies = true; }
    stopLookingForEnemies(): void { this._lookingAroundForEnemies = false; }

    constructor(
        protected readonly player: Player,
        interfaces: BotInterfaceSpecifier<Locomotion, Body, Intention, Vision>,
        difficulty: Difficulty = Difficulty.Normal
    ) {
        super(player.game.botManager, interfaces);

        // holy fuck i love no multiple inheritance!!!
        // but making PlayerBot inheriting from Player has its own, worse problems
        // yes, doing this is also evil!
        const updatePlayer = player.update.bind(player);
        player.update = () => {
            updatePlayer();
            this.update();
        };

        this.game = player.game;
        this._fireButtonTimer = new CountdownTimer(this.game);
        this._altFireButtonTimer = new CountdownTimer(this.game);
        this._interactButtonTimer = new CountdownTimer(this.game);
        this._c4ButtonTimer = new CountdownTimer(this.game);
        this._reloadButtonTimer = new CountdownTimer(this.game);
        this._upButtonTimer = new CountdownTimer(this.game);
        this._downButtonTimer = new CountdownTimer(this.game);
        this._leftButtonTimer = new CountdownTimer(this.game);
        this._rightButtonTimer = new CountdownTimer(this.game);

        this.difficulty = difficulty;
        this._squad = undefined;
        this._squadFormationError = -1;
        this._hasBrokenFormation = false;
        this._attentionFocusEntity = undefined;
        this._lookingAroundForEnemies = false;
        this._delayedNotices = [];

        this.getVisionInterface().forgetAllKnownEntities();
    }

    override reset(): void {
        super.reset();

        this._attentionFocusEntity = undefined;
        for (const notice of this._delayedNotices) {
            // @ts-expect-error destructor
            notice.who = undefined;
        }
        this._delayedNotices.length = 0;
    }

    getEntity(): Player { return this.player; }

    /**
     * Precondition: If `target` is an `InventoryItem`, it needs to be in the
     * inventory
     */
    protected weaponSwitch(target: number | InventoryItem): void {
        const inventory = this.getEntity().inventory;

        if (typeof target === "number") {
            inventory.setActiveWeaponIndex(target);
            return;
        }

        if (target !== inventory.activeWeapon) {
            inventory.setActiveWeaponIndex(inventory.weapons.indexOf(target));
        }
    }

    equipBestWeaponForThreat(who?: KnownEntity): void {
        const ent = this.getEntity();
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
                const capacity = (
                    ent.hasPerk(PerkIds.ExtendedMags)
                        ? primary.definition.extendedCapacity
                        : undefined
                ) ?? primary.definition.capacity;

                if (primary.ammo < capacity) {
                    ent.inventory.setActiveWeaponIndex(0);
                    return;
                }
            }

            if (secondary !== undefined) {
                const capacity = (
                    ent.hasPerk(PerkIds.ExtendedMags)
                        ? secondary.definition.extendedCapacity
                        : undefined
                ) ?? secondary.definition.capacity;

                if (secondary.ammo < capacity) {
                    ent.inventory.setActiveWeaponIndex(1);
                    return;
                }
            }

            // nothing to reload, and nothing to do
            return;
        }

        if (primary !== undefined && primary.ammo <= 0) {
            primary = undefined;
        }

        if (secondary !== undefined && secondary.ammo <= 0) {
            secondary = undefined;
        }

        this.weaponSwitch(primary ?? secondary ?? melee);
    }

    getDesiredAttackRange(): number {
        const myWeapon = this.player.activeItem;

        // TODO grenades

        if (myWeapon.isMelee) {
            // see comment in maxAttackRange
            return myWeapon.definition.radius * 2 * this.player.sizeMod + 4;
        }

        if (myWeapon.isGun) {
            // scale it based on weapon range
            // FIXME this ignores spread and other factors
            return myWeapon.definition.ballistics.range * 0.5;
        }

        return 50;
    }

    getMaxAttackRange(): number {
        const myWeapon = this.player.activeItem;

        // TODO grenades

        if (myWeapon.isMelee) {
            // quick & dirty calc; take the diameter of the melee circle,
            // and add on some padding to account for the fact that melees are
            // offset
            return myWeapon.definition.radius * 2 * this.player.sizeMod + 4;
        }

        // this isn't accurate, but it means bots will at least return fire
        // instead of standing around looking like morons
        return Infinity;
    }

    getDistanceBetween(other: GameObject | Vector): number {
        return Geometry.distance(
            this.player.position,
            other instanceof BaseGameObject ? other.position : other
        );
    }

    isDistanceLessThan(other: GameObject | Vector, dist: number): boolean {
        return Geometry.distanceSquared(
            this.player.position,
            other instanceof BaseGameObject ? other.position : other
        ) < dist ** 2;
    }

    isDistanceMoreThan(other: GameObject | Vector, dist: number): boolean {
        return Geometry.distanceSquared(
            this.player.position,
            other instanceof BaseGameObject ? other.position : other
        ) > dist ** 2;
    }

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

    isSquadmate(who?: PlayerBot): boolean {
        return this._squad !== undefined
            && who !== undefined
            && this.getSquad() === who.getSquad();
    }

    /**
     * - `0` = no threat
     * - `1` = immediate & deadly danger
     */
    getThreatDanger(threat?: GameplayEntity): number {
        if (threat === undefined) return 0;

        if (threat.isPlayer) {
            if (threat.dead) return 0;
            if (threat.downed) return 0.01;
            // the player themselves is not a threat, but downed = teammates

            const armorScore = Numeric.clamp(
                (threat.inventory.vest?.damageReduction ?? 0) + (threat.inventory.helmet?.damageReduction ?? 0),
                0, 1
            );
            // TODO find better metrics? for now, base it on armor

            // base threat level of 1/5, then add on the armor stuff
            return armorScore * 0.8 + 0.2;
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

        const maxLookInterval = 1e3;

        const known = this.getVisionInterface().getPrimaryKnownThreat();

        if (known?.target !== undefined) {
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
            if (this.isLineOfFireClear(target)) {
                const toThreat = Vec.sub(target.position, this.player.position);
                const threatRange = Vec.normalizeInPlace(toThreat);

                const error = threatRange * 0.5; // === sin(π / 6);
                const aimSpot = Vec.addInPlace(Vec.create(randomFloat(-error, error), randomFloat(-error, error)), target.position);
                this.getBodyInterface().aimTowards(
                    aimSpot,
                    LookAtPriorityType.Important,
                    1e3,
                    undefined,
                    "Turning around to find threat behind us"
                );
                return;
            }

            const myArea = this.player.lastNavArea;
            if (myArea !== undefined) {
                // look towards the last area we saw the threat in
                let closeArea: NavArea | undefined;
                let closeRangeSq = Infinity;
                const targetPos = target.position;

                for (const area of myArea.navMesh.collectAreasInRadius(this.player.position, 50)) {
                    const closestPt = area.getClosestPointOnArea(targetPos);

                    const rangeSq = Geometry.distanceSquared(closestPt, targetPos);
                    if (rangeSq < closeRangeSq) {
                        closeArea = area;
                        closeRangeSq = rangeSq;
                    }
                }

                if (closeArea !== undefined) {
                    const gazeSpot = Vec.create(0, 0);
                    // try not to look into walls lol
                    for (let i = 0; i < 10; ++i) {
                        closeArea.getRandomPoint(gazeSpot);

                        if (this.getVisionInterface().isLineOfSightClear(gazeSpot)) {
                            this.getBodyInterface().aimTowards(
                                gazeSpot,
                                LookAtPriorityType.Important,
                                maxLookInterval,
                                undefined,
                                "Looking toward potentially visible area near known—but—hidden threat"
                            );
                            return;
                        }
                    }

                    if (nbDebugVision) {
                        Logger.log(
                            `${this.game.now}: ${this.id} can't find LoS to known—but—hidden entity`
                        );
                    }
                } else if (nbDebugVision) {
                    Logger.log(
                        `${this.game.now}: ${this.id} no potential area for known—but—hidden entity`
                    );
                }
            }
        }
    }

    isThreatFiringAtMe(who: GameplayEntity): boolean {
        if (!this.isThreatAimingAtMe(who)) return false;

        if (who.isPlayer) {
            return who.attacking;
        }

        return false;
    }

    /**
     * @param tolerance In radians
     */
    isThreatAimingAtMe(who: GameplayEntity, tolerance = 0.65): boolean {
        // const to = Vec.sub(this.player.position, who.position);
        // const threatRange = Vec.normalizeInPlace(to);

        if (who.isPlayer) {
            return Math.abs(who.rotation - this.player.rotation) < tolerance;
        }

        return false;
    }

    // #region SimplePlayerInput

    pressFireButton(duration = -1): void {
        this.inputs |= InputButtons.Fire;
        this._fireButtonTimer.start(duration);
    }

    releaseFireButton(): void {
        this.inputs &= ~InputButtons.Fire;
        this._fireButtonTimer.invalidate();
    }

    pressAltFireButton(duration = -1): void {
        this.inputs |= InputButtons.AltFire;
        this._altFireButtonTimer.start(duration);
    }

    releaseAltFireButton(): void {
        this.inputs &= ~InputButtons.AltFire;
        this._altFireButtonTimer.invalidate();
    }

    pressInteractButton(duration = -1): void {
        this.inputs |= InputButtons.Interact;
        this._interactButtonTimer.start(duration);
    }

    releaseInteractButton(): void {
        this.inputs &= ~InputButtons.Interact;
        this._interactButtonTimer.invalidate();
    }

    pressC4Button(duration = -1): void {
        this.inputs |= InputButtons.C4;
        this._c4ButtonTimer.start(duration);
    }

    releaseC4Button(): void {
        this.inputs &= ~InputButtons.C4;
        this._c4ButtonTimer.invalidate();
    }

    pressReloadButton(duration = -1): void {
        this.inputs |= InputButtons.Reload;
        this._reloadButtonTimer.start(duration);
    }

    releaseReloadButton(): void {
        this.inputs &= ~InputButtons.Reload;
        this._reloadButtonTimer.invalidate();
    }

    pressUpButton(duration = -1): void {
        this.inputs |= InputButtons.Up;
        this._upButtonTimer.start(duration);
    }

    releaseUpButton(): void {
        this.inputs &= ~InputButtons.Up;
        this._upButtonTimer.invalidate();
    }

    pressDownButton(duration = -1): void {
        this.inputs |= InputButtons.Down;
        this._downButtonTimer.start(duration);
    }

    releaseDownButton(): void {
        this.inputs &= ~InputButtons.Down;
        this._downButtonTimer.invalidate();
    }

    pressLeftButton(duration = -1): void {
        this.inputs |= InputButtons.Left;
        this._leftButtonTimer.start(duration);
    }

    releaseLeftButton(): void {
        this.inputs &= ~InputButtons.Left;
        this._leftButtonTimer.invalidate();
    }

    pressRightButton(duration = -1): void {
        this.inputs |= InputButtons.Right;
        this._rightButtonTimer.start(duration);
    }

    releaseRightButton(): void {
        this.inputs &= ~InputButtons.Right;
        this._rightButtonTimer.invalidate();
    }

    // #endregion

    override update(): void {
        let inputs = 0;

        if (this.beginUpdate()) {
            super.update();

            if (!this._fireButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Fire;
            }

            if (!this._altFireButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.AltFire;
            }

            if (!this._interactButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Interact;
            }

            if (!this._reloadButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Reload;
            }

            if (!this._upButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Up;
            }

            if (!this._downButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Down;
            }

            if (!this._leftButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Left;
            }

            if (!this._rightButtonTimer.isElapsed()) {
                this.inputs |= InputButtons.Right;
            }

            this.prevInputs = this.inputs;
            inputs = this.inputs;

            this.endUpdate();
        } else {
            this.getBodyInterface().update();

            inputs = this.prevInputs | this.inputs;
        }

        // translate inputs into the correct Player::
        // attributes
        // TODO support more actions through this api?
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

        this.player.processInputs(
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
        this.inputs = 0;
    }

    isLineOfFireClear(from: Vector, target?: Vector | GameObject): boolean;
    isLineOfFireClear(target?: Vector | GameObject): boolean;
    isLineOfFireClear(
        arg0?: Vector | GameObject,
        arg1?: Vector | GameObject
    ): boolean {
        if (arg0 === undefined) return false;

        if (arg1 === undefined) {
            arg1 = arg0;
            arg0 = this.getBodyInterface().getEyePosition();
        }

        let traceResult: RaycastResponse<GameObject> | null;
        if (arg0 instanceof BaseGameObject) {
            traceResult = traceLine(
                this.game.grid,
                arg0.position,
                arg1 instanceof BaseGameObject ? arg1.position : arg1,
                e => e !== arg0 && e !== arg1 && ((e.isBuilding || e.isObstacle || e.isTFBuilding) ?? false),
                this.getEntity().layer,
                Layers.Adjacent
            );
        } else {
            traceResult = traceLine(
                this.game.grid,
                arg0,
                arg1 instanceof BaseGameObject ? arg1.position : arg1,
                e => e !== arg1 && ((e.isBuilding || e.isObstacle || e.isTFBuilding) ?? false),
                this.getEntity().layer,
                Layers.Adjacent
            );
        }

        return traceResult === null;
    }

    override destroy(): void {
        super.destroy();

        this._attentionFocusEntity = undefined;
        for (const notice of this._delayedNotices) {
            // @ts-expect-error destructor
            notice.who = undefined;
        }
        this._delayedNotices.length = 0;
    }
}
