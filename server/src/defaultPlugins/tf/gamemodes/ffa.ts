import type { TFDriver } from "../../tfDriver";
import { engiMelees, engiPrimaries, engiSecondaries, giveGear, giveGunFromPool, giveMeleeFromPool, spawnDispenser, spawnSentry, spawnTelePair } from "./util";

export function ffa(driver: TFDriver): void {
    driver.on("player_did_connect", p => {
        giveGear(p, 3);
        spawnSentry(p, { forceLevel: 2 });
        spawnDispenser(p, { forceLevel: 2, startMetal: 400 });
        spawnTelePair(p, { forceLevel: 2 });
        giveGunFromPool(p, engiPrimaries);
        giveGunFromPool(p, engiSecondaries);
        giveMeleeFromPool(p, engiMelees);
    });
}
