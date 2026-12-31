import { createPracticePassage, matchesPracticeText } from "./practice-text.js";

// One engine per exercise. The caller owns keyboard events and finalization.
export class NaturalTypingEngine {
    #passage;
    #buffer = "";

    constructor(passage, settings = passage.settings) {
        this.#passage = createPracticePassage(passage, settings);
        if (this.#passage.settings.typingMode !== "natural") {
            throw new RangeError("NaturalTypingEngine requires natural mode");
        }
    }

    get passage() {
        return this.#passage;
    }

    get buffer() {
        return this.#buffer;
    }

    get position() {
        return this.#buffer.length;
    }

    get expected() {
        return this.#passage.text[this.position] ?? null;
    }

    // A match permits a future completion request. It never locks the buffer.
    get matchesTarget() {
        return matchesPracticeText(this.#buffer, this.#passage);
    }

    // The return value indicates insertion, independent of target agreement.
    type(character) {
        if (typeof character !== "string" || !/^[ -~]$/.test(character)) {
            return false;
        }
        this.#buffer += character;
        return true;
    }

    // Return the removed character, or null for an empty-buffer press.
    backspace() {
        if (!this.position) return null;
        const removed = this.#buffer.at(-1);
        this.#buffer = this.#buffer.slice(0, -1);
        return removed;
    }
}
