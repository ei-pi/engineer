import { FireMode, Layers } from "@common/constants";
import { Explosions } from "@common/definitions/explosions";
import { TFBuildingType, TFSentryConstants } from "@common/definitions/tf/tfConstants";
import { getMeleeHitbox, traceLine } from "@common/utils/gameHelpers";
import { Logger } from "@common/utils/logging";
import { Geometry, Numeric } from "@common/utils/math";
import { random, randomBoolean } from "@common/utils/random";
import { tfBlockBullets } from "@common/utils/traceFilters";
import { Vec, type Vector } from "@common/utils/vector";
import { NavDirType } from "@nav/direction";
import type { GunItem } from "../../inventory/gunItem";
import type { MeleeItem } from "../../inventory/meleeItem";
import type { Player } from "../../objects/player";
import type { TFBuildingForType } from "../../objects/tfBuilding";
import { Action } from "../action";
import { EventResultPriorityType, type ActionResult, type EventDesiredResult } from "../behavior";
import { Difficulty, PlayerBot } from "../bot";
import { Defenses, QueryResult, type DefenseResult } from "../contextQuery";
import { nb_debug_path } from "../debugControl";
import type { PlayerDamageEvent, PlayerDeathEvent } from "../interfaces/botEventPropagator";
import type { GameplayEntity, KnownEntity } from "../knownEntity";
import { CountdownTimer } from "../util/countdownTimer";
import { BotDead } from "./botDead";
import { SeekNavArea } from "./seekNavArea";
import { TacticalMonitor } from "./tacticalMonitor";

export class MainAction extends Action<PlayerBot> {
    protected _isWaitingForFullReload: boolean;

    protected _primaryThreat: KnownEntity | undefined;

    protected _weaponUsed?: GunItem | MeleeItem;
    protected _losTimer: CountdownTimer;
    protected _nextAttack: CountdownTimer;

    protected _dodgeDirection: NavDirType;
    protected _dodgeReevaluate: CountdownTimer;

    override initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined { return new TacticalMonitor(me); }

    constructor(actor: PlayerBot) {
        super(actor);

        this._isWaitingForFullReload = false;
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
        const me = this.actor;

        if (nb_debug_path) {
            const myPos = me.getPosition();
            Logger.log(
                `${me.game.now}: ${me.botId} stuck at (${myPos.x.toFixed(4)}, ${myPos.y.toFixed(4)}) for ${me.getLocomotionInterface().getStuckDuration()}ms`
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
        this._isWaitingForFullReload = false;

        if (this.actor.dead) {
            return this.ChangeTo(new BotDead(this.actor), "I'm actually dead");
        }

        return this.Continue();
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;

        if (
            me.lastNavArea === undefined
            && me.game.map.navMesh.getClosestNavArea(me.position) === undefined
        ) {
            return this.SuspendFor(new SeekNavArea(me), "Outside nav mesh, with no previous area to fall back to");
        }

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
        const ent = me;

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
        if (
            me.dead
            || me.downed
        ) return;

        const myWeapon = me.activeItem;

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
            if (this._losTimer.hasStarted()) {
                this._losTimer.reset();
            } else {
                this._losTimer.start(vision.getTriggerReactionTime());
            }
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
                getMeleeHitbox(me, myWeapon.definition)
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

        const threatRange = Geometry.distance(threatEnt.position, me.position);

        // actual head aiming is handled elsewhere, our job is to see if we're on-target

        // cheaters react instantly
        if (!isCheater) {
            if (
                body.isAimingOnTarget()
                && threatRange < me.getMaxRangeForWeapon()
                && me.isLosClearToTarget(threatEnt)
            ) {
                const triggerTime = vision.getTriggerReactionTime();
                if (!this._losTimer.hasStarted()) {
                    this._losTimer.start(triggerTime);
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
                if (me.noslow.noWeaponDelaysActive()) {
                    me.pressFireButton(random(100, 600));
                }
            } else {
                const onHitExplosion = myWeapon.definition.ballistics.onHitExplosion;
                if (onHitExplosion !== undefined) {
                    // try not to blow ourselves up on walls & things
                    const res = traceLine(
                        me.game.grid,
                        me.position,
                        Vec.addInPlace(
                            Vec.rotate(
                                Vec.create(1.1 * threatRange, 0),
                                me.rotation
                            ),
                            me.position
                        ),
                        tfBlockBullets(me),
                        me.layer,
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
                    (
                        !this._nextAttack.hasStarted()
                        || this._nextAttack.isElapsed()
                    )
                    && !me.noslow.executingNoslow
                    && me.noslow.noWeaponDelaysActive()
                ) {
                    this._nextAttack.start(body.applyTimingError(myWeapon.definition.fireDelay));
                    me.noslow.fireNoslowWeapon();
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

    override shouldBeDefensive(me: PlayerBot): DefenseResult {
        const threat = me.getVisionInterface().getPrimaryThreat();
        if (threat === undefined) return Defenses.noOpinion();

        const threatEnt = threat.target;

        if (me.invulnerable) return Defenses.dontDefend();
        if (threatEnt.isPlayer && threatEnt.invulnerable) return Defenses.retreat();

        const selfProtection = Numeric.clamp(
            me.protectionMult(),
            0, 1
        );

        let threatProtection = 0;

        if (threatEnt.isPlayer) {
            threatProtection = Numeric.clamp(
                threatEnt.protectionMult(),
                0, 1
            );
        } else {
            threatProtection = threatEnt.castTo(TFBuildingType.Sentry)?.isWrangled
                ? 1 - TFSentryConstants.wranglerDamageMod
                : 0;
        }

        const selfEhp = me.health / (1 - selfProtection);
        const threatEhp = threatEnt.health / (1 - threatProtection);

        const hpDisadvantage = (threatEhp - selfEhp) / selfEhp;

        const enemyDesiredRange = threatEnt.isPlayer
            ? PlayerBot.getLongestDesiredRange(threatEnt)
            : TFSentryConstants.detectionRadius;

        const inEnemyRange = me.isRangeLessThan(threatEnt.position, enemyDesiredRange);
        const enemyHasLos = me.targetHasLosToMe(threatEnt);

        let disadvantageThreshold: number;
        let advantageThreshold: number;
        let ehpLowThreshold: number;
        let ehpHighThreshold: number;

        // heuristic magic numbers
        if (inEnemyRange) {
            if (enemyHasLos) {
                disadvantageThreshold = 0.2;
                advantageThreshold = -0.5;
                ehpLowThreshold = 70;
                ehpHighThreshold = 170;
            } else {
                disadvantageThreshold = 0.25;
                advantageThreshold = -0.45;
                ehpLowThreshold = 60;
                ehpHighThreshold = 150;
            }
        } else {
            if (enemyHasLos) {
                disadvantageThreshold = 0.4;
                advantageThreshold = -0.4;
                ehpLowThreshold = 50;
                ehpHighThreshold = 130;
            } else {
                disadvantageThreshold = 0.6;
                advantageThreshold = -0.2;
                ehpLowThreshold = 30;
                ehpHighThreshold = 110;
            }
        }

        // console.log(`${selfEhp.toFixed(2)} < ${ehpLowThreshold.toFixed(2)}: ${selfEhp < ehpLowThreshold ? styleText("red", "Yes") : styleText("green", "No")}`);
        // console.log(`${hpDisadvantage.toFixed(2)} > ${disadvantageThreshold.toFixed(2)}: ${hpDisadvantage > disadvantageThreshold ? styleText("red", "Yes") : styleText("green", "No")}`);
        // console.log(`${selfEhp.toFixed(2)} > ${ehpHighThreshold.toFixed(2)}: ${selfEhp > ehpHighThreshold ? styleText("green", "Yes") : styleText("red", "No")}`);
        // console.log(`${hpDisadvantage.toFixed(2)} < ${advantageThreshold.toFixed(2)}: ${hpDisadvantage < advantageThreshold ? styleText("green", "Yes") : styleText("red", "No")}`);

        let disadvantages = 0;
        if (selfEhp < ehpLowThreshold) ++disadvantages;
        if (hpDisadvantage > disadvantageThreshold) ++disadvantages;

        if (disadvantages > 0) {
            return { defend: QueryResult.Yes, retreat: disadvantages === 2 ? QueryResult.Yes : QueryResult.Undefined };
        }

        let advantages = 0;
        if (selfEhp > ehpHighThreshold) ++advantages;
        if (hpDisadvantage < advantageThreshold) ++advantages;

        return { defend: advantages > 1 ? QueryResult.No : QueryResult.Undefined, retreat: QueryResult.No };
    }

    protected dodge(me: PlayerBot): void {
        if (me.difficulty <= Difficulty.Easy) return;
        // too stupid to dodge

        if (me.invulnerable) return;
        // mwahaha

        if (me.getIntentionInterface().shouldHurry(me) === QueryResult.Yes) return;
        // too busy to dodge!

        const threat = this._primaryThreat;

        if (!threat?.isVisibleRecently()) return;
        // nothing to dodge
        const threatEnt = threat.target;

        if (threatEnt.isPlayer) {
            if (
                !threatEnt.activeItem.isGun // not using a gun
                || threatEnt.activeItem.ammo <= 0 // no ammo
            ) {
                return;
            }
        } else {
            if (
                threatEnt.tag !== TFBuildingType.Sentry // not a sentry
                || (threatEnt as TFBuildingForType<TFBuildingType.Sentry>).ammo <= 0 // no bullets
            ) {
                return;
            }
        }

        const hasLos = me.targetHasLosToMe(threatEnt);
        if (!hasLos && Math.random() > 0.9) return;
        // can't hit me! (but sometimes, that's because our enemy is hiding behind a wall,
        // waiting to peek out… so leave a small chance to dodge)

        let dodgeChance = 0.05; // base 5% chance to dodge, just to make movement less predictable
        // but increase that chance if the threat is aiming and/or shooting at us

        if (hasLos && me.isThreatAimingAtMe(threatEnt)) {
            dodgeChance = 0.4;

            if (me.isThreatFiringAtMe(threatEnt)) {
                dodgeChance = 0.8;
            }
        }

        if (threatEnt.isPlayer && threatEnt.activeItem.isGun) {
            const gun = threatEnt.activeItem;

            const gunDamage = gun.definition.ballistics.damage * (gun.definition.bulletCount ?? 1);
            const margin = 0.9;

            // close to 1 htk, increase dodging chance
            if (gunDamage * (1 - this.actor.protectionMult()) >= this.actor.health * margin) {
                dodgeChance = Math.sqrt(dodgeChance);
            }
        }

        if (Math.random() >= dodgeChance) return;

        if (
            !this._dodgeReevaluate.hasStarted()
            || this._dodgeReevaluate.isElapsed()
        ) {
            this._primaryThreat = threat;

            // TODO can make this slightly more advanced i.e. "dodging on reaction"
            const to = Vec.sub(threatEnt.position, me.position);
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
    }

    override getName(): string { return "MainAction"; }
}
