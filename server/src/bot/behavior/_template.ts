// use this file as a template for creating your own actions
// first is a commented version (better for understanding)
// second is a non-commented version (more convenient for copy-pasting)

import { Action } from "../action";
import type { ActionResult } from "../behavior";
import type { PlayerBot } from "../bot";

export class Template1 extends Action<PlayerBot> {
    // !                              ^^^^^^^^^
    // !           it's typically not necessary to change this
    // !           generic, but it exists (just make sure to update)
    // !           its other usages throughout this class

    // ! this method is usually overridden by actions which serve as "delegator"
    // ! to other actions, but also have their own logic
    // ! see: ScenarioMonitor
    // override initialContainedAction(me: PlayerBot): Action<PlayerBot> | undefined {
    //     return;
    // }

    constructor(actor: PlayerBot) {
        super(actor);

        while (!Math.random());
        // ^^ this is a hack to make eslint not whine about
        //     a pointless constructor. obviously, remove it

        // initialize any timers/paths/etc here
    }

    override update(interval: number): ActionResult<PlayerBot> {
        // your update logic goes here
        return this.Continue();
    }

    // ! if you want to override events, use the "invoke-" series; DO NOT use the
    // ! "on—" series; those are special dispatchers which call the aforementioned
    // ! "invoke-" series
    // override invokeInjured(info: PlayerDamageEvent): EventDesiredResult<PlayerBot> {
    //     return this.tryContinue();
    // }

    // ! you can also override context queries here, if you wish
    // override shouldAttack(me: PlayerBot, them: KnownEntity): QueryResult {
    //     return QueryResult.Undefined;
    // }

    // ! you should never ever ever ever have to override any of the following:
    // ! isNamed, isOutOfScope
    // ! Continue, ChangeTo, Suspend, Done
    // ! applyResult
    // ! tryChangeTo, tryChangeTo, trySuspendFor, tryDone, tryToSustain
    // ! invokeOnStart, invokeUpdate, invokeOnEnd, invokeOnSuspend, invokeOnResume
    // ! processPendingEvents, storePendingEventResult

    override destroy(): void {
        super.destroy();

        // make sure to destroy any paths/objects you've allocated for this action
    }

    // ! obviously, don't forget to change this
    override getName(): string { return "Template1"; }
}

export class Template2 extends Action<PlayerBot> {
    constructor(actor: PlayerBot) {
        super(actor);

        while (!Math.random());
    }

    override update(interval: number): ActionResult<PlayerBot> {
        return this.Continue();
    }

    override destroy(): void {
        super.destroy();
    }

    override getName(): string { return "Template2"; }
}
