
export class TypingEngine {
    constructor(passage) {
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

    type(character) {
        if (this.state === "complete") {
            return;
        }

        if (this.state === "ready") {
            this.startTime = performance.now();
            this.state = "running";
        }

        const expected = this.passage[this.position];
        const correct = character === expected;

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
            this.endTime = performance.now();
            this.state = "complete";
        }

        return true;
    }

    backspace() {
        // Strict mode does not require corrections.
        // Backspace is recorded but does not change progress.
        return;
    }

    get elapsedSeconds() {
        if (this.startTime === null) {
            return 0;
        }

        const end = this.endTime ?? performance.now();

        return (end - this.startTime) / 1000;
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
