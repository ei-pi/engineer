import type { TFDriver } from "../../tfDriver";
import { giveGear, giveGun, spawnDispenser } from "./util";

export function ffa(driver: TFDriver): void {
    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        giveGun(p, "grenade_launcher");
        // spawnSentry(p, { forceLevel: 2 });
        spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        // spawnTelePair(p, { forceLevel: 2 });
        // giveMeleeFromPool(p, engiMelees);
    });
}
