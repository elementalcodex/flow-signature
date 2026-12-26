import test from "node:test";
import assert from "node:assert/strict";
import { SessionController } from "../session-controller.js";

function fixture(t, passage = "ab", options = {}) {
    let now = 0;
    const timers = new Map();
    const saved = [];
    t.mock.method(globalThis, "setTimeout", (fn, delay) => {
        timers.set(fn, now + delay);
        return fn;
    });
    t.mock.method(globalThis, "clearTimeout", fn => timers.delete(fn));
    function advance(ms, dispatch = true) {
        now += ms;
        for (const [fn, due] of timers) {
            if (dispatch && due <= now) {
                timers.delete(fn);
                fn();
            }
        }
    }
    const session = new SessionController(passage, {
        clock: () => now, onFinalize: result => saved.push(result), ...options
    });
    function event(type, key) {
        const code = key.length === 1 ? "Key" + key.toUpperCase() : key;
        return { type, key, code, repeat: false, shiftKey: key === "Shift" };
    }
    const down = key => session.keyDown(event("keydown", key));
    const up = key => session.keyUp(event("keyup", key));
    return { session, saved, timers, advance, down, up };
}

test("ready rejects stray releases, premature interruption, reset and invalid starts", t => {
    const { session, down, up } = fixture(t);
    assert.equal(session.interrupt(), false);
    assert.equal(session.reset("x"), false);
    assert.equal(up("a"), false);
    down("Backspace");
    down("Tab");
    session.keyDown({ key: "a", repeat: true });
    assert.equal(session.state, "ready");
    assert.equal(session.latest, null);
});

test("Shift starts recording, first mistake starts typing, all keys must release", t => {
    const { session, saved, timers, down, up, advance } = fixture(t);
    down("Shift");
    assert.equal(session.state, "recording");
    advance(120);
    down("x");
    up("x");
    assert.equal(session.state, "typing");
    assert.equal(session.reset("x"), false);
    down("a");
    advance(500);
    down("b");
    assert.equal(session.state, "finishing");
    assert.equal(session.reset("x"), false);
    down("c");
    up("b");
    up("Shift");
    assert.equal(saved.length, 0);
    advance(30);
    up("a");
    assert.equal(session.state, "completed");
    assert.equal(timers.size, 0);
    const { metadata, eventCount } = session.latest;
    assert.equal(eventCount, 8);
    assert.equal(metadata.results.totalAttempts, 3);
    assert.deepEqual(metadata.timing, {
        recordingDurationMs: 650, typingDurationMs: 500,
        preTypingDurationMs: 120, postTypingDurationMs: 30
    });
    assert.equal(metadata.quality.completeEventPairs, true);
    assert.equal(metadata.quality.finishingTimedOut, false);
});

test("default deadline keeps typed results and raw unpaired presses without synthetic releases", t => {
    const { session, advance, down, up, saved } = fixture(t);
    down("a");
    advance(2000);
    down("b");
    advance(999);
    assert.equal(session.state, "finishing");
    advance(1);
    assert.equal(session.state, "completed");
    const snapshot = session.latest;
    assert.equal(snapshot.eventCount, 2);
    assert.equal(snapshot.metadata.features.keystrokeCount, 0);
    assert.equal(snapshot.metadata.results.wpm, 12);
    assert.equal(snapshot.metadata.results.accuracy, 100);
    assert.equal(snapshot.metadata.timing.recordingDurationMs, 3000);
    assert.equal(snapshot.metadata.timing.typingDurationMs, 2000);
    assert.deepEqual(snapshot.metadata.quality, {
        completeEventPairs: false, unmatchedKeydowns: 2, finishingTimedOut: true
    });
    assert.equal(up("b"), false);
    down("a");
    assert.equal(session.interrupt(), false);
    assert.equal(session.cancel(), false);
    assert.deepEqual(session.latest, snapshot);
    assert.equal(saved.length, 1);
});

test("configured deadline applies even if timer delivery is delayed", t => {
    const { session, advance, down, up, timers } = fixture(t, "a", { finishingTimeoutMs: 75 });
    down("a");
    advance(2000, false);
    assert.equal(up("a"), false);
    assert.equal(session.latest.metadata.timing.postTypingDurationMs, 75);
    assert.equal(session.latest.metadata.reason, "release-timeout");
    assert.equal(timers.size, 0);
});

test("invalid finishing windows are rejected", () => {
    for (const finishingTimeoutMs of [0, -1, 1.5, NaN, Infinity, 10001]) {
        assert.throws(() => new SessionController("x", { finishingTimeoutMs }), RangeError);
    }
});

test("interruption during recording preserves unavailable typing measurements", t => {
    const { session, saved, down, advance, up } = fixture(t);
    down("Shift");
    advance(23);
    session.interrupt();
    assert.equal(session.state, "interrupted");
    assert.equal(up("Shift"), false);
    assert.equal(session.cancel(), false);
    assert.equal(saved.length, 1);
    const { metadata } = session.latest;
    assert.equal(metadata.reason, "focus-lost");
    assert.equal(metadata.interrupted, true);
    assert.equal(metadata.results.accuracy, null);
    assert.equal(metadata.timing.recordingDurationMs, 23);
    assert.equal(metadata.quality.unmatchedKeydowns, 1);
});

test("deliberate cancellation freezes partial results independently of future activity", t => {
    const { session, saved, down, up, advance } = fixture(t);
    down("a");
    advance(200);
    session.cancel("next-exercise");
    assert.equal(session.state, "cancelled");
    assert.equal(session.interrupt(), false);
    const previous = session.latest;
    assert.equal(previous.metadata.status, "cancelled");
    assert.equal(previous.metadata.reason, "next-exercise");
    assert.equal(previous.metadata.interrupted, false);
    assert.equal(previous.metadata.timing.typingDurationMs, 200);
    saved[0].metadata.status = "modified";
    session.latest.events.pop();
    assert.equal(session.reset("bc"), true);
    assert.equal(up("a"), false);
    down("b");
    assert.deepEqual(session.latest, previous);
    session.interrupt();
    assert.equal(session.latest.metadata.status, "interrupted");
    assert.equal(saved.length, 2);
});

test("cancelling ready exercises does not fabricate records or erase previous results", t => {
    const { session, saved, down, up } = fixture(t, "a");
    down("a");
    up("a");
    const original = session.latest;
    session.reset("ab");
    session.cancel();
    assert.equal(session.state, "cancelled");
    assert.deepEqual(session.latest, original);
    assert.equal(saved.length, 1);
});

test("blur and cancellation during finishing preserve completion and clear stale timers", t => {
    const { session, saved, down, timers } = fixture(t, "a");
    down("a");
    const stale = [...timers.keys()][0];
    session.interrupt();
    assert.equal(session.state, "completed");
    assert.equal(session.latest.metadata.quality.completeEventPairs, false);
    assert.equal(timers.size, 0);
    session.reset("b");
    down("b");
    stale();
    assert.equal(session.state, "finishing");
    session.cancel();
    assert.equal(session.state, "completed");
    assert.equal(saved.length, 2);
    assert.equal(timers.size, 0);
});

test("dispose releases timer, blocks further exercises and suppresses callbacks", t => {
    const { session, timers, saved, down, advance } = fixture(t, "a");
    down("a");
    session.dispose();
    session.dispose();
    advance(2000);
    assert.equal(timers.size, 0);
    assert.equal(saved.length, 0);
    assert.equal(session.reset("a"), false);
});
