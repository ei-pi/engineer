import { GameConstants, PlayerActions } from "@common/constants";
import { Geometry } from "@common/utils/math";
import { DefinitionType } from "@common/utils/objectDefinitions";
import { random, randomBoolean, randomFloat } from "@common/utils/random";
import { type Vector } from "@common/utils/vector";
import { ChasePath } from "@nav/path/chasePath";
import { makePathCost } from "@nav/path/functors";
import { type PathCost } from "@nav/path/path";
import { PathFollower } from "@nav/path/pathFollow";
import { RouteType } from "@nav/pathfind";
import type { PlayerAction } from "../../inventory/action";
import type { MeleeItem } from "../../inventory/meleeItem";
import { Action } from "../action";
import type { ActionResult } from "../behavior";
import { Difficulty, PlayerBot } from "../bot";
import type { GameplayEntity } from "../knownEntity";
import { CountdownTimer } from "../util/countdownTimer";

export class MeleeAttack extends Action<PlayerBot> {
    _giveUpRange: number;
    _chasePath: UnstableChasePath;

    // throttle path updates significantly to prevent excessively good melee-locking
    _chaseUpdateTimer: CountdownTimer;

    _reevalChaseTimer: CountdownTimer;

    /**
     * For a given bot, determine how often it updates its chase path. This is to ensure
     * bots are not too good at melee locking
     */
    static getMeleeLockInterval(bot: PlayerBot): number {
        switch (bot.difficulty) {
            case Difficulty.Easy: return 500;
            case Difficulty.Normal: return 350;
            case Difficulty.Hard: return 250;
            case Difficulty.Expert: return 200;
            case Difficulty.Cheating: return 0;
        }

        return 200;
    }

    // if true, base the giveUpRange on the currentWeapon
    // otherwise, use the range given in the ctor
    _dynamicRange: boolean;
    _currentWeapon?: MeleeItem;

    constructor(actor: PlayerBot, giveUpRange?: number) {
        super(actor);

        this._chasePath = new UnstableChasePath(actor.game.map.navMesh, true);
        this._chaseUpdateTimer = new CountdownTimer(actor.game);
        this._reevalChaseTimer = new CountdownTimer(actor.game);
        this._currentWeapon = undefined;
        this._giveUpRange = giveUpRange ?? -1;
        this._dynamicRange = giveUpRange === undefined;
    }

    override onStart(priorAction?: Action<PlayerBot>): ActionResult<PlayerBot> {
        this._chasePath.setMinLookaheadRange(this.actor.getDesiredPathLookaheadRange());
        this.actor.releaseFireButton();
        this.actor.switchTo(2, true);

        return super.onStart(priorAction);
    }

    override onEnd(nextAction?: Action<PlayerBot>): void {
        this.actor.releaseFireButton();

        return super.onEnd(nextAction);
    }

    override update(): ActionResult<PlayerBot> {
        const me = this.actor;

        const threat = me.getVisionInterface().getPrimaryKnownThreat();

        if (threat === undefined) return this.Done("No threat");

        const selfMelee = me.inventory.getWeapon(2);
        if (selfMelee === undefined) {
            return this.Done("We don't actually have a melee weapon");
        }

        if (this._dynamicRange) {
            if (this._currentWeapon !== selfMelee) {
                this._currentWeapon = selfMelee;
                this._giveUpRange = PlayerBot.getDesiredRangeForWeapon(selfMelee) * 2;
            }
        }

        if (me.isDistanceMoreThan(threat.lastKnownPosition, this._giveUpRange)) {
            return this.Done("Threat is too far away for a melee attack");
        }

        if (!this._reevalChaseTimer.hasStarted() || this._reevalChaseTimer.isElapsed()) {
            this._reevalChaseTimer.start(random(300, 700));

            const threatEnt = threat.target;
            // for players with guns, we should consider aborting if there's a chance of us getting shot
            // namely, if we are in front of the muzzle and the gun has ammo
            let reload: PlayerAction | undefined;
            if (
                threatEnt.isPlayer
                && threatEnt.activeItem.category === DefinitionType.Gun
                // check ammo
                && !threatEnt.activeItem.ammoEmpty()
                && (
                    // reloading and will finish doing so in less than 800 (heuristic) ms
                    ((reload = threatEnt.getAction()), reload?.type === PlayerActions.Reload)
                    && (reload.startTime + reload.time - me.game.now < 800)
                )
            ) {
                // check muzzle
                // to simplify, ignore left/right offset, and pretend the target is aiming at us

                const definition = threatEnt.activeItem.definition;
                const effectiveLength = definition.length * threatEnt.sizeMod;
                const selfRadius = me.sizeMod * GameConstants.player.radius;

                if (
                    Geometry.distanceSquared(me.position, threatEnt.position) >= (effectiveLength + selfRadius) ** 2
                ) {
                    // we are in front of the muzzle
                    // flip a coin to abort, or if they're quite faster than us

                    if (threatEnt.calculateSpeed() >= 1.1 * me.calculateSpeed() || randomBoolean()) {
                        return this.Done("Aborting chase due to possibility of getting shot");
                    }
                }
            }
        }

        if (
            me.isCheating
            || !this._chaseUpdateTimer.hasStarted()
            || this._chaseUpdateTimer.isElapsed()
        ) {
            this._chasePath.refreshPath(
                me,
                threat.target,
                makePathCost(me, RouteType.Fastest, { allowIndestructibles: false }),
                me.isCheating ? undefined : threat.target.position
                // we basically sabotage the pathing here
                // people tend to walk in straight lines a lot more than they think
                // so even if the path isn't being updated (as per the whole
                // "chase update timer" thing), it's still accurate, which makes bots way
                // too good at melee-locking
            );

            this._chaseUpdateTimer.start(randomFloat(0.9, 1.1) * MeleeAttack.getMeleeLockInterval(me));
        }
        this._chasePath.update(me);

        return this.Continue();
    }

    override destroy(): void {
        super.destroy();

        this._chasePath.destroy();
        // @ts-expect-error destructor
        this._chasePath = undefined;

        // @ts-expect-error destructor
        this._chaseUpdateTimer = undefined;

        // @ts-expect-error destructor
        this._reevalChaseTimer = undefined;

        this._currentWeapon = undefined;
    }

    override getName(): string { return "MeleeAttack"; }
}

// basically just makes 'refreshPath' publicly visible. that way, there's the
// choice to not update the path to the target, hence 'unstable'
class UnstableChasePath extends ChasePath {
    override refreshPath(bot: PlayerBot, subject?: GameplayEntity, cost?: PathCost, predictedSubjectPos?: Vector): void {
        super.refreshPath(bot, subject, cost, predictedSubjectPos);
    }

    override update(bot: PlayerBot, subject?: GameplayEntity, cost?: PathCost, predictedSubjectPos?: Vector): void {
        // bypass ChasePath#update, because we don't want to call refreshPath
        PathFollower.prototype.update.call(this, bot);
    }
}
