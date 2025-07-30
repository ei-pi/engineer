import type { Vector } from "@common/utils/vector";
import type { GameObject } from "../../objects/gameObject";
import { BotVision } from "../core/interfaces/botVision";
import { Difficulty, PlayerBot } from "./playerBot";

export class PlayerVision extends BotVision {
    override isIgnored(subject?: GameObject): boolean {
        if (subject === undefined) return true;

        if (subject.isPlayer) {
            // potential improvements:
            // - people under tables & bushes
            // - ghillie suit
            return subject.dead || subject.disconnected;
        }

        return subject.dead;
    }

    override isVisibleEntityNoticed(subject: GameObject): boolean {
        if (subject.isPlayer && this.bot.isEnemy(subject)) {
            if (subject.action !== undefined) {
                // always notice players executing actions,
                // since they make noise and/or emit visual cues (particles)
                return true;
            }
        }

        return true;
    }

    override isAbleToSee(target: GameObject | Vector): boolean {
        if (this.bot instanceof PlayerBot && this.bot.difficulty === Difficulty.Cheating) return true;
        return super.isAbleToSee(target);
    }

    override getMaxVisionRange(): number {
        if (this.bot instanceof PlayerBot) {
            switch (this.bot.difficulty) {
                case Difficulty.Easy: { return 70; }
                case Difficulty.Normal: { return 130; }
                case Difficulty.Hard: { return 160; }
                case Difficulty.Expert: { return 220; }
                case Difficulty.Cheating: { return Infinity; }
            }
        }

        return 100;
    }

    override getMinRecognizeTime(): number {
        if (this.bot instanceof PlayerBot) {
            switch (this.bot.difficulty) {
                case Difficulty.Easy: { return 1000; }
                case Difficulty.Normal: { return 500; }
                case Difficulty.Hard: { return 300; }
                case Difficulty.Expert: { return 200; }
                case Difficulty.Cheating: { return 0; }
            }
        }

        return 1000;
    }

    override getTriggerReactionTime(): number {
        if (this.bot instanceof PlayerBot) {
            switch (this.bot.difficulty) {
                case Difficulty.Easy: { return 400; }
                case Difficulty.Normal: { return 300; }
                case Difficulty.Hard: { return 200; }
                case Difficulty.Expert: { return 100; }
                case Difficulty.Cheating: { return 0; }
            }
        }

        return 200;
    }
}
