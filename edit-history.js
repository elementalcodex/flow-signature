import { NaturalTypingEngine } from "./natural-typing-engine.js";

// One history owns one engine so edits cannot bypass the evidence log.
export class EditHistory {
    #engine;
    #attempts = [];
    #edits = [];
    #retained = [];
    #lastStrokeId = 0;

    constructor(practice) {
        this.#engine = new NaturalTypingEngine(practice);
    }

    get passage() { return this.#engine.passage; }
    get buffer() { return this.#engine.buffer; }
    get position() { return this.#engine.position; }
    get expected() { return this.#engine.expected; }
    get matchesTarget() { return this.#engine.matchesTarget; }
    get attempts() { return this.#attempts.slice(); }
    get edits() { return this.#edits.slice(); }

    // Consume a recorder event, whose timestamp is already session-relative.
    record(press) {
        const { type, key, repeat, code = null, strokeId = null, timestamp } = press;
        if (type !== "keydown" || repeat || typeof key !== "string" ||
            (key !== "Backspace" && !/^[ -~]$/.test(key))) return null;

        const position = this.position;
        const expected = this.expected;
        if ((strokeId !== null && (!Number.isSafeInteger(strokeId) || strokeId <= this.#lastStrokeId)) ||
            (code !== null && typeof code !== "string") ||
            !Number.isFinite(timestamp) || timestamp < (this.#edits.at(-1)?.timestampMs ?? 0) ||
            (press.position !== undefined && press.position !== position) ||
            (press.expected !== undefined && press.expected !== expected)) {
            throw new RangeError("Inconsistent edit evidence");
        }

        const edit = {
            editId: this.#edits.length + 1, strokeId, timestampMs: timestamp,
            positionBefore: position
        };
        if (key === "Backspace") {
            const removedCharacter = this.#engine.backspace();
            edit.operation = removedCharacter === null ? "backspace-noop" : "delete";
            edit.removedCharacter = removedCharacter;
            edit.removedAttemptId = this.#retained.pop() ?? null;
        } else {
            const comparison = this.passage.settings.capitalization === "ignored"
                ? key.toLowerCase() : key;
            if (!this.#engine.type(key)) return null;
            const attemptId = this.#attempts.length + 1;
            this.#attempts.push(Object.freeze({
                attemptId, strokeId, code, timestampMs: timestamp, position, expected,
                typed: key, accepted: true,
                matchesTargetAtPosition: expected === null ? null : comparison === expected
            }));
            this.#retained.push(attemptId);
            edit.operation = "insert";
            edit.character = key;
            edit.attemptId = attemptId;
        }
        edit.positionAfter = this.position;
        if (strokeId !== null) this.#lastStrokeId = strokeId;
        this.#edits.push(Object.freeze(edit));
        return edit;
    }
}

// Replay a prefix of recorded edits without needing the live engine or target.
export function replayEdits(edits, count = edits.length) {
    if (!Number.isSafeInteger(count) || count < 0 || count > edits.length) {
        throw new RangeError("Invalid edit count");
    }
    const retained = [];
    let nextAttemptId = 1;
    for (let i = 0; i < count; i++) {
        const edit = edits[i];
        if (edit.editId !== i + 1 || edit.positionBefore !== retained.length) {
            throw new RangeError("Disordered edit history");
        }
        if (edit.operation === "insert") {
            if (edit.attemptId !== nextAttemptId++ || typeof edit.character !== "string" ||
                !/^[ -~]$/.test(edit.character)) throw new RangeError("Invalid insertion");
            retained.push(edit);
        } else if (edit.operation === "delete") {
            const removed = retained.pop();
            if (!removed || removed.attemptId !== edit.removedAttemptId ||
                removed.character !== edit.removedCharacter) {
                throw new RangeError("Deletion does not match insertion");
            }
        } else if (edit.operation !== "backspace-noop" || retained.length ||
            edit.removedCharacter !== null || edit.removedAttemptId !== null) {
            throw new RangeError("Invalid edit operation");
        }
        if (edit.positionAfter !== retained.length) throw new RangeError("Invalid edit position");
    }
    return retained.map(edit => edit.character).join("");
}
