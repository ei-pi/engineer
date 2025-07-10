import { Layer, ObjectCategory } from "@common/constants";
import { traceLine } from "@common/utils/gameHelpers";
import { Angle, Geometry, Numeric } from "@common/utils/math";
import { deleteAndDestroy } from "@common/utils/misc";
import { TFTeam, type TFTeamObj, type TFTeams } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import { BaseGameObject, type GameObject } from "../../../objects/gameObject";
import { BotComponent } from "../botInterface";
import { KnownEntity, type GameplayEntity } from "../knownEntity";
import { IntervalTimer } from "../util/intervalTimer";
import type { AbstractBot } from "../bot";
import { Logger } from "@common/utils/logging";
import { NavDirType } from "../../../navigation/direction";

interface DefiniteMap<K, V> extends Map<K, V> {
    get(key: K): V
}

const nbVisionDebug = false;

export class BotVision extends BotComponent {
    /**
     * Degrees
     */
    private _fov: number;
    getFov(): number { return this._fov; }
    setFov(value: number): void {
        this._fov = value;
        this._cosHalfFov = Math.cos(Angle.degreesToRadians(this._fov) / 2);
    }

    /**
     * `this._cosHalfFov === Math.cos(Angle.degreesToRadians(this._fov) / 2)`
     */
    private _cosHalfFov: number;

    /**
     * Degrees
     */
    getDefaultFieldOfView(): number { return 360; }

    private readonly _knownEntities: KnownEntity[];

    private _primaryThreat: GameObject | undefined;
    getPrimaryThreat(): GameObject | undefined { return this._primaryThreat; }

    private _lastVisionUpdate: number;

    private readonly _notVisibleTimer: DefiniteMap<TFTeamObj, IntervalTimer>;

    constructor(bot: AbstractBot) {
        super(bot);

        const game = bot.manager.game;

        this._knownEntities = [];
        this._notVisibleTimer = new Map();
        for (const team in TFTeam) {
            this._notVisibleTimer.set(TFTeam[team as TFTeams], new IntervalTimer(game));
        }

        this._lastVisionUpdate = 0;

        this._fov = this.getDefaultFieldOfView();
        this._cosHalfFov = Math.cos(Angle.degreesToRadians(this._fov) / 2);
        this._primaryThreat = undefined;
    }

    private updateKnownEntities(): void {
        const potentiallyVisible = this.collectPotentiallyVisibleEntities();

        const recognized: GameplayEntity[] = [];

        for (const pv of potentiallyVisible) {
            if (
                !this.isIgnored(pv)
                && pv !== this.bot.getEntity()
                && this.isAbleToSee(pv, false)
            ) recognized.push(pv);
        }

        const recognizeTime = this.getMinRecognizeTime();
        const now = this.game.now;

        for (let i = 0; i < this._knownEntities.length; ++i) {
            const ent = this._knownEntities[i];
            const target = ent.target;

            if (target === undefined || ent.isObsolete()) {
                this._knownEntities.splice(i, 1);
                --i;
                continue;
            }

            if (recognized.includes(target)) {
                // already known, perhaps visible
                ent.updatePosition();
                ent.updateVisibilityStatus(true);

                const timeWhenBecameVisible = ent.timeWhenBecameVisible;
                // has our reaction time elapsed?
                if (
                    now - timeWhenBecameVisible >= recognizeTime
                    && this._lastVisionUpdate - ent.timeWhenBecameVisible < recognizeTime
                ) {
                    if (nbVisionDebug) {
                        Logger.log(`${now}: ${this.bot.id} caught sight of '${target.constructor.name}' (${target.id})`);
                    }

                    this.bot.onSight(target);
                }

                this._notVisibleTimer.get(target.tfTeam).start();
            } else {
                // not currently visible
                if (ent.isVisibleNow()) {
                    // previously known & visible entity is no longer visible
                    ent.updateVisibilityStatus(false);

                    if (nbVisionDebug) {
                        Logger.log(`${now}: ${this.bot.id} lost sight of '${target.constructor.name}' (${target.id})`);
                    }

                    this.bot.onLostSight(target);
                }

                if (
                    !ent.lastKnownPositionSeen
                    && this.isAbleToSee(ent.lastKnownPosition)
                ) {
                    ent.markLastKnownPositionSeen();
                }
            }
        }

        for (const ent of recognized) {
            if (this._knownEntities.some(p => p.target === ent)) continue;

            const known = new KnownEntity(ent);
            known.updatePosition();
            known.updateVisibilityStatus(true);
            this._knownEntities.push(known);
        }
    }

    /**
     * Return true if our reaction time has passed for this entity
     */
    private isAwareOf(known: KnownEntity): boolean {
        return known.timeSinceBecameKnown >= this.getMinRecognizeTime();
    }

    reset(): void {
        super.reset();

        this._knownEntities.length = 0;
        this._lastVisionUpdate = 0;
        this._primaryThreat = undefined;

        this._fov = this.getDefaultFieldOfView();
        this._cosHalfFov = Math.cos(Angle.degreesToRadians(this._fov) / 2);

        for (const [, timer] of this._notVisibleTimer) {
            timer.invalidate();
        }
    }

    update(): void {
        this.updateKnownEntities();
        this._lastVisionUpdate = this.game.now;
    }

    // #region short-term memory

    forEachKnownEntity(fn: (entity: KnownEntity) => boolean): boolean {
        for (const entity of this._knownEntities) {
            if (!entity.isObsolete && this.isAwareOf(entity)) {
                if (!fn(entity)) return false;
            }
        }

        return true;
    }

    collectKnownEntities(): KnownEntity[] {
        return this._knownEntities.filter(e => !e.isObsolete());
    }

    /**
     * Return the biggest threat to ourselves that we are aware of
     */
    getPrimaryKnownThreat(onlyVisibleThreats = false): KnownEntity | undefined {
        const length = this._knownEntities.length;
        if (length === 0) return;

        let threat: KnownEntity | undefined;
        let i = 0;

        // can we find at least one threat?
        for (; i < length; ++i) {
            const ent = this._knownEntities[i];
            if (
                this.isAwareOf(ent)
                && !ent.isObsolete()
                && !this.isIgnored(ent.target)
                && this.bot.isEnemy(ent.target)
            ) {
                if (!onlyVisibleThreats || ent.isVisibleRecently()) {
                    threat = ent;
                    break;
                }
            }
        }

        if (threat === undefined) {
            // no? alright, exit
            this._primaryThreat = undefined;
            return;
        }

        // ok, we found a threat; now can we find a larger one?
        const player = this.bot.getEntity();
        for (++i; i < length; ++i) {
            const ent = this._knownEntities[i];
            if (
                this.isAwareOf(ent)
                && !ent.isObsolete()
                && !this.isIgnored(ent.target)
                && this.bot.isEnemy(ent.target)
            ) {
                if (!onlyVisibleThreats || ent.isVisibleRecently()) {
                    threat = this.bot.getIntentionInterface()
                        .selectMoreDangerousThreat(
                            this.bot,
                            player,
                            threat,
                            ent
                        );
                    break;
                }
            }
        }

        this._primaryThreat = threat?.target;

        return threat;
    }

    /**
     * Return time since we saw any member of the given team
     */
    getTimeSinceVisible(team?: TFTeamObj): number {
        if (team === undefined) {
            let time = Infinity;

            for (const [, timer] of this._notVisibleTimer) {
                if (timer.hasStarted()) {
                    time = Numeric.min(time, timer.getElapsedTime());
                }
            }

            return time;
        }

        return this._notVisibleTimer.get(team).getElapsedTime();
    }

    getClosestKnown(filter: TFTeamObj | ((entity: KnownEntity) => boolean)): KnownEntity | undefined;
    getClosestKnown(team?: TFTeamObj): KnownEntity | undefined;
    /**
     * Return the closest known entity that passes the given filter
     */
    getClosestKnown(arg?: TFTeamObj | ((entity: KnownEntity) => boolean)): KnownEntity | undefined {
        const myPos = this.bot.getPosition();
        let closeRange = Infinity;
        let close: KnownEntity | undefined;

        const isFunc = typeof arg === "function";

        for (const ent of this._knownEntities) {
            if (
                ent.isObsolete()
                || this.isAwareOf(ent)
                || (
                    isFunc
                        ? !arg(ent)
                        : (
                            arg !== undefined
                            && arg !== ent.target?.tfTeam
                        )
                )
            ) continue;

            const rangeSq = Geometry.distanceSquared(ent.lastKnownPosition, myPos);
            if (rangeSq < closeRange) {
                close = ent;
                closeRange = rangeSq;
            }
        }

        return close;
    }

    /**
     * Return the number of entities on the given team known to us closer than `rangeLimit`
     */
    getKnownCount(team?: TFTeamObj, onlyVisible = false, rangeLimit = -1): number {
        let count = 0;

        for (const ent of this._knownEntities) {
            if (
                !ent.isObsolete()
                && this.isAwareOf(ent)
                && (team === undefined || team === ent.target?.tfTeam)
                && (!onlyVisible || ent.isVisibleRecently())
                && (rangeLimit < 0 || this.bot.isRangeLessThan(ent.lastKnownPosition, rangeLimit))
            ) ++count;
        }

        return count;
    }

    /**
     * Given an entity, return our known version of it (or `undefined` if we don't know of it)
     */
    getKnown(entity?: GameplayEntity): KnownEntity | undefined {
        if (entity === undefined) return;

        for (const ent of this._knownEntities) {
            if (ent.target === entity) {
                return ent;
            }
        }
    }

    /**
     * Introduce a known entity into the system. Its position is assumed to be known
     * and will be updated, and it is assumed to not yet have been seen by us, allowing for learning
     * of known entities by being told about them, hearing them, etc.
     */
    addKnownEntity(entity?: GameplayEntity): void {
        if (
            entity === undefined
            || this.getKnown(entity) === undefined
        ) return;

        this._knownEntities.push(new KnownEntity(entity));
    }

    /**
     * Remove an entity from our awareness
     */
    forgetEntity(entity?: GameplayEntity): void {
        if (entity === undefined) return;

        const length = this._knownEntities.length;
        for (let i = 0; i < length; ++i) {
            if (this._knownEntities[i].target === entity) {
                this._knownEntities.splice(i, 1);
                return;
            }
        }
    }

    forgetAllKnownEntities(): void {
        deleteAndDestroy(this._knownEntities);
    }

    // #endregion
    // #region physical vision

    collectPotentiallyVisibleEntities(): GameplayEntity[] {
        return [
            ...this.game.grid.pool.getCategory(ObjectCategory.Player),
            ...this.game.grid.pool.getCategory(ObjectCategory.TFBuilding)
        ].filter(e => !e.dead && (!e.isPlayer || !e.disconnected));
    }

    /**
     * Maximum distance vision can reach
     */
    getMaxVisionRange(): number { return 100; }

    /**
     * Visual reaction reaction time (ms)
     */
    getMinRecognizeTime(): number { return 0; /* inhuman reactions! */ }

    isAbleToSee(
        target: GameObject | Vector,
        disregardFov = false
    ): boolean | Vector | undefined {
        if (
            this.bot.isRangeGreaterThan(target, this.getMaxVisionRange())
        ) {
            return false;
        }

        if (target instanceof BaseGameObject) {
            if (target.isPlayer) {
                const subjectArea = target.lastNavArea;
                const myArea = this.bot.getEntity().lastNavArea;

                if (subjectArea !== undefined && myArea !== undefined) {
                    if (subjectArea === myArea || subjectArea.isConnected(myArea, NavDirType.NumDirections)) {
                        return true;
                    }
                }
            }

            if (
                (!disregardFov && !this.isInFieldOfView(target.position))
                || !this.isLineOfSightClearToEntity(target)
            ) {
                return false;
            }

            return this.isVisibleEntityNoticed(target);
        } else {
            return (disregardFov || this.isInFieldOfView(target))
                && this.isLineOfSightClear(target, this.bot.getEntity().layer);
        }
    }

    /**
     * Return `true` to ignore this entity (it mustn't currently be visible)
     */
    isIgnored(subject?: GameObject): boolean { return false; }

    /**
     * Return true if we 'notice' the subject
     */
    isVisibleEntityNoticed(subject: GameObject): boolean { return false; }

    isInFieldOfView(target: Vector): boolean {
        return Geometry.pointWithinViewAngle(
            this.bot.getBodyInterface().getEyePosition(),
            target,
            this.bot.getEntity().rotation,
            this._cosHalfFov
        );
    }

    /**
     * Whether the ray between our position & target is unobstructed
     */
    isLineOfSightClear(target: Vector, layer?: number): boolean {
        return traceLine(
            this.game.grid,
            this.bot.getBodyInterface().getEyePosition(),
            target,
            ({ isBuilding, isObstacle, isTFBuilding }) => (isBuilding || isObstacle || isTFBuilding) ?? false,
            layer
        ) === null;
    }

    /**
     * Whether the ray between our position & subject is unobstructed
     */
    isLineOfSightClearToEntity(subject: GameObject): boolean {
        const self = this.bot.getEntity();
        if (
            (self.layer < Layer.Ground)
            !== (subject.layer < Layer.Ground)
        ) {
            // can't see across the ground boundary
            return false;
        }

        return traceLine(
            this.game.grid,
            this.bot.getBodyInterface().getEyePosition(),
            subject.position,
            e => ((e.isBuilding || e.isObstacle || e.isTFBuilding) ?? false) && e !== subject && e !== self
        ) === null;
    }

    /**
     * Are we looking directly (given some wiggle room) at the given position
     */
    isLookingAt(target: Vector, cosTolerance = 0.95): boolean {
        return Vec.dotProduct(
            this.bot.getBodyInterface().getViewVector(),
            Vec.normalizeSafe(
                Vec.sub(target, this.bot.getBodyInterface().getEyePosition())
            )
        ) > cosTolerance;
    }

    // #endregion

    override destroy(): void { super.destroy(); }
}
