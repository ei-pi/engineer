import { Vec, type Vector } from "@common/utils/vector";
import type { GameObject } from "../../objects/gameObject";
import type { Player } from "../../objects/player";
import type { TFBuilding } from "../../objects/tfBuilding";
import type { NavArea } from "../../navigation/navArea";

/**
 * Entities that actively participate in gameplay
 */
export type GameplayEntity = Player | TFBuilding;

export class KnownEntity {
    protected _target?: GameplayEntity;
    get target(): GameplayEntity | undefined { return this._target; }

    protected readonly now: () => number;

    protected _lastSeen = -1;
    get timeSinceLastSeen(): number { return this.now() - this._lastSeen; }

    protected _lastBecameVisible = -1;
    get timeWhenBecameVisible(): number { return this._lastBecameVisible; }
    get timeSinceBecameVisible(): number { return this.now() - this._lastBecameVisible; }

    protected visible = false;

    protected _lastKnown = -1;
    get timeSinceLastKnown(): number { return this.now() - this._lastKnown; }

    protected _becameKnown: number;
    get timeSinceBecameKnown(): number { return this.now() - this._becameKnown; }

    protected _lastKnownPosition = Vec.create(0, 0);
    get lastKnownPosition(): Vector { return this._lastKnownPosition; }

    protected _lastKnownPositionSeen = false;
    get lastKnownPositionSeen(): boolean { return this._lastKnownPositionSeen; }
    /**
     * Have we had a clear view of the last known position of this entity?
     * This encapsulates the idea of "I just saw a guy right over *there* a few seconds ago, but I don't know where he is now"
     */
    markLastKnownPositionSeen(): void { this._lastKnownPositionSeen = true; }

    _lastKnownArea: NavArea | undefined;
    get lastKnownArea(): NavArea | undefined { return this._lastKnownArea; }

    constructor(target: GameplayEntity) {
        const game = target.game;

        this._target = target;
        this._lastKnownArea = undefined;
        this.now = () => game.now;
        this._becameKnown = game.now;
        this.updatePosition();
    }

    destroy(): void {
        this._target = undefined;
        this._lastKnownArea = undefined;
        this.visible = false;
    }

    updatePosition(): void {
        if (this._target === undefined) return;

        Vec.copyInto(this._lastKnownPosition, this._target.position);
        this._lastKnownArea = this._target.lastNavArea;
        this._lastKnown = this.now();
    }

    updateVisibilityStatus(visible: boolean): void {
        if (visible) {
            if (!this.visible) {
                this._lastBecameVisible = this.now();
            }

            this._lastSeen = this.now();
        }

        this.visible = visible;
    }

    isVisibleNow(): boolean { return this.visible; }
    isVisibleRecently(): boolean {
        return this.visible || (this.wasEverVisible() && this.timeSinceLastSeen < 3e3);
    }

    wasEverVisible(): boolean { return this._lastSeen > 0; }

    isObsolete(): boolean {
        return this.target === undefined || this.target.dead || this.timeSinceLastKnown > 10e3;
    }

    equals(other: KnownEntity): boolean {
        if (this._target === undefined || other._target === undefined) {
            return false;
        }

        return this._target === other._target;
    }

    is(object?: GameObject): boolean {
        if (this._target === undefined || object === undefined) {
            return false;
        }

        return this._target === object;
    }
}
