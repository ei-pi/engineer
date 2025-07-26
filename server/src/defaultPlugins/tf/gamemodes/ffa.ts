import type { TFDriver } from "../../tfDriver";
import { engiMelees, giveGear, giveGun, giveMeleeFromPool, spawnDispenser, spawnSentry, spawnTelePair } from "./util";

export function ffa(driver: TFDriver): void {
    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        giveGun(p, "rescue_ranger", { preload: true });
        spawnSentry(p, { forceLevel: 2 });
        spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        spawnTelePair(p, { forceLevel: 2 });
        giveMeleeFromPool(p, engiMelees);
    });
}
