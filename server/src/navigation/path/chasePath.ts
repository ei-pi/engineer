import { Logger } from "@common/utils/logging";
import { Geometry } from "@common/utils/math";
import { Vec, type Vector } from "@common/utils/vector";
import type { PlayerBot } from "../../bot/bot";
import { nb_debug_path } from "../../bot/debugControl";
import type { GameplayEntity } from "../../bot/knownEntity";
import { CountdownTimer } from "../../bot/util/countdownTimer";
import { ASSERT } from "../../utils/debug";
import type { NavDirType } from "../direction";
import type { NavArea } from "../navArea";
import type { NavMesh } from "../navMesh";
import { MoveToFailureReason, type PathCost } from "./path";
import { PathFollower } from "./pathFollow";

/**
 * Extension of a {@link PathFollower} that periodically recomputes itself
 * based on a target entity. As its name implies, meant for when we are
 * chasing someone/something which is itself moving
 */
export class ChasePath extends PathFollower {
    protected _leadSubject: boolean;

    /**
     * Throttle re-pathing if last path attempt failed
     */
    protected readonly _failTimer: CountdownTimer;
    /**
     * Require a minimum time between re-paths
     */
    protected readonly _throttleTimer: CountdownTimer;
    protected readonly _lifetimeTimer: CountdownTimer;

    /**
     * The subject used to compute the current/last path. Reference
     */
    protected _lastPathSubject: GameplayEntity | undefined;

    constructor(navMesh: NavMesh, leadSubject = false) {
        super(navMesh);

        const game = navMesh.map.game;
        this._failTimer = new CountdownTimer(game);
        this._throttleTimer = new CountdownTimer(game);
        this._lifetimeTimer = new CountdownTimer(game);

        this._lastPathSubject = undefined;
        this._leadSubject = leadSubject;
    }

    /**
     * Range where movement leading begins—beyond this, just head right for the subject
     */
    getLeadRadius(): number { return 46; }

    getMaxPathLength(): number { return 0; /* no limit */ }

    /**
     * Try to cutoff our chase subject, knowing our relative positions and velocities
     */
    predictSubjectPosition(bot: PlayerBot, subject: GameplayEntity): Vector {
        const mover = bot.getLocomotionInterface();
        const subjectPos = subject.position;

        const to = Vec.sub(subjectPos, bot.getPosition());
        const rangeSq = Vec.squaredLength(to);

        if (rangeSq > this.getLeadRadius() ** 2) {
            // too far; don't lead
            return subjectPos;
        }

        const range = Vec.normalizeInPlace(to);
        const leadTime = 500 + (range / (mover.getRunSpeed() + 1e-4));

        const lead = Vec.scale(subject.velocity, leadTime);

        if (Vec.dotProduct(to, lead) < 0) {
            // the subject is moving towards us, only pay attention
            // to the perpendicular component of their movement
            const dir = Vec.normalize(lead);
            const perp = Vec.create(-dir.y, dir.x);

            const enemySpeed = Vec.dotProduct(lead, perp);
            Vec.scaleInto(lead, perp, enemySpeed);
        }

        const pathTarget = Vec.add(subjectPos, lead);
        if (Vec.squaredLength(lead) > 3.3) {
            // don't lead through walls
            const [canTraverse, failure] = mover.isPotentiallyTraversableSlow(subjectPos, pathTarget, false);
            if (!canTraverse) {
                Vec.copyInto(pathTarget, failure.position);
            }
        }

        // is this really needed? what does it solve?
        // const leadArea = this.navMesh.getClosestNavArea(pathTarget);

        // if (leadArea === undefined) {
        //     return subjectPos;
        // }

        return pathTarget;
    }

    /**
     * Return true if situation has changed enough to warrant recomputing the current path
     */
    isRepathNeeded(bot: PlayerBot, subject: GameplayEntity): boolean {
        // the closer we get, the more accurate we should be
        const to = Geometry.distance(subject.position, bot.getPosition());

        const minTolerance = 2.25;
        const toleranceRate = 0.09;

        const tolerance = minTolerance + toleranceRate * to;
        return Geometry.distanceSquared(subject.position, this.getEndPosition()) > tolerance ** 2;
    }

    /**
     * How long this chase path should live, in ms. After this path 'dies',
     * a recalculation is forced
     */
    getLifetime(): number { return 0; /* infinite duration */ }

    override update(
        bot: PlayerBot,
        subject?: GameplayEntity,
        cost?: PathCost,
        predictedSubjectPos?: Vector
    ): void {
        this.refreshPath(bot, subject, cost, predictedSubjectPos);
        super.update(bot);
    }

    protected refreshPath(
        bot: PlayerBot,
        subject?: GameplayEntity,
        cost?: PathCost,
        predictedSubjectPos?: Vector
    ): void {
        DEBUG: ASSERT(cost !== undefined, "Cannot refresh a ChasePath with an 'undefined' cost function");

        if (subject === undefined) {
            if (nb_debug_path) {
                Logger.log(`${this.navMesh.map.game.now} Bot #${bot.botId}: ChasePath#refreshPath failed: No subject.`);
            }
            return;
        }

        if (this._failTimer.hasStarted() && !this._failTimer.isElapsed()) {
            if (nb_debug_path) {
                Logger.log(`${this.navMesh.map.game.now} Bot #${bot.botId}: ChasePath#refreshPath failed: Fail timer not elapsed.`);
            }

            return;
        }

        let doRepath = false;
        if (subject !== this._lastPathSubject) {
            // changed subject, repath immediately

            if (nb_debug_path) {
                Logger.log(
                    `${this.navMesh.map.game.now} Bot #${bot.botId}: Chase path changed subject changed. (from ${this._lastPathSubject?.id} to ${subject.id})`
                );
            }

            this.invalidate();
            doRepath = true;
            this._failTimer.invalidate();
        }

        if (
            this.isValid()
            && this._lifetimeTimer.hasStarted()
            && this._lifetimeTimer.isElapsed()
        ) {
            this.invalidate();
            doRepath = true;
        }

        if (
            doRepath
            || !this.isValid()
            || this.isRepathNeeded(bot, subject)
        ) {
            // try a new path

            let isPath = false;
            let pathTarget = subject.position;

            if (this._leadSubject) {
                pathTarget = predictedSubjectPos ?? this.predictSubjectPosition(bot, subject);
                isPath = this.computeToPos(bot, pathTarget, cost, this.getMaxPathLength());
            } else if (subject.lastNavArea !== undefined) {
                isPath = this.computeToEntity(bot, subject, cost, this.getMaxPathLength());
            } else {
                isPath = this.computeToPos(bot, pathTarget, cost, this.getMaxPathLength());
            }

            if (isPath) {
                if (nb_debug_path) {
                    Logger.log(
                        `${this.navMesh.map.game.now} Bot #${bot.botId}: REPATH`
                    );
                }

                this._lastPathSubject = subject;

                const minRepathInterval = 500;
                this._throttleTimer.start(minRepathInterval);

                const lifetime = this.getLifetime();
                if (lifetime > 0) {
                    this._lifetimeTimer.start(lifetime);
                } else {
                    this._lifetimeTimer.invalidate();
                }
            } else {
                // can't reach subject
                // throttle retry based on range
                this._failTimer.start(0.5 * bot.getRangeTo(subject));
                bot.onMoveToFailure(this, MoveToFailureReason.NoPathExists);

                if (nb_debug_path) {
                    Logger.log(
                        `${this.navMesh.map.game.now} Bot #${bot.botId}: REPATH FAILED`
                    );
                }

                // if the 'moveToFail' creates a new path, don't invalidate it
                if (this.getAge() > 0) {
                    this.invalidate();
                }
            }
        }
    }

    override invalidate(): void {
        this._throttleTimer.invalidate();
        this._lifetimeTimer.invalidate();
        super.invalidate();
    }

    override destroy(): void {
        super.destroy();

        this._lastPathSubject = undefined;
        // @ts-expect-error destructor
        this._failTimer = undefined;
        // @ts-expect-error destructor
        this._throttleTimer = undefined;
        // @ts-expect-error destructor
        this._lifetimeTimer = undefined;
    }
}

export class DirectChasePath extends ChasePath {
    override update(
        bot: PlayerBot,
        subject?: GameplayEntity,
        cost?: PathCost,
        predictedSubjectPos?: Vector
    ): void {
        DEBUG: ASSERT(predictedSubjectPos === undefined, "DirectChasePath#update: 'predictedSubjectPos' isn't 'undefined'");
        DEBUG: ASSERT(subject !== undefined, "DirectChasePath#update: 'subject' is 'undefined'");

        const [pathClear, predictedPos] = this.tryDirectChase(bot, subject);

        if (!pathClear) {
            // damn. use regular pathing logic…
            super.update(bot, subject, cost, predictedPos);
        }

        this.notifyVictim(bot, subject);
    }

    notifyVictim(bot: PlayerBot, victim: GameplayEntity): void {
        if (!victim.isPlayer) return;

        bot.manager.forPlayer(victim)?.onPursuedBy(bot);
    }

    /**
     * If there is nothing between us and our victim, run directly at them
     */
    tryDirectChase(bot: PlayerBot, victim: GameplayEntity): [pathClear: boolean, predictedPos: Vector | undefined] {
        const leadVictimPos = this.predictSubjectPosition(bot, victim);

        const mover = bot.getLocomotionInterface();
        if (!mover.isPotentiallyTraversable(bot.getPosition(), leadVictimPos)) {
            return [false, leadVictimPos];
        }

        // the way is clear—move directly at our victim
        mover.faceTowards(leadVictimPos);
        mover.approach(leadVictimPos);
        bot.getBodyInterface().aimTowards(leadVictimPos);

        // we're not on whatever path was calc'd before
        this.invalidate();

        return [true, leadVictimPos];
    }

    override isRepathNeeded(bot: PlayerBot, subject: GameplayEntity): boolean {
        return super.isRepathNeeded(bot, subject)
            || (
                // our "charge straight at them!!!!" strat got us stuck somewhere… whoops
                bot.getLocomotionInterface().isStuck()
                && bot.getLocomotionInterface().getStuckDuration() > 2e3
            );
    }

    override computeAreaCrossing(
        bot: PlayerBot,
        from: NavArea,
        fromPos: Vector,
        to: NavArea,
        dir: NavDirType,
        writeInto?: Vector
    ): Vector {
        writeInto ??= Vec.create(0, 0);
        from.computePortal(to, dir, writeInto);

        return writeInto;
    }
}
