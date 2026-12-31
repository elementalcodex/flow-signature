import test from "node:test";
import assert from "node:assert/strict";
import { EditHistory, replayEdits } from "../edit-history.js";
import { KeystrokeRecorder } from "../keystroke-recorder.js";
import { createPracticePassage } from "../practice-text.js";

function down(key, fields = {}) {
    return { type: "keydown", key, timestamp: 0, ...fields };
}

test("recorder strokes link across modifiers, overlapping keys and missing releases", () => {
    const history = new EditHistory({ text: "ab" });
    const recorder = new KeystrokeRecorder();
    recorder.start();
    for (const [key, code, time] of [
        ["Shift", "ShiftLeft", 100], ["A", "KeyA", 110], ["x", "KeyX", 112],
        ["Backspace", "Backspace", 115], ["b", "KeyB", 120]
    ]) {
        recorder.record({ type: "keydown", key, code }, history.position, history.expected, time);
        history.record(recorder.events.at(-1));
    }
    recorder.record({ type: "keyup", key: "x", code: "KeyX" }, 2, null, 130);
    assert.equal(history.record(recorder.events.at(-1)), null);
    const session = recorder.getSession();
    assert.deepEqual(session.attempts, []);
    assert.deepEqual(history.edits.map(e => e.strokeId), [2, 3, 4, 5]);
    assert.deepEqual(history.attempts.map(a => a.strokeId), [2, 3, 5]);
    for (const a of history.attempts) {
        const stroke = session.strokes[a.strokeId - 1];
        assert.deepEqual([a.typed, a.code, a.timestampMs, a.position, a.expected],
            [stroke.key, stroke.code, stroke.downMs, stroke.position, stroke.expected]);
    }
    assert.equal(history.edits[2].removedAttemptId, 2);
    assert.equal(history.matchesTarget, true);
    assert.equal(history.buffer, "Ab");
});

test("acceptance is independent of positional agreement and overflow", () => {
    const history = new EditHistory({ text: "abc" });
    for (const key of "Axbc") history.record(down(key));
    assert.deepEqual(history.attempts.map(a => a.matchesTargetAtPosition), [true, false, false, null]);
    assert.ok(history.attempts.every(a => a.accepted && a.strokeId === null && !("correct" in a)));
    assert.equal(history.attempts[3].expected, null);
    assert.equal(history.buffer, "Axbc");
});

test("generated practice preserves required case and punctuation through replacement", () => {
    const history = new EditHistory(createPracticePassage({ original: "A!" },
        { capitalization: "required", punctuation: "required" }));
    for (const key of ["a", "Backspace", "A", "!"]) history.record(down(key));
    assert.deepEqual(history.attempts.map(a => a.matchesTargetAtPosition), [false, true, true]);
    assert.equal(history.matchesTarget, true);
});

test("serialized history replays every prefix including identical replacements and no-ops", () => {
    const history = new EditHistory({ text: "a" });
    const back = "Backspace";
    const states = ["", "", "A", "AA", "A", "AA", "A", "", "", " ", " 2", " 2!"];
    const keys = [back, "A", "A", back, "A", back, back, back, " ", "2", "!"];
    for (const [i, key] of keys.entries()) {
        history.record(down(key, { strokeId: i + 1 }));
        assert.equal(history.buffer, states[i + 1]);
    }
    const edits = JSON.parse(JSON.stringify(history.edits));
    assert.deepEqual(states.map((_, i) => replayEdits(edits, i)), states);
    assert.equal(replayEdits(edits), history.buffer);
    assert.deepEqual(edits.filter(e => e.operation === "delete").map(e => e.removedAttemptId), [2, 3, 1]);
    assert.deepEqual(edits.filter(e => e.operation === "backspace-noop").map(e => e.editId), [1, 8]);
    assert.deepEqual(history.attempts.map(a => a.typed), [..."AAA 2!"]);
});

test("exposed records and snapshots cannot mutate past evidence", () => {
    const history = new EditHistory({ text: "a" });
    const press = down("A");
    const edit = history.record(press);
    press.key = "z";
    const attempts = history.attempts;
    assert.throws(() => { edit.character = "z"; }, TypeError);
    assert.throws(() => { attempts[0].typed = "z"; }, TypeError);
    history.edits.pop();
    history.attempts.pop();
    history.record(down("Backspace"));
    assert.deepEqual(history.attempts, attempts);
    assert.equal(replayEdits(history.edits, 1), "A");
});

test("repeat, release, modifier and unsupported input create no edits", () => {
    const history = new EditHistory({ text: "a" });
    for (const event of [down("Shift"), down("ab"), down("Enter"), down("a", { repeat: true }),
        down("Backspace", { repeat: true }), down("a", { type: "keyup" })]) {
        assert.equal(history.record(event), null);
    }
    assert.deepEqual(history.edits, []);
    assert.deepEqual(history.attempts, []);
});

test("invalid time, identity or stale context fails before editing", () => {
    const history = new EditHistory({ text: "ab" });
    history.record(down("a", { strokeId: 5, timestamp: 10 }));
    for (const fields of [{ strokeId: 5 }, { strokeId: 4 }, { strokeId: 0 }, { timestamp: NaN },
        { timestamp: 9 }, { position: 0 }, { expected: "a" }]) {
        assert.throws(() => history.record(down("Backspace", { timestamp: 10, ...fields })), RangeError);
    }
    assert.equal(history.buffer, "a");
    assert.equal(history.record(down("Backspace", { timestamp: 10, strokeId: 6 })).removedAttemptId, 1);
    assert.equal(history.edits.length, 2);
});

test("replay detects broken provenance and invalid prefix bounds", () => {
    const history = new EditHistory({ text: "a" });
    for (const key of ["a", "Backspace"]) history.record(down(key));
    const [insert, deletion] = history.edits;
    assert.throws(() => replayEdits([insert], 2), RangeError);
    assert.throws(() => replayEdits([{ ...insert, attemptId: 2 }]), RangeError);
    assert.throws(() => replayEdits([insert, { ...deletion, removedAttemptId: 2 }]), RangeError);
    assert.throws(() => replayEdits([deletion]), RangeError);
});
