import { GasState } from "@common/constants";
import { TFTeam } from "@common/utils/tfTeam";
import { Vec } from "@common/utils/vector";
import { exec, fork } from "node:child_process";
import { resolve } from "node:path";
import type { TFDriver } from "../../tfDriver";
import { assignToTeam, disableLootDrop, engiMelees, engiPrimaries, engiSecondaries, giveGear, giveGunFromPool, giveMeleeFromPool, preventSelfDamage, spawnDispenser, spawnSentry, standardMelees as standardMeleePool, standardPrimaryPool, standardSecondaryPool } from "./util";

const setupTime = 60; // seconds

export function vsBotsDefense(driver: TFDriver): void {
    const game = driver.game;
    const teamSize = game.teamSize;

    let playerCount = 0;
    let setupStarted = false;

    disableLootDrop(driver);

    driver.on("player_did_connect", p => {
        const mapHalf = Vec.create(game.map.width / 2, game.map.height / 2);

        ++playerCount;
        if (playerCount <= (teamSize as number)) {
            assignToTeam(p, TFTeam.RED);

            spawnSentry(p, { forceLevel: 2 });
            spawnDispenser(p, { forceLevel: 2, startMetal: 400 });

            giveGunFromPool(p, engiPrimaries);
            giveGunFromPool(p, engiSecondaries);
            giveMeleeFromPool(p, engiMelees);

            giveGear(p, 3);
        } else {
            p.tfMetal = Infinity;
            giveGear(p, 1);

            assignToTeam(p, TFTeam.BLU);

            spawnDispenser(p, { forceLevel: 2 });

            giveGunFromPool(p, standardPrimaryPool);
            giveGunFromPool(p, standardSecondaryPool);
            giveMeleeFromPool(p, standardMeleePool);
        }

        if ((playerCount === teamSize as number) && !setupStarted) {
            setupStarted = true;

            const gas = game.gas;
            gas.state = GasState.Waiting;
            gas.currentDuration = setupTime;
            gas.completionRatio = 1;
            gas.completionRatioDirty = true;
            gas.countdownStart = game.now;
            gas.oldPosition = mapHalf;
            gas.newPosition = mapHalf;
            gas.oldRadius = 2048;
            gas.newRadius = 2048;
            gas.dirty = true;

            game.addTimeout(() => {
                gas.state = GasState.Inactive;
                gas.dirty = true;

                exec("tsx ../tests/src/stressTest.ts", (error, stdout: string, stderr: string) => {
                    if (error) console.error("Error", error);
                    console.log(stdout);
                    console.log(stderr);
                });

                game.addTimeout(() => {
                    // @ts-expect-error private field gaming
                    if (!game._started) {
                        // @ts-expect-error private field gaming
                        game._started = true;
                        game.setGameData({ startedTime: game.now });
                    }
                }, 1e3);
            }, setupTime * 1e3);
        }
    });

    driver.on("gas_will_advance", (_, ev) => ev.cancel());

    preventSelfDamage(driver, TFTeam.BLU);

    driver.on("player_disconnect", p => {
        if (p.canDespawn) --playerCount;
    });
}
