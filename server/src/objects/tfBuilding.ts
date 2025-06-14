import { ObjectCategory } from "@common/constants";
import { TFBuildings, TFBuildingType, TFSentryAnimation, tfSentryBullet, TFSentryConstants, TFSentryState, TFTeleporterConstants, TFTeleporterState, type TFBuildingDataMap, type TFBuildingDefinitionSpecific, type TFBuildingLevelData } from "@common/definitions/tfBuildings";
import { CircleHitbox, RectangleHitbox, type Hitbox } from "@common/utils/hitbox";
import { adjacentOrEqualLayer } from "@common/utils/layer";
import { Logger } from "@common/utils/logging";
import { Angle, Geometry, HALF_PI, Numeric } from "@common/utils/math";
import type { Mutable, Rest, Timeout } from "@common/utils/misc";
import type { FullData } from "@common/utils/objectsSerializations";
import { idxOfTeam, type TFTeamObj } from "@common/utils/tfTeam";
import { Vec, type Vector } from "@common/utils/vector";
import type { Game } from "../game";
import { BaseGameObject, type DamageParams, type GameObject } from "./gameObject";
import type { Player } from "./player";
import { randomFloat } from "@common/utils/random";

export interface TFBuildingSvData {
    [TFBuildingType.TeleEntrance]: {
        other?: TFTeleporterExit
        state: TFTeleporterState
        teleportTarget?: readonly [Player, number]
        //                         ^^^^^^  ^^^^^^
        //                  player (duh)    timestamp
    }
    [TFBuildingType.TeleExit]: {
        other?: TFTeleporterEntrance
        state: TFTeleporterState
    }
    [TFBuildingType.Sentry]: {
        state: TFSentryState
        angle: number
        target?: Player
        aimPoint?: Vector
    }
}

export type TFBuildingForType<Type extends TFBuildingType> = {
    [TFBuildingType.TeleEntrance]: TFTeleporterEntrance
    [TFBuildingType.TeleExit]: TFTeleporterExit
    [TFBuildingType.Sentry]: TFSentry
}[Type];

export abstract class TFBuilding<Type extends TFBuildingType = TFBuildingType> extends BaseGameObject.derive(ObjectCategory.TFBuilding) {
    override readonly fullAllocBytes = 20;
    override readonly partialAllocBytes = 20;
    override readonly damageable = true;
    collidable = true;

    override readonly type = ObjectCategory.TFBuilding;

    override readonly hitbox: Hitbox;

    specificData: TFBuildingSvData[Type];

    health: number;
    readonly tfTeam: TFTeamObj;

    private _level!: number;
    get level(): number { return this._level; }
    set level(level: number) {
        this._level = level;
        this._levelData = this.definition.levels[level];
        if (this.levelData === undefined) {
            throw new RangeError(`Level ${level} '${this.definition.idString}' doesn't exist`);
        }
    }

    private _levelData!: TFBuildingLevelData<Type>;
    get levelData(): TFBuildingLevelData<Type> { return this._levelData; }

    static create<Type extends TFBuildingType = TFBuildingType>(
        type: Type,
        ...args: Rest<ConstructorParameters<typeof TFBuilding<Type>>>
    ): TFBuilding<Type> {
        const def = TFBuildings.reify(type);
        switch (type) {
            case TFBuildingType.TeleEntrance: {
                // @ts-expect-error silly
                return new TFTeleporterEntrance(def, ...args);
            }
            case TFBuildingType.TeleExit: {
                // @ts-expect-error silly
                return new TFTeleporterExit(def, ...args);
            }
            case TFBuildingType.Sentry: {
                // @ts-expect-error silly
                return new TFSentry(def, ...args);
            }
        }
        throw new Error("Shouldn't get here!");
    }

    constructor(
        readonly definition: TFBuildingDefinitionSpecific<Type>,
        readonly game: Game,
        readonly owner: Player,
        level: number,
        position: Vector,
        rotation: number,
        layer?: number
    ) {
        super(game, position);

        this.layer = layer ?? 0;
        this.level = level;

        this.tfTeam = this.owner.tfTeam;
        this.rotation = rotation;

        this.hitbox = this.levelData.hitbox.transform(position);
        this.health = this.levelData.maxHealth;

        this.specificData = this.getSpecificData();
    }

    abstract getSpecificData(): TFBuildingSvData[Type];

    update(): void { /* noop */ }

    damage(params: DamageParams): void {
        if (
            // hack to make the rescue ranger work, delegate all logic to the plugin
            this.game.pluginManager.emit("tf_building_will_damage", {
                tfBuilding: this,
                ...params
            }) !== undefined
        ) {
            return;
        }

        if ((this.health -= params.amount) < 0) {
            this.die();
        }
        this.setPartialDirty();

        this.game.pluginManager.emit("tf_building_did_damage", {
            tfBuilding: this,
            ...params
        });
    }

    die(): void {
        this.health = 0;
        this.dead = true;
        this.collidable = false;
        this.owner.tfBuildings.delete(this.definition.idString);
        this.setDirty();
    }

    protected abstract getSerializationSpecificData(): TFBuildingDataMap[Type];

    get data(): FullData<ObjectCategory.TFBuilding> {
        const serializationData = this.getSerializationSpecificData();
        return {
            definition: this.definition,
            health: this.health / this.levelData.maxHealth,
            dead: this.dead,
            level: this.level,
            specificData: serializationData,
            full: {
                position: this.position,
                rotation: this.rotation,
                layer: this.layer,
                tfTeamIdx: idxOfTeam(this.tfTeam)
            }
        };
    }
}

abstract class TFTeleporter<
    TeleType extends TFBuildingType.TeleEntrance | TFBuildingType.TeleExit = TFBuildingType.TeleEntrance | TFBuildingType.TeleExit
> extends TFBuilding<TeleType> {
    override readonly collidable = false;

    constructor(
        definition: TFBuildingDefinitionSpecific<TeleType>,
        game: Game,
        owner: Player,
        level: number,
        position: Vector,
        rotation: number,
        layer?: number
    ) {
        super(definition, game, owner, level, position, rotation, layer);

        const other = this.owner.tfBuildings.get(
            this.definition.idString === TFBuildingType.TeleEntrance
                ? TFBuildingType.TeleExit
                : TFBuildingType.TeleEntrance
        ) as TFTeleporterEntrance;

        if (other !== undefined) {
            other.specificData.other = this as unknown as TFTeleporterExit;
            this.specificData.other = other;

            if (this.level !== other.level) {
                Logger.warn(`Mismatched teleporter levels (${this.level} and ${other.level}). Taking highest level.`);
                this.level = other.level = Numeric.max(this.level, other.level);
            }

            this.setState(TFTeleporterState.Activating);
            this.markAsActiveIn(TFTeleporterConstants.activationTime);
        }
    }

    override getSpecificData(): TFBuildingSvData[TeleType] {
        return {
            state: TFTeleporterState.Inactive
        };
    }

    /**
     * Utility method to set both this teleporter's state and the
     * other teleporter's state (if it exists), as well as marking
     * both as partially dirty
     *
     * @param state The state to switch to. No validation performed.
     */
    setState(state: TFTeleporterState): void {
        if (this.dead) return;
        this.specificData.state = state;
        this.setPartialDirty();

        const other = this.specificData.other;
        if (other?.dead !== false) return;

        other.specificData.state = state;
        other.setPartialDirty();
    }

    _markActiveTimeout?: Timeout;

    protected markAsActiveIn(delay: number): void {
        if (this.dead) return;

        const other = this.specificData.other;
        if (other === undefined) return;

        this._markActiveTimeout?.kill();
        this._markActiveTimeout = this.game.addTimeout(() => {
            if (
                this.specificData.other !== other
                || this.dead
                || other.dead
                || other.specificData.other !== this as TFTeleporter
                || (
                    this.specificData.state !== TFTeleporterState.Activating
                    && this.specificData.state !== TFTeleporterState.Recharging
                )
                || (
                    other.specificData.state !== TFTeleporterState.Activating
                    && other.specificData.state !== TFTeleporterState.Recharging
                )
            ) { return; }

            this.setState(TFTeleporterState.Active);
        }, delay);
    }

    override die(): void {
        super.die();

        const other = this.specificData.other;
        if (other !== undefined) {
            other.setDirty();
            other._markActiveTimeout?.kill();
            other.specificData.state = TFTeleporterState.Inactive;
            other.specificData.other = undefined;
            other.level = 0;
            other.health = Numeric.min(other.health, other.levelData.maxHealth);
            this.specificData.other = undefined;
        }
        this._markActiveTimeout?.kill();
        this.specificData.state = TFTeleporterState.Inactive;
    }
}

class TFTeleporterEntrance extends TFTeleporter<TFBuildingType.TeleEntrance> {
    private _isValidTeleportTarget(player: Player): boolean {
        return !player.dead
            && !player.disconnected
            && (
                (
                    this.game.teamMode
                        ? this.owner.teamID === player.teamID
                        : this.owner === player
                ) || (
                    this.tfTeam === player.tfTeam
                )
            )
            && this.hitbox.collidesWith(player.hitbox)
            && Vec.squaredLength(player.movementVector) <= TFTeleporterConstants.sqSpeedCap;
    }

    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.TeleEntrance] {
        return {
            state: this.specificData.state,
            otherPos: this.specificData.other?.position
        };
    }

    override update(): void {
        if (this.specificData.state !== TFTeleporterState.Active) { return; }

        if (this.specificData.teleportTarget !== undefined) {
            const [target, time] = this.specificData.teleportTarget;

            if (this._isValidTeleportTarget(target)) {
                if (this.game.now - time >= TFTeleporterConstants.standstill) {
                    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                    const other = this.specificData.other!;

                    this.setState(TFTeleporterState.Teleporting);

                    this.game.addTimeout(
                        () => {
                            this.specificData.teleportTarget = undefined;
                            target.position = Vec.clone(other.position);
                            target.updateObjects = true;
                            target.setPartialDirty();
                            this.game.grid.updateObject(target);
                            this.setState(TFTeleporterState.Teleported);

                            this.game.addTimeout(
                                () => {
                                    this.setState(TFTeleporterState.Recharging);
                                    this.markAsActiveIn(this.levelData.rechargeTime);
                                }, TFTeleporterConstants.teleportedAnimTme
                            );
                        },
                        TFTeleporterConstants.teleportDelay
                    );
                }
                return;
            }

            this.specificData.teleportTarget = undefined;
        }

        for (const entity of this.game.grid.intersectsHitbox(this.hitbox, this.layer)) {
            if (
                !entity.isPlayer
                || !this._isValidTeleportTarget(entity)
            ) continue;

            this.specificData.teleportTarget = [entity, this.game.now];
            break;
        }
    }
}

class TFTeleporterExit extends TFTeleporter<TFBuildingType.TeleExit> {
    protected override getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.TeleExit] {
        return {
            state: this.specificData.state,
            hasOther: this.specificData.other !== undefined
        };
    }

    override update(): void { /* noop */ };
}

class TFSentry extends TFBuilding<TFBuildingType.Sentry> {
    private _lastFire = -1;
    private _lastRocketFire = -1;

    private _aimPoint?: Vector;
    private _target?: readonly [Player | TFBuilding, number];
    //                          ^^^^^^^^^^^^^^^^^^^  ^^^^^^
    //                        target obj              sq. dist.

    private _angleTarget = 0;
    private _reachedAngleTarget = false;

    private _targetLastSeen?: number;
    private _transitioningToIdle = false;

    private _currentAngularSpeed = TFSentryConstants.maxTurnSpeed;

    private readonly _detectionHitbox = new CircleHitbox(TFSentryConstants.detectionRadius, this.position);
    private readonly _animationsToPlay: TFSentryAnimation[] = [];

    private readonly _sqDetection = TFSentryConstants.detectionRadius ** 2;

    private _useAlt = false;

    ammo: number;
    rockets: number;

    isWrangled = false;
    doWranglerAttack = false;
    doWranglerAttackAlt = false;

    constructor(
        definition: TFBuildingDefinitionSpecific<TFBuildingType.Sentry>,
        game: Game,
        owner: Player,
        level: number,
        position: Vector,
        rotation: number,
        layer?: number
    ) {
        super(definition, game, owner, level, position, rotation, layer);

        this.ammo = this.levelData.capacity;
        this.rockets = this.levelData.rockets?.capacity ?? 0;
    }

    startWrangle(): void {
        this.isWrangled = true;
        this.specificData.state = TFSentryState.Idle;
        this._wranglerRebootTimer?.kill();
    }

    private _wranglerRebootTimer?: Timeout;
    endWrangle(): void {
        this._wranglerRebootTimer?.kill();

        this.specificData.state = TFSentryState.Disabled;
        this.setPartialDirty();
        this._wranglerRebootTimer = this.game.addTimeout(() => {
            if (this.dead) return;

            this.isWrangled = false;
            this.specificData.state = TFSentryState.Idle;
        }, TFSentryConstants.wranglerDisableTime);
    }

    private _doWranglerUpdate(): void {
        this.specificData.state = TFSentryState.Idle;
        const aimPoint = Vec.add(this.owner.position, Vec.fromPolar(this.owner.rotation, this.owner.distanceToMouse));

        this._aimPoint = aimPoint;
        this.specificData.angle = this._angleTarget = Math.atan2(aimPoint.y - this.position.y, aimPoint.x - this.position.x) - this.rotation;

        if (this.doWranglerAttack) {
            this.specificData.state = TFSentryState.Attacking;
            this._doBulletAttack(true);
        }

        if (this.doWranglerAttackAlt && this.levelData.rockets !== undefined) {
            this.specificData.state = TFSentryState.Attacking;
            this._doRocketAttack(true);
        }
    }

    startWranglerAttacking(): void {
        this.doWranglerAttack = true;
        this.specificData.state = TFSentryState.Attacking;
    }

    stopWranglerAttacking(): void {
        this.doWranglerAttack = false;
        if (!this.doWranglerAttackAlt) this.specificData.state = TFSentryState.Idle;
    }

    startWranglerAttackingAlt(): void {
        this.doWranglerAttackAlt = true;
        this.specificData.state = TFSentryState.Attacking;
    }

    stopWranglerAttackingAlt(): void {
        this.doWranglerAttackAlt = false;
        if (!this.doWranglerAttack) this.specificData.state = TFSentryState.Idle;
    }

    override update(): void {
        this._animationsToPlay.length = 0;
        if (this.dead || this.specificData.state === TFSentryState.Disabled) return;

        this.setPartialDirty();

        if (this.isWrangled) {
            this._doWranglerUpdate();
            return;
        }

        const targets = [
            ...this.game.grid.intersectsHitbox(this._detectionHitbox, this.layer)
        ].filter(
            (
                cand => (cand.isPlayer || cand.isTFBuilding)
                    && !cand.dead
                    && cand !== this.owner
                    && cand !== this
            ) as (cand: GameObject) => cand is Player | TFBuilding
        ).map(
            cand => [cand, Geometry.distanceSquared(cand.position, this.position)] as const
        ).filter(
            // filter targets by those which are in-range and enemies
            ([cand, dist]) => dist <= this._sqDetection && (
                (
                    this.game.teamMode
                        ? this.owner.teamID !== (cand.isPlayer ? cand : cand.owner).teamID
                        : this.owner !== cand
                ) && (
                    this.tfTeam !== cand.tfTeam
                )
            )
        ).filter(([cand]) => {
            // do a second filtration to remove any targets which we don't have line-of-sight to
            for (const object of this.game.grid.intersectsHitbox(RectangleHitbox.fromLine(this.position, cand.position))) {
                if (                                    // remove the target from the list if the object…
                    !object.dead                                                           // isn't dead
                    && object.hitbox !== undefined                                         // has a hitbox
                    && (                                                                   // is one of the following:
                        (object.isObstacle && !object.definition.isStair)                  // a non-stair obstacle
                        || object.isBuilding                                               // a building
                        || (
                            object.isTFBuilding                                            // a tf building
                            && object.tfTeam === this.tfTeam                               // which is friendly
                            && object !== this                                             // but not us
                        )
                    )
                    && adjacentOrEqualLayer(this.layer, object.layer)                      // is on an adjacent or equal layer
                    && !object.definition.noCollisions                                     // has collisions
                    && object.hitbox.intersectsLine(this.position, cand.position) !== null // and blocks our line-of-sight
                ) return false;
            }
            return true;
        }).sort(([candA, distA], [candB, distB]) => {
            // prioritize players over everything
            if (candA.isPlayer && !candB.isPlayer) return -Infinity;
            if (!candA.isPlayer && candB.isPlayer) return Infinity;

            // if both players, prioritize non-disconnected player
            if (candA.isPlayer && candB.isPlayer) {
                if (candA.disconnected && !candB.disconnected) return Infinity;
                if (!candA.disconnected && candB.disconnected) return -Infinity;
            }

            // if both buildings, prioritize sentries
            if (candA.isTFBuilding && candB.isTFBuilding) {
                if (
                    candA.definition.idString === TFBuildingType.Sentry
                    && candB.definition.idString !== TFBuildingType.Sentry
                ) return -Infinity;
                if (
                    candA.definition.idString !== TFBuildingType.Sentry
                    && candB.definition.idString === TFBuildingType.Sentry
                ) return Infinity;
            }

            // same type -> sort by distance
            return distA - distB;
        });

        let lostTarget = false;
        if (targets.length === 0) {
            lostTarget = this._target !== undefined;
            if (lostTarget) {
                this._targetLastSeen = this.game.now;
                this._transitioningToIdle = true;
                this._reachedAngleTarget = false;
            }

            this.specificData.state = TFSentryState.Idle;
            this._target = undefined;
            this._aimPoint = undefined;
            this.setPartialDirty();
        } else {
            if (this.specificData.state === TFSentryState.Idle) {
                this.specificData.state = TFSentryState.Targeting;
            }
            this._target = targets[0];
        }

        if (this.specificData.state === TFSentryState.Attacking && this._aimPoint === undefined) {
            Logger.warn("Sentry set to Attacking state with no aim point");
            this.specificData.state = TFSentryState.Targeting;
        }

        if (this.specificData.state === TFSentryState.Targeting && this._target === undefined) {
            Logger.warn("Sentry set to Targeting state with no target");
            this.specificData.state = TFSentryState.Idle;
        }

        switch (this.specificData.state) {
            case TFSentryState.Idle: {
                const doLinger = lostTarget || (this.game.now - (this._targetLastSeen ?? -Infinity) <= TFSentryConstants.lingerTime);

                const baseIdle = Numeric.min(TFSentryConstants.maxTurnSpeed, 2 * TFSentryConstants.scanArc / TFSentryConstants.scanTime);
                if (!doLinger) {
                    if (this._transitioningToIdle) {
                        this._angleTarget = Math.sign(this.specificData.angle) * TFSentryConstants.scanArc;
                        this._transitioningToIdle = this.specificData.angle !== this._angleTarget;
                        this._currentAngularSpeed = Numeric.min(TFSentryConstants.maxTurnSpeed, 2 * baseIdle);
                    } else {
                        this._currentAngularSpeed = baseIdle;
                        if (this._reachedAngleTarget) {
                            if (this._angleTarget === TFSentryConstants.scanArc) {
                                this._angleTarget = -TFSentryConstants.scanArc;
                            } else {
                                this._angleTarget = TFSentryConstants.scanArc;
                            }
                        }
                    }
                }
                break;
            }
            case TFSentryState.Targeting:
            case TFSentryState.Attacking: {
                this._currentAngularSpeed = TFSentryConstants.maxTurnSpeed;

                // there are a few inaccuracies here (discrepancy between sentry rotation and axis of fire)
                // but they're only noticeable when you're right up next to sentry, and at that point, it
                // doesn't matter cause you're right up next to the sentry (i.e. barrels are probably literally
                // inside you so who cares)

                // fixing it introduces a circular constraint
                // (aiming angle -> target distance -> projectile spawn point -> aiming angle)

                // validated above
                // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
                const [obj, sqDist] = this._target!;
                const targetCenter = obj.position;
                const distToTarget = Math.sqrt(sqDist);

                // buildings don't move, so don't shot-lead them
                const target = obj.isTFBuilding
                    ? targetCenter
                    : Vec.add(
                        targetCenter,
                        Vec.scale(
                            Vec.sub(obj.position, obj.oldPosition),
                            distToTarget / (tfSentryBullet.speed * this.game.dt)
                        )
                    );

                this._angleTarget = Math.atan2(target.y - this.position.y, target.x - this.position.x) - this.rotation;

                this._aimPoint = target;

                // where are we aiming right now? if it's close enough
                // to the target, fire; otherwise don't
                //
                // more specifically, consider the circle of our detection radius, and
                // draw two radii, one towards the target and another towards where
                // we're currently aiming.
                // now draw a chord between the end of those two radii
                // if that chord's length is short enough, then fire
                this.specificData.state = TFSentryConstants.detectionRadius * Math.SQRT2 * Math.sqrt(
                    1 - Math.cos(Angle.minimize(this._angleTarget, this.specificData.angle))
                ) <= 10
                    ? TFSentryState.Attacking
                    : TFSentryState.Targeting;

                this.setPartialDirty();
                break;
            }
        }

        this._reachedAngleTarget = this.specificData.angle === this._angleTarget;
        if (!this._reachedAngleTarget) {
            const maxDisplacement = this._currentAngularSpeed * this.game.dt;
            const diff = Angle.minimize(this.specificData.angle, this._angleTarget);

            if (Math.abs(diff) <= maxDisplacement) {
                this.specificData.angle = this._angleTarget;
            } else {
                this.specificData.angle += Math.sign(diff) * maxDisplacement;
            }
            this.setPartialDirty();
        }

        if (this.specificData.state === TFSentryState.Attacking) {
            this._doAttack();
        }
    }

    override damage(params: DamageParams): void {
        if (this.isWrangled) (params as Mutable<DamageParams>).amount *= TFSentryConstants.wranglerDamageMod;
        super.damage(params);
    }

    private _doAttack(wrangled = false): void {
        if (this.specificData.state !== TFSentryState.Attacking) {
            Logger.warn("Called _doAttack on a sentry which is not in the Attacking state; aborting…");
            return;
        }

        if (this._aimPoint === undefined) {
            Logger.warn("Sentry set to Attacking state with no aim point; aborting…");
            return;
        }

        this._doBulletAttack(wrangled);

        if (this.levelData.rockets !== undefined) {
            this._doRocketAttack(wrangled);
        }
    }

    /**
     * Caller's responsibility to verity that `this._aimPoint !== undefined` and
     * that `this.specificData.state === TFSentryState.Attacking`
     */
    private _doBulletAttack(wrangled = false): void {
        // precondition
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const _aimPoint = this._aimPoint!;

        const fireDelay = this.levelData.fireDelay * (wrangled ? TFSentryConstants.wranglerFireSpeedMult : 1);
        if (this.game.now - this._lastFire > fireDelay) {
            this._lastFire = this.game.now;
            let outOfAmmo = false;
            if (this.ammo-- <= 0) {
                this.ammo = 0;
                outOfAmmo = true;
            }

            if (this.levelData.alternateBarrels) {
                this._useAlt = !this._useAlt;
            }

            this._animationsToPlay.push(
                outOfAmmo
                    ? this._useAlt
                        ? TFSentryAnimation.DryFiringAlt
                        : TFSentryAnimation.DryFiring
                    : this._useAlt
                        ? TFSentryAnimation.FiringAlt
                        : TFSentryAnimation.Firing
            );

            const spawnLocation = Vec.clone(this.levelData.spawnLocation);

            if (this._useAlt) {
                spawnLocation.y *= -1;
            }

            const origin = Vec.add(
                this.position,
                Vec.rotate(
                    spawnLocation,
                    this.rotation + this.specificData.angle
                )
            );

            if (!outOfAmmo) {
                this.game.addBullet(
                    this,
                    this,
                    {
                        idString: `tf_sentry_bullet${wrangled ? "_wrangled" : ""}`,
                        position: origin,
                        rotation: Math.atan2(_aimPoint.y - origin.y, _aimPoint.x - origin.x) + HALF_PI + (wrangled ? Angle.degreesToRadians(randomFloat(-1, 1)) : 0),
                        layer: this.layer,
                        tfTeam: this.tfTeam
                    }
                );
            }
            this.setPartialDirty();
        }
    }

    /**
     * Caller's responsibility to verity that `this._aimPoint !== undefined`,
     * that `this.specificData.state === TFSentryState.Attacking`, and that `this.levelData.rockets !== undefined`
     */
    private _doRocketAttack(wrangled = false): void {
        // precondition
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const _aimPoint = this._aimPoint!;
        // precondition
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        const rockets = this.levelData.rockets!;

        const rocketFireDelay = rockets.fireDelay * (wrangled ? TFSentryConstants.wranglerRocketFireSpeedMult : 1);
        if (this.game.now - this._lastRocketFire > rocketFireDelay) {
            let outOfRockets = false;
            if (this.rockets-- <= 0) {
                this.rockets = 0;
                outOfRockets = true;
            }
            this._lastRocketFire = this.game.now;

            this._animationsToPlay.push(
                outOfRockets
                    ? TFSentryAnimation.DryRocketFire
                    : TFSentryAnimation.RocketFire
            );

            const spawnLocation = rockets.location;
            const fireAngle = Math.atan2(_aimPoint.y - this.position.y, _aimPoint.x - this.position.x) + HALF_PI;

            if (!outOfRockets) {
                const spawnRocket = (sign: number): void => {
                    const origin = Vec.add(
                        this.position,
                        Vec.rotate(
                            { x: spawnLocation.x, y: sign * spawnLocation.y },
                            this.rotation + this.specificData.angle
                        )
                    );

                    this.game.addBullet(
                        this,
                        this,
                        {
                            idString: `tf_sentry_rocket${wrangled ? "_wrangled" : ""}`,
                            position: origin,
                            rangeOverride: wrangled
                                ? Geometry.distance(
                                    origin,
                                    Vec.add(
                                        this.owner.position,
                                        Vec.fromPolar(this.owner.rotation, this.owner.distanceToMouse)
                                    )
                                )
                                : undefined,
                            rotation: fireAngle,
                            layer: this.layer,
                            tfTeam: this.tfTeam
                        }
                    );
                };

                spawnRocket(1);
                spawnRocket(-1);
            }

            this.setPartialDirty();
        }
    }

    override die(): void {
        super.die();
        this._aimPoint = undefined;
        this._angleTarget = 0;
        this._animationsToPlay.length = 0;
        this._target = undefined;
        this._targetLastSeen = undefined;
        this._wranglerRebootTimer?.kill();
    }

    override getSpecificData(): TFBuildingSvData[TFBuildingType.Sentry] {
        return {
            state: TFSentryState.Idle,
            angle: 0
        };
    }

    protected getSerializationSpecificData(): TFBuildingDataMap[TFBuildingType.Sentry] {
        return {
            state: this.specificData.state,
            angle: this.specificData.angle,
            wrangled: this.isWrangled,
            aimPoint: this._aimPoint,
            angleTarget: this._angleTarget,
            animations: this._animationsToPlay.length !== 0 ? this._animationsToPlay : undefined
        };
    }
}
