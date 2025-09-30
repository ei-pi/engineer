import { FireMode } from "@common/constants";
import { TFBuildingType, TFSentryConstants } from "@common/definitions/tf/tfConstants";
import type { Mutable } from "@common/utils/misc";
import { DefinitionType } from "@common/utils/objectDefinitions";
import type { InventoryItem } from "../../inventory/inventory";
import { ASSERT } from "../../utils/debug";
import { Difficulty, type PlayerBot } from "../bot";
import { CountdownTimer } from "./countdownTimer";
import { Bias, calculateKillInterval, type KillIntervalTarget } from "./misc";

export class NoslowManager {
    readonly actor: PlayerBot;

    /**
     * Delay between firing and switching off of a gun
     */
    static getNoslowDelayOff(difficulty: Difficulty): number {
        if (difficulty === Difficulty.Cheating) return 0;

        /* eslint-disable @stylistic/no-multi-spaces */
        switch (difficulty) {
            case Difficulty.Easy:   { return 250; }
            case Difficulty.Normal: { return 100; }
            case Difficulty.Hard:   { return 50; }
            case Difficulty.Expert: { return 10; }
        }
        /* eslint-enable @stylistic/no-multi-spaces */
    }

    /**
     * Delay between switching off of a gun and back
     */
    static getNoslowDelayOn(difficulty: Difficulty): number {
        if (difficulty === Difficulty.Cheating) return 0;

        /* eslint-disable @stylistic/no-multi-spaces */
        switch (difficulty) {
            case Difficulty.Easy:   { return 400; }
            case Difficulty.Normal: { return 250; }
            case Difficulty.Hard:   { return 100; }
            case Difficulty.Expert: { return 40; }
        }
        /* eslint-enable @stylistic/no-multi-spaces */
    }

    /*
        roundtrip noslow:
        Easy    : 250 + 400 = 650 ms
        Normal  : 100 + 250 = 350 ms
        Hard    :  50 + 100 = 150 ms
        Expert  :  10 +  40 =  50 ms
        Cheating:   0 +   0 =   0 ms

        with timing errors (using BotBody.applyTimingError, with Bias.even)
         Difficulty | Raw error |  noslow roundtrip (ms)  |
        ------------|-----------|-------------------------|
            Easy    |    20%    |   585      |   715      |
           Normal   |    10%    |   332.5    |   367.5    |
            Hard    |     5%    |   146.25   |   153.75   |
           Expert   |     2%    |    49.5    |    50.5    |
          Cheating  |     0%    |     0      |     0      |
    */

    static getNoslowRoundtripLength(difficulty: Difficulty): number {
        if (difficulty === Difficulty.Cheating) return 0;

        return NoslowManager.getNoslowDelayOff(difficulty) + NoslowManager.getNoslowDelayOn(difficulty);
    }

    protected readonly _swapOffTimer: CountdownTimer;
    protected readonly _swapOnTimer: CountdownTimer;

    protected _executingNoslow = false;
    get executingNoslow(): boolean { return this._executingNoslow; }

    protected _cheatSwapAgain = false;

    private _noslowStart = -1;

    protected _desiredWeapon: InventoryItem;
    /**
     * The weapon the bot is intending to use. May not match the active item if, for example,
     * the bot is performing noslow
     */
    get desiredWeapon(): InventoryItem { return this._desiredWeapon; }

    constructor(owner: PlayerBot) {
        this.actor = owner;
        this._desiredWeapon = owner.activeItem;
        this._swapOffTimer = new CountdownTimer(owner.game);
        this._swapOnTimer = new CountdownTimer(owner.game);
    }

    upkeep(): void {
        if (this.actor.dead) {
            this.abortNoslow();
        }
    }

    lateUpkeep(): void {
        if (!this._executingNoslow) return;

        if (this.actor.isCheating) {
            this.actor.inventory.swapGunSlots();

            if (this._cheatSwapAgain) {
                this._cheatSwapAgain = false;
            } else {
                this._executingNoslow = false;
            }
            return;
        }

        const inventory = this.actor.inventory;

        if (!inventory.weapons.includes(this._desiredWeapon)) {
            // item was dropped
            this._desiredWeapon = this.actor.activeItem;
            this._executingNoslow = false;
            this._swapOffTimer.invalidate();
            this._swapOnTimer.invalidate();
            return;
        }

        if (this._swapOffTimer.hasStarted()) {
            // waiting for swap-off
            if (this._swapOffTimer.isElapsed()) {
                // swap-off to another gun, schedule swap-back

                inventory.setActiveWeaponIndex((inventory.activeWeaponIndex + 1) % inventory.weapons.length);
                this._swapOffTimer.invalidate();
                this._swapOnTimer.start(
                    this.actor.getBodyInterface().applyTimingError(
                        NoslowManager.getNoslowDelayOn(this.actor.difficulty),
                        Bias.even
                    )
                );
            }

            return;
        }

        DEBUG: ASSERT(this._swapOnTimer.hasStarted(), "Noslow: neither swap-off nor swap-on are active");
        if (this._swapOnTimer.isElapsed()) {
            inventory.setActiveWeaponIndex(inventory.weapons.indexOf(this._desiredWeapon));
            this._swapOnTimer.invalidate();
            this._executingNoslow = false;
        }
    }

    abortNoslow(): void {
        this._executingNoslow = false;
        this._swapOffTimer.invalidate();
        this._swapOnTimer.invalidate();
    }

    /**
     * Precondition: If `target` is an `InventoryItem`, it needs to be in the
     * inventory
     *
     * Overwrites the bot's desired weapon, meaning that if the bot is performing noslow, it will cancel the manuever and
     * switch to the given item
     */
    switchTo(target: number | InventoryItem): void {
        const isSlotIdx = typeof target === "number";
        DEBUG: ASSERT(
            isSlotIdx || this.actor.inventory.weapons.includes(target),
            `switchTo: ${this.actor.botId}'s inventory doesn't contain item '${isSlotIdx ? "<never happens>" : target.definition.name}'`
        );
        const ent = this.actor;
        const inventory = ent.inventory;

        if (isSlotIdx) {
            if (target !== inventory.activeWeaponIndex) {
                ent.cancelReload();
                if (inventory.setActiveWeaponIndex(target)) {
                    this._desiredWeapon = inventory.activeWeapon;
                }
            }
            return;
        }

        if (target !== inventory.activeWeapon) {
            ent.cancelReload();
            inventory.setActiveWeaponIndex(inventory.weapons.indexOf(target));
            this.abortNoslow();
        }

        this._desiredWeapon = target;
    }

    /**
     * Preconditions:
     * - `!this._executingNoslow`
     * - `this._desiredWeapon.category === DefinitionType.Gun`
     *
     * The weapon will be treated as single-fire regardless of its actual fire mode (this can
     * be a good thing e.g. Vepr & USAS)
     *
     * Additionally, you should probably only call this method on ready-to-fire weapons
     */
    fireNoslowWeapon(): void {
        if (this._executingNoslow) return;

        DEBUG: ASSERT(!this._executingNoslow, "Already executing noslow");
        const item = this._desiredWeapon;

        DEBUG: ASSERT(item.category === DefinitionType.Gun, `Expected desiredWeapon to be of type 'Gun' (got ${DefinitionType[this._desiredWeapon.category]})`);

        const actor = this.actor;
        actor.pressFireButton();

        // we can either use "swap slots" to noslow, or the more conventional
        // "swap to something else and back"
        // "swap slots" is faster but doesn't provide good visual cues and looks kinda bland
        // so use the "regular surviv method"
        // since "swap slots noslow" is basically a suroi bug anyways

        if (actor.isCheating) {
            this._executingNoslow = true;
            this._noslowStart = actor.game.now;
            this._cheatSwapAgain = true;
            // cheaters do not care about "looking good"
            return;
        }

        /*
            the technique used here discards the free switch, meaning we'll always
            deal with the weapon's full switch delay (henceforth 'sd'; 'fd' is "fire delay")
            this isn't surviv, meaning that both the sd and fd have to be elapsed in order
            to fire

            let's consider a hypothetical gun with switch delay 'sd', and fire delay 'fd'.
            and let 'x' be the time it takes for you to execute noslow (aka switch off a gun
            and back to it)

            you fire the gun at t=0, and thus the gun goes on cooldown for 'fd' ms.
            if you do nothing, you can fire again at t=fd.
            if you noslow, then at t=x, you are back on the gun and trigger its switch delay
            (the free switch got wasted), meaning that the switch timer expires at t=x+sd

            now, the question is simple: which occurs first? fd, or x+sd?

            if fd occurs first, then noslowing is a trade-off; on the one hand, it affords
            better mobility, but on the other, you (might) lose out on damage output (because
            you can't shoot as soon as you could've).
            to be exact, this case makes it so that you're delayed by 'sd+x-fd' ms if you noslow.

            if x+sd comes first, then you should noslow, because the fire delay will be limiting
            you anyways. you can be more explicit and affirm that for any x ≤ fd-sd, noslowing
            incurs no penalty on your damage output

            let's take a few guns as case studies.
            first, the m1895 (sd = 250; fd = 375). for any x ≤ 375 - 250, noslowing has no penalty.
            if x > 125ms, then the penalty is simply 250+x-375, or x-125. thus, a lower-skilled
            player with x=200 will lose out on 75ms if they noslow; whether or not this is
            acceptable is dependant on the scenario
            second, the mk18 (sd = 700; fd = 450). for all choices of x, the fire delay elapses
            first, meaning that noslowing will incur a penalty of at least 700-450=350ms
            (specifically, 350+x). this specific gun is thus usually not very good for
            noslow (again; circumstantial).
        */

        // always noslow the last shot
        let shouldNoslow = item.ammo === 1;

        const threatEnt = actor.getVisionInterface().getPrimaryThreat()?.target;
        if (!shouldNoslow && threatEnt !== undefined) {
            // otherwise, check how many shots are required to kill our target
            const target: Mutable<KillIntervalTarget> = {
                isPlayer: true,
                health: 0,
                adrenaline: 0,
                protection: 0
            } satisfies KillIntervalTarget;

            target.health = threatEnt.health;
            if (threatEnt.isPlayer) {
                target.isPlayer = true;
                target.adrenaline = threatEnt.adrenaline;
                target.protection = threatEnt.protectionMult();
            } else {
                target.isPlayer = false;

                if (threatEnt.castTo(TFBuildingType.Sentry)?.isWrangled) {
                    target.protection = 1 - TFSentryConstants.wranglerDamageMod;
                }
            }

            const { count, time, reset } = calculateKillInterval(
                {
                    damage: item.definition.ballistics.damage * (item.definition.bulletCount ?? 1),
                    fireDelay: item.definition.fireDelay
                },
                target
            );

            let effectiveCount = count;

            const flyTime = actor.getFlyTimeToTarget(threatEnt.position);
            if (Number.isFinite(reset)) {
                // try to determine whether 'threatEnt' can get the reset
                // this is very situational, but we can try to build a rough
                // heuristic using the flytime

                // as an easy case, if reset < flytime, then they'd get the reset
                // even if we noclip'd in a straight line towards them

                // we'll arbitrarily give a margin of 30%, with 30% being a number i pulled out of a hat
                if (reset < 1.3 * flyTime) {
                    ++effectiveCount;
                }
            }

            const x = NoslowManager.getNoslowRoundtripLength(actor.difficulty);
            const fd = item.definition.fireDelay;
            const sd = item.definition.switchDelay;

            if (effectiveCount <= item.ammo) {
                // only consider the kill interval metric if it's realizable with our
                // current ammo count (aka no reloading)
                // if so, calculate how much time we're ceding

                if (
                    // next shot will kill
                    effectiveCount === 1
                    || time < 1.5 * reset
                    // time-to-kill is quite shorter than reset time (1.5 is an arbitrary constant)
                ) {
                    // prioritize pumping out shots as fast as we can
                    // thus, only noslow if we can do so without ceding time

                    if (x <= fd - sd) {
                        // our execution is fast enough that we're bound by the fire delay
                        // noslowing incurs no penalty on shot throughput, so we should do it
                        shouldNoslow = true;
                    }
                } else if (effectiveCount <= 4) {
                    // how much time are we ceding by noslowing? more importantly, how
                    // does that compare to the reset time?
                    // for this metric, we arbitrarily choose to only calculate it for
                    // htk's ≤ 4
                    // this mostly helps with dmrs, which often get false-positives otherwise

                    const ceded = (sd + x - fd) * effectiveCount;

                    // the "effective" reset time
                    const realReset = reset - ceded;
                    // corollary: if realReset is less than 0, then that signifies that the amount
                    // of time we lose from noslowing will allow the kill interval to reset. in such
                    // a scenario, we should definitely not noslow

                    const threshold = flyTime * 1.3;
                    // again, we're asked to evaluate whether a reset time is acceptable or not
                    // like last time, we'll just use an arbitrary heuristic of "> 130% flytime"

                    // evaluate whether the two resets are viable
                    const resetViable = reset <= threshold;
                    const realResetViable = realReset <= threshold;

                    if (
                        // if the reset was originally viable, then there's no point trying to not cede time
                        resetViable
                        || !realResetViable
                        // but if the original wasn't viable, then only cede time
                        // if it won't result in the new reset being viable
                    ) {
                        shouldNoslow = true;
                    }
                }
            } else {
                // according to the kill interval, we won't be able to kill our opponent with
                // the ammo we have right now
                // so noslow if doing so doesn't largely hamper our damage output

                // 250 is a magic number i pulled out of a hat. it says "if noslowing makes you cede less than 350ms, do it"
                if (sd + x - fd <= 250) {
                    shouldNoslow = true;
                }
            }
        }

        if (shouldNoslow) {
            this._executingNoslow = true;
            this._noslowStart = actor.game.now;
            this._swapOffTimer.start(
                actor.getBodyInterface().applyTimingError(
                    NoslowManager.getNoslowDelayOff(actor.difficulty),
                    Bias.even
                )
            );
        }
    }

    /**
     * Checks if switch delay and/or fire delay is preventing
     * this weapon from being fired right now
     */
    noWeaponDelaysActive(): boolean {
        const item = this._desiredWeapon;
        const definition = item.definition;

        let cooldown: number;
        switch (definition.defType) {
            case DefinitionType.Gun: {
                cooldown = definition.fireMode === FireMode.Burst
                    ? definition.burstProperties.burstCooldown
                    : definition.fireDelay;
                break;
            }
            case DefinitionType.Melee: {
                cooldown = definition.cooldown;
                break;
            }
            case DefinitionType.Throwable: {
                cooldown = definition.fireDelay;
                break;
            }
        }

        const now = this.actor.game.now;
        const timeToFire = cooldown - (now - item.lastUse);
        const timeToSwitch = this.actor.effectiveSwitchDelay - (now - item.switchDate);

        return timeToFire <= 0 && timeToSwitch <= 0;
    }

    destroy(): void {
        // @ts-expect-error destructor
        this.actor = undefined;
        // @ts-expect-error destructor
        this._swapOffTimer = undefined;
        // @ts-expect-error destructor
        this._swapOnTimer = undefined;
    }
}
