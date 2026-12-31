import test from "node:test";
import assert from "node:assert/strict";
import { SessionController } from "../session-controller.js";
import { createPracticePassage } from "../practice-text.js";
import { replayEdits } from "../edit-history.js";
import { KeystrokeRecorder } from "../keystroke-recorder.js";

function fixture(t, text = "ab", settings = {}) {
    let now = 500;
    const results = [];
    const timers = new Map();
    t.mock.method(globalThis, "setTimeout", (fn, delay) => {
        timers.set(fn, delay);
        return fn;
    });
    t.mock.method(globalThis, "clearTimeout", fn => timers.delete(fn));
    const session = new SessionController(createPracticePassage({ original: text }, settings), {
        clock: () => now, onFinalize: result => results.push(result), finishingTimeoutMs: 100
    });
    function event(type, key) {
        const code = key.length === 1 ? "Key" + key.toUpperCase() : key;
        return { type, key, code, timeStamp: now };
    }
    const down = (key, fields) => session.keyDown({ ...event("keydown", key), ...fields });
    const up = key => session.keyUp(event("keyup", key));
    const tap = key => {
        const result = down(key);
        up(key);
        return result;
    };
    return { session, results, timers, down, up, tap, advance(ms) { now += ms; } };
}

test("incorrect, incomplete and extra text stay editable through unsuccessful Enter", t => {
    const { session, tap } = fixture(t);
    tap("A");
    assert.equal(tap("Enter"), false);
    assert.equal(tap("x"), true);
    assert.equal(tap("Enter"), false);
    assert.equal(session.engine.buffer, "Ax");
    tap("Backspace");
    tap("b");
    assert.equal(session.engine.matchesTarget, true);
    assert.equal(session.state, "typing");
    tap("z");
    assert.equal(tap("Enter"), false);
    assert.equal(session.latest, null);
    tap("Backspace");
    assert.equal(tap("Enter"), true);
    assert.equal(session.state, "completed");
    const result = session.latest;
    assert.equal(result.buffer, "Ab");
    assert.equal(replayEdits(result.edits), "Ab");
    assert.deepEqual(result.completionAttempts.map(a => a.successful), [false, false, false, true]);
    assert.deepEqual(result.attempts.map(a => a.strokeId), [1, 3, 6, 7]);
    assert.deepEqual(result.edits.map(e => e.strokeId), [1, 3, 5, 6, 7, 9]);
    assert.deepEqual(result.edits.filter(e => e.operation === "delete").map(e => e.removedAttemptId), [2, 4]);
    for (const attempt of result.completionAttempts) {
        const stroke = result.strokes[attempt.strokeId - 1];
        assert.equal(stroke.key, "Enter");
        assert.equal(stroke.downMs, attempt.timestampMs);
        assert.equal(stroke.upMs, 0);
    }
    assert.equal(result.metadata.features.keystrokeCount, 10);
    for (const name of ["errors", "rhythm", "results"]) assert.equal(name in result.metadata, false);
});

test("ready Enter is ignored, empty Backspace starts recording and subsequent Enter is recorded", t => {
    const { session, tap, advance } = fixture(t);
    assert.equal(tap("Enter"), undefined);
    assert.equal(session.state, "ready");
    advance(10);
    tap("Backspace");
    assert.equal(session.state, "recording");
    assert.equal(tap("Enter"), false);
    session.interrupt();
    const result = session.latest;
    assert.equal(result.eventCount, 4);
    assert.equal(result.metadata.timing.recordingDurationMs, 0);
    assert.equal(result.metadata.natural.backspaceCount, 1);
    assert.deepEqual(result.attempts, []);
    assert.equal(result.edits[0].operation, "backspace-noop");
    assert.equal(result.completionAttempts.length, 1);
    assert.equal(result.metadata.timing.firstInsertionMs, null);
    assert.equal(result.metadata.timing.lastEffectiveEditMs, null);
});

test("Shift, failed Enter, final deletion, review and release retain distinct boundaries", t => {
    const { session, tap, down, up, advance } = fixture(t, "A");
    tap("Shift");
    advance(10);
    tap("A");
    advance(10);
    tap("x");
    advance(20);
    tap("Enter");
    advance(30);
    tap("Backspace");
    advance(50);
    down("Enter");
    advance(5);
    up("Enter");
    assert.deepEqual(session.latest.metadata.timing, {
        firstInsertionMs: 10, lastEffectiveEditMs: 70, successfulEnterMs: 120, recordingDurationMs: 125,
        productionDurationMs: 60, completionDurationMs: 110, reviewDurationMs: 50
    });
    assert.equal(session.latest.metadata.natural.countedKeyPresses, 3);
    assert.equal(session.latest.metadata.natural.netProductionWpm, 200);
    assert.deepEqual(session.latest.completionAttempts.map(a => a.timestampMs), [40, 120]);
});

test("generated case and punctuation settings survive controller construction", t => {
    const { session, tap } = fixture(t, "A!", { capitalization: "required", punctuation: "required" });
    tap("a");
    tap("!");
    assert.equal(tap("Enter"), false);
    tap("Backspace");
    tap("Backspace");
    tap("A");
    assert.equal(tap("Enter"), false);
    tap("!");
    assert.equal(tap("Enter"), true);
    assert.equal(session.latest.metadata.capitalization, "required");
    assert.equal(session.latest.metadata.punctuation, "required");
    assert.equal(session.latest.metadata.typingMode, "natural");
});

test("caller metadata cannot supply stale strict analyses or override active settings", t => {
    const { session, up, tap } = fixture(t, "a");
    const metadata = { typingMode: "strict", errors: {}, rhythm: {}, results: {}, exerciseId: "example" };
    session.keyDown({ type: "keydown", key: "a", code: "KeyA" }, metadata);
    up("a");
    tap("Enter");
    const saved = session.latest.metadata;
    assert.equal(saved.typingMode, "natural");
    assert.equal(saved.exerciseId, "example");
    for (const field of ["errors", "rhythm", "results"]) {
        assert.equal(field in saved, false);
        assert.equal(field in metadata, true);
    }
});

test("suppressed input cannot reuse a prior event or fabricate completion", t => {
    const { session, down, up, tap } = fixture(t, "a");
    down("a");
    down("a", { repeat: true });
    down("x", { ctrlKey: true });
    down("Backspace", { repeat: true });
    down("Enter", { repeat: true });
    down("Tab");
    assert.equal(up("x"), false);
    const original = KeystrokeRecorder.prototype.record;
    t.mock.method(KeystrokeRecorder.prototype, "record", function(event, ...args) {
        if (event.suppressed) return;
        return original.call(this, event, ...args);
    });
    down("b", { suppressed: true });
    down("Enter", { suppressed: true });
    assert.equal(session.state, "typing");
    up("a");
    tap("Enter");
    assert.equal(session.latest.edits.length, 1);
    assert.equal(session.latest.completionAttempts.length, 1);
    assert.equal(session.latest.eventCount, 4);
});

test("finishing waits for outstanding releases and finalizes only once", t => {
    const { session, results, timers, down, up } = fixture(t, "a");
    down("Shift");
    down("A");
    down("Enter");
    assert.equal(session.state, "finishing");
    const [timeout] = timers.keys();
    down("Enter");
    down("Backspace");
    up("Enter");
    up("A");
    assert.equal(session.latest, null);
    up("Shift");
    assert.equal(timers.size, 0);
    const result = session.latest;
    assert.equal(result.metadata.quality.completeEventPairs, true);
    assert.equal(result.strokes.length, 3);
    timeout();
    assert.equal(up("Enter"), false);
    down("x");
    results[0].edits.length = 0;
    assert.deepEqual(session.latest, result);
    assert.equal(results.length, 1);
});

test("timeout preserves successful Enter even with two missing releases", t => {
    const { session, down, up, timers, advance } = fixture(t, "a");
    down("a");
    advance(25);
    down("Enter");
    const [[timeout, delay]] = timers;
    assert.equal(delay, 100);
    advance(150);
    timeout();
    assert.equal(session.state, "completed");
    assert.equal(session.latest.metadata.timing.recordingDurationMs, 125);
    assert.equal(session.latest.metadata.timing.successfulEnterMs, 25);
    assert.equal(session.latest.metadata.timing.firstInsertionMs, 0);
    assert.equal(session.latest.metadata.quality.unmatchedKeydowns, 2);
    assert.equal(session.latest.metadata.quality.finishingTimedOut, true);
    assert.equal(up("Enter"), false);
    assert.equal(session.latest.strokes[1].upMs, null);
});

for (const [action, status] of [["interrupt", "interrupted"], ["cancel", "cancelled"]]) {
    test(`${action} before Enter preserves unfinished evidence even at an exact match`, t => {
        const { session, tap, advance } = fixture(t, "a");
        tap("a");
        advance(75);
        session[action]();
        assert.equal(session.state, status);
        assert.equal(session.latest.metadata.timing.successfulEnterMs, null);
        assert.equal(session.latest.metadata.timing.recordingDurationMs, 75);
        assert.equal(session.latest.buffer, "a");
        assert.equal(session[action](), false);
    });

    test(`${action} during finishing preserves successful completion`, t => {
        const { session, tap, down, timers } = fixture(t, "a");
        tap("a");
        down("Enter");
        session[action]();
        assert.equal(session.state, "completed");
        assert.equal(session.latest.metadata.quality.unmatchedKeydowns, 1);
        assert.equal(timers.size, 0);
    });
}

test("reset isolates natural evidence and restores automatic strict completion for text", t => {
    const { session, tap } = fixture(t, "a");
    tap("a");
    tap("Enter");
    const previous = session.latest;
    session.reset("x");
    assert.deepEqual(session.latest, previous);
    tap("x");
    assert.equal(session.state, "completed");
    assert.equal(session.latest.attempts[0].correct, true);
    assert.equal("edits" in session.latest, false);
    session.reset(createPracticePassage({ text: "b" }));
    tap("Backspace");
    tap("b");
    tap("Enter");
    assert.equal(session.latest.edits[0].operation, "backspace-noop");
    assert.equal(session.latest.attempts[0].attemptId, 1);
    assert.equal(session.latest.completionAttempts.length, 1);
});
