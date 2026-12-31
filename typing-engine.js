
import { monotonicNow } from "./clock.js";

export class TypingEngine {
    constructor(passage, { clock = monotonicNow, ignoreCase = false } = {}) {
        this.ignoreCase = ignoreCase;
        this.clock = clock;
        this.passage = passage;
        this.reset();
    }

    reset() {
        this.position = 0;
        this.characters = [];
        this.totalAttempts = 0;
        this.correctAttempts = 0;
        this.startTime = null;
        this.endTime = null;
        this.state = "ready";
        this.lastAttemptCorrect = null;
    }

    type(character, timestamp) {
        if (this.state === "complete" || this.state === "interrupted") {
            return;
        }

        const now = timestamp ?? this.clock();
        if (this.state === "ready") {
            this.startTime = now;
            this.state = "running";
        }

        const expected = this.passage[this.position];
        const correct = character === expected ||
            (this.ignoreCase && character.toLowerCase() === expected);

        this.totalAttempts++;
        this.lastAttemptCorrect = correct;

        // Strict mode: do not advance on mistakes.
        if (!correct) {
            return false;
        }

        this.correctAttempts++;

        this.characters.push({
            expected,
            typed: character,
            correct
        });

        this.position++;

        if (this.position >= this.passage.length) {
            this.endTime = now;
            this.state = "complete";
        }

        return true;
    }

    backspace() {
        // Strict mode does not require corrections.
        // Backspace is recorded but does not change progress.
        return;
    }

    interrupt(timestamp) {
        if (this.state === "interrupted" || this.state === "complete") return;
        if (this.startTime !== null) {
            this.endTime = timestamp ?? this.clock();
        }
        this.state = "interrupted";
    }

    get typingDurationMs() {
        if (this.startTime === null) return null;
        return (this.endTime ?? this.clock()) - this.startTime;
    }

    get elapsedSeconds() {
        // Keep the ready-state display and v1 numeric fallback.
        return (this.typingDurationMs ?? 0) / 1000;
    }

    get accuracy() {
        if (this.totalAttempts === 0) {
            return 100;
        }

        return (this.correctAttempts / this.totalAttempts) * 100;
    }

    get wpm() {
        const minutes = this.elapsedSeconds / 60;

        if (minutes <= 0) {
            return 0;
        }

        return (this.position / 5) / minutes;
    }

    get progress() {
        return this.position / this.passage.length;
    }
}
