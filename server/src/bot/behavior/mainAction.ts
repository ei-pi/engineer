import { FireMode, Layers } from "@common/constants";
import { Explosions } from "@common/definitions/explosions";
import { getMeleeHitbox, traceLine } from "@common/utils/gameHelpers";
import { Logger } from "@common/utils/logging";
import { Geometry } from "@common/utils/math";
import { random, randomBoolean } from "@common/utils/random";
import { tfBlockBullets } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import { ASSERT } from "@nav/debug";
import { NavDirType } from "@nav/direction";
import type { GunItem } from "../../inventory/gunItem";
import type { Player } from "../../objects/player";
import { Action } from "../action";
import { EventResultPriorityType, type ActionResult, type EventDesiredResult } from "../behavior";
import type { PlayerBot } from "../bot";
import { Difficulty } from "../bot";
import { QueryResult } from "../contextQuery";
import { nb_debug_path } from "../debugControl";
import type { PlayerDamageEvent, PlayerDeathEvent } from "../interfaces/botEventPropagator";
import type { GameplayEntity, KnownEntity } from "../knownEntity";
import { CountdownTimer } from "../util/countdownTimer";
import { BotDead } from "./botDead";
import { TacticalMonitor } from "./tacticalMonitor";
import type { MeleeItem } from "../../inventory/meleeItem";

export class MainAction extends Action<PlayerBot> {
    protected _aimErrorRadius: number;
    protected _aimErrorAngle: number;

    /**
     * Radians per ms
     */
    protected _turnRate: number;
    protected _lastAngle: number;

    protected _isWaitingForFullReload: boolean;

    protected _lastTouch: GameplayEntity | undefined;
    protected _lastTouchTime: number;

    protected _primaryThreat: KnownEntity | undefined;

    protected _weaponUsed?: GunItem | MeleeItem;
    protected _losTimer: CountdownTimer;
    protected _nextAttack: CountdownTimer;

    protected _dodgeDirection: NavDirType;
    protected _dodgeReevaluate: CountdownTimer;

    override initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined { return new TacticalMonitor(me); }

    constructor(actor: PlayerBot) {
        super(actor);

        this._aimErrorRadius = 0;
        this._aimErrorAngle = 0;
        this._turnRate = 0;
        this._lastAngle = 0;
        this._isWaitingForFullReload = false;
        this._lastTouch = undefined;
        this._lastTouchTime = 0;
        this._primaryThreat = undefined;
        this._dodgeDirection = NavDirType.NumDirections;

        this._losTimer = new CountdownTimer(actor.game);
        this._nextAttack = new CountdownTimer(actor.game);
        this._dodgeReevaluate = new CountdownTimer(actor.game);
    }

    override invokeKilled(info: PlayerDeathEvent): EventDesiredResult<PlayerBot> {
        return this.tryChangeTo(new BotDead(this.actor), EventResultPriorityType.Critical, "I died!");
    }

    override invokeInjured(info: PlayerDamageEvent): EventDesiredResult<PlayerBot> {
        this.actor.getVisionInterface().addKnownEntity(info.player);

        return this.tryContinue();
    }

    override invokeStuck(): EventDesiredResult<PlayerBot> {
        // wtf? no?
        // if (
        //     this._lastTouch !== undefined
        //     && me.game.now - this._lastTouchTime < 2e3
        // ) {
        //     this._lastTouch.damage({ amount: this._lastTouch.health * 4 });
        // }

        const me = this.actor;

        if (nb_debug_path) {
            const myPos = me.getPosition();
            Logger.log(
                `${me.game.now}: ${me.id} stuck at (${myPos.x.toFixed(4)}, ${myPos.y.toFixed(4)}) for ${me.getLocomotionInterface().getStuckDuration()}ms`
            );
        }

        const path = me.getCurrentPath();
        const curGoal = path?.getCurrentGoal();
        if (curGoal !== undefined) {
            if (nb_debug_path) {
                Logger.log(
                    `   goal: (${curGoal.pos.x.toFixed(4)}, ${curGoal.pos.y.toFixed(4)})`
                );
            }
        }

        // press a random combo of buttons to try and get unstuck
        me.pressRandomMovementKey();

        return this.tryContinue();
    }

    override invokeOtherKilled(victim: Player, info: PlayerDeathEvent): EventDesiredResult<PlayerBot> {
        // make sure we forget about this guy
        this.actor.getVisionInterface().forgetEntity(victim);

        // try to avenge squadmates?

        return this.tryContinue();
    }

    override onStart(): ActionResult<PlayerBot> {
        this._lastTouch = undefined;
        this._lastTouchTime = 0;
        this._aimErrorRadius = 0;
        this._aimErrorAngle = 0;
        this._turnRate = 0;
        this._lastAngle = 0;
        this._isWaitingForFullReload = false;

        if (this.actor.getEntity().dead) {
            return this.ChangeTo(new BotDead(this.actor), "I'm actually dead");
        }

        return this.Continue();
    }

    override update(interval: number): ActionResult<PlayerBot> {
        const me = this.actor;
        const ent = me.getEntity();
        const deltaAng = ent.rotation - this._lastAngle;
        this._turnRate = Math.abs(deltaAng / (interval + 1e-4));
        this._lastAngle = ent.rotation;

        me.updateLookingForEnemies();

        const vision = me.getVisionInterface();
        const threat = vision.getPrimaryKnownThreat();

        if (this._primaryThreat !== threat) {
            this._primaryThreat = threat;
            this._dodgeReevaluate.invalidate();
            this._dodgeDirection = NavDirType.NumDirections;
            this._losTimer.invalidate();
        }

        this.fireWeaponAtEnemy(me);
        this.dodge(me);

        return this.Continue();
    }

    override selectTargetPoint(me: PlayerBot, target: GameplayEntity): Vector {
        const ent = me.getEntity();

        const myWeapon = ent.activeItem;
        if (!myWeapon.isGun) return target.position;

        const targetCenter = target.position;
        const distToTarget = Geometry.distance(ent.position, target.position);

        if (distToTarget < 5) {
            return target.position;
        } else {
            const aimPoint = Vec.add(
                targetCenter,
                Vec.scale(
                    target.velocity,
                    distToTarget / myWeapon.definition.ballistics.speed
                )
            );

            return aimPoint;
        }
    }

    protected fireWeaponAtEnemy(me: PlayerBot): void {
        const selfEnt = me.getEntity();

        if (
            selfEnt.dead
            || selfEnt.downed
        ) return;

        const myWeapon = selfEnt.activeItem;

        // TODO teach them to use grenades
        if (myWeapon.isThrowable) return;

        // TODO proper 'barrage & reload'
        if (myWeapon.isGun && myWeapon.definition.shotsPerReload !== undefined) {
            if (myWeapon.ammo <= 0) {
                this._isWaitingForFullReload = true;
            }

            if (this._isWaitingForFullReload) {
                if (myWeapon.ammoNotFull()) {
                    return;
                }

                this._isWaitingForFullReload = false;
            }
        }

        const body = me.getBodyInterface();
        const vision = me.getVisionInterface();

        const threat = this._primaryThreat;
        const threatEnt = threat?.target;

        if (
            threatEnt === undefined
            || !threat?.isVisibleRecently()
            || me.getIntentionInterface().shouldAttack(me, threat) === QueryResult.No
        ) {
            return;
        }

        const isCheater = me.isCheating;

        if (!me.isLosClearToTarget(threatEnt)) {
            this._losTimer.reset();
            return;
        }

        if (this._weaponUsed !== myWeapon) {
            this._weaponUsed = myWeapon;
            this._nextAttack.start(-1);
        }

        if (myWeapon.isMelee) {
            if (!this._losTimer.hasStarted()) {
                this._losTimer.start(vision.getTriggerReactionTime() / 3);
            }

            if (
                getMeleeHitbox(selfEnt, myWeapon.definition)
                    .collidesWith(threatEnt.hitbox)
            ) {
                if (
                    !this._nextAttack.hasStarted()
                    || this._nextAttack.isElapsed()
                ) {
                    if (isCheater || this._losTimer.isElapsed()) {
                        this._nextAttack.start(body.applyTimingError(myWeapon.definition.cooldown));
                        me.pressFireButton();
                    }
                }
            } else {
                me.releaseFireButton();
            }

            return;
        }

        const threatRange = Geometry.distance(threatEnt.position, selfEnt.position);

        // actual head aiming is handled elsewhere, our job is to see if we're on-target

        // cheaters react instantly
        if (!isCheater) {
            if (
                body.isAimingOnTarget()
                && threatRange < me.getMaxAttackRange()
                && me.isLosClearToTarget(threatEnt)
            ) {
                if (!this._losTimer.hasStarted()) {
                    this._losTimer.start(vision.getTriggerReactionTime());
                }
            } else {
                this._losTimer.invalidate();
            }
        }

        if (
            isCheater
            || (
                this._losTimer.hasStarted()
                && this._losTimer.isElapsed()
            )
        ) {
            if (myWeapon.definition.fireMode !== FireMode.Single) {
                // spray for a bit
                me.pressFireButton(random(100, 600));
            } else {
                const onHitExplosion = myWeapon.definition.ballistics.onHitExplosion;
                if (onHitExplosion !== undefined) {
                    // try not to blow ourselves up on walls & things
                    const res = traceLine(
                        me.game.grid,
                        selfEnt.position,
                        Vec.addInPlace(
                            Vec.rotate(
                                Vec.create(1.1 * threatRange, 0),
                                selfEnt.rotation
                            ),
                            selfEnt.position
                        ),
                        tfBlockBullets(selfEnt),
                        selfEnt.layer,
                        Layers.Equal
                    );

                    if (res !== null) {
                        const radii = Explosions.fromString(onHitExplosion).radius;
                        if (
                            !res.object.isPlayer
                            && res.distance < (radii.min * 0.8 + radii.max * 0.2)
                        ) {
                            // we're probably gonna take a lotta damage from this,
                            // so don't fire
                            return;
                        }
                    }
                }

                if (
                    !this._nextAttack.hasStarted()
                    || this._nextAttack.isElapsed()
                ) {
                    this._nextAttack.start(body.applyTimingError(myWeapon.definition.fireDelay));
                    me.pressFireButton();
                }
            }
        }
    }

    protected selectCloserThreat(
        me: PlayerBot,
        threat1: KnownEntity,
        threat2: KnownEntity
    ): KnownEntity {
        const rangeSq1 = me.getRangeSquaredTo(threat1.target);
        const rangeSq2 = me.getRangeSquaredTo(threat2.target);

        if (rangeSq1 < rangeSq2) {
            return threat1;
        }

        return threat2;
    }

    override selectMoreDangerousThreat(
        me: PlayerBot,
        subject: GameplayEntity,
        threat1: KnownEntity,
        threat2: KnownEntity
    ): KnownEntity | undefined {
        const closerThreat = this.selectCloserThreat(me, threat1, threat2);

        const isImmediateThreat1 = me.isImmediateThreat(threat1);
        const isImmediateThreat2 = me.isImmediateThreat(threat2);

        // one is 'immediate' and the other is not
        if (isImmediateThreat1 !== isImmediateThreat2) {
            return isImmediateThreat1 ? threat1 : threat2;
        }

        // neither is 'immediate', pick the closest
        if (!isImmediateThreat1) {
            return closerThreat;
        }

        ASSERT(threat1.target !== undefined);
        ASSERT(threat2.target !== undefined);

        // both are 'immediate'? damn, we might be screwed
        // pick the guy who's shooting at me

        const firingAtMe1 = me.isThreatFiringAtMe(threat1.target);
        const firingAtMe2 = me.isThreatFiringAtMe(threat2.target);

        // one of them isn't shooting
        if (firingAtMe1 !== firingAtMe2) {
            return firingAtMe1 ? threat1 : threat2;
        }

        // both or neither are shooting; either way, pick closest
        return closerThreat;
    }

    override shouldAttack(me: PlayerBot, them: KnownEntity): QueryResult {
        return QueryResult.Yes;
    }

    override shouldHurry(me: PlayerBot): QueryResult {
        return QueryResult.Undefined;
    }

    override shouldRetreat(me: PlayerBot): QueryResult {
        const selfEnt = me.getEntity();

        if (selfEnt.invulnerable) {
            return QueryResult.No;
        }

        if (!selfEnt.game.teamMode) return QueryResult.Undefined;

        // make a tally of our nearby friends & foes
        let friendScore = 0;
        let foeScore = 0;

        me.getVisionInterface().forEachKnownEntity(ent => {
            const target = ent.target;
            if (target === undefined || target.dead) return true;

            const nearRange = 80;

            if (me.isRangeGreaterThan(target, nearRange)) {
                // too far away to affect us
                return true;
            }

            if (me.isFriend(target)) {
                // friend!
                friendScore += me.getThreatDanger(target);
                return true;
            }

            if (ent.wasEverVisible() && ent.timeSinceLastSeen < 3e3) {
                // a foe that we've seen in the last 3 seconds
                foeScore += me.getThreatDanger(target);
            }

            return true;
        });

        if (friendScore < foeScore) {
            return QueryResult.Yes;
        }

        return QueryResult.No;
    }

    protected dodge(me: PlayerBot): void {
        if (me.difficulty <= Difficulty.Easy) return;
        // too stupid to dodge

        const selfEnt = me.getEntity();

        if (selfEnt.invulnerable) return;
        // mwahaha

        if (me.getIntentionInterface().shouldHurry(me) === QueryResult.Yes) return;
        // too busy to dodge!

        const threat = this._primaryThreat;
        const threatEnt = threat?.target;

        if (threatEnt === undefined || !threat?.isVisibleRecently()) return;
        // nothing to dodge

        if (threatEnt.isPlayer) {
            if (!threatEnt.activeItem.isGun) {
                return;
                // not using a gun
            }

            if (threatEnt.activeItem.ammo === 0) {
                // no ammo
                return;
            }
        }

        const isShotClear = me.targetHasLosToMe(threatEnt);

        if (!isShotClear && Math.random() > 0.9) return;
        // can't hit me! (but sometimes, that's because our enemy is hiding behind a wall,
        // waiting to peek out… so leave a small chance to dodge)

        let dodgeChance = 0.05; // base 5% chance to dodge, just to make movement less predictable
        // but increase that chance if the threat is aiming and/or shooting at us

        if (me.isThreatAimingAtMe(threatEnt)) {
            dodgeChance = 0.4;

            if (me.isThreatFiringAtMe(threatEnt)) {
                dodgeChance = 0.8;
            }
        }

        if (Math.random() >= dodgeChance) return;

        if (
            !this._dodgeReevaluate.hasStarted()
            || this._dodgeReevaluate.isElapsed()
        ) {
            this._primaryThreat = threat;

            // TODO can make this slightly more advanced i.e. "dodging on reaction"
            const to = Vec.sub(threatEnt.position, selfEnt.position);
            Vec.normalizeInPlace(to);
            const vertical = Math.abs(to.y) > Math.abs(to.x);

            // pick a random perpendicular direction at random
            if (randomBoolean()) {
                if (vertical) {
                    this._dodgeDirection = NavDirType.West;
                } else {
                    this._dodgeDirection = NavDirType.North;
                }
            } else {
                if (vertical) {
                    this._dodgeDirection = NavDirType.East;
                } else {
                    this._dodgeDirection = NavDirType.South;
                }
            }

            this._dodgeReevaluate.start(random(300, 700));
        }

        me.moveInDirection(this._dodgeDirection);
    }

    override destroy(): void {
        super.destroy();

        this._weaponUsed = undefined;
        this._primaryThreat = undefined;
        // @ts-expect-error destructor
        this._losTimer = undefined;
        // @ts-expect-error destructor
        this._nextFire = undefined;
        // @ts-expect-error destructor
        this._dodgeReevaluate = undefined;
        this._lastTouch = undefined;
    }

    override getName(): string { return "MainAction"; }
}
