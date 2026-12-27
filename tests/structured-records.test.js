import test from "node:test";
import assert from "node:assert/strict";
import { SessionController } from "../session-controller.js";
import { KeystrokeAnalyzer } from "../keystroke-analyzer.js";

function fixture(t, text) {
    let now = 1000;
    const session = new SessionController(text, { clock: () => now });
    t.after(() => session.dispose());
    function send(type, key, code, extra) {
        const event = { type, key, code, repeat: false, shiftKey: false, ...extra };
        return type === "keydown" ? session.keyDown(event) : session.keyUp(event);
    }
    return {
        session,
        down: (key, code, extra) => send("keydown", key, code, extra),
        up: (key, code, extra) => send("keyup", key, code, extra),
        advance(ms) { now += ms; }
    };
}

test("overlap preserves press order, original cursor context and raw release key", t => {
    const { session, down, up, advance } = fixture(t, "ab");
    down("a", "KeyA");
    advance(25);
    down("b", "KeyB");
    advance(50);
    up("b", "KeyB");
    advance(10);
    up("A", "KeyA", { shiftKey: true });
    const { events, strokes, attempts, metadata } = session.latest;
    assert.deepEqual(events.map(e => [e.strokeId, e.position, e.expected, e.key]), [
        [1, 0, "a", "a"], [2, 1, "b", "b"], [2, 1, "b", "b"], [1, 0, "a", "A"]
    ]);
    assert.equal(events[3].shift, true);
    assert.deepEqual(strokes, [
        { strokeId: 1, key: "a", code: "KeyA", position: 0, expected: "a", downMs: 0, upMs: 85 },
        { strokeId: 2, key: "b", code: "KeyB", position: 1, expected: "b", downMs: 25, upMs: 75 }
    ]);
    assert.equal(attempts.length, 2);
    const legacy = events.map(({ strokeId, ...event }) => event);
    assert.deepEqual(metadata.features, new KeystrokeAnalyzer(legacy).analyze());
    assert.equal(metadata.features.meanFlight, -60);
});

test("rejected attempts and successful retry retain positions, physical codes and exact times", t => {
    const { session, down, up, advance } = fixture(t, "a");
    down("Shift", "ShiftLeft");
    up("Shift", "ShiftLeft");
    advance(10);
    down("A", "KeyA");
    up("A", "KeyA");
    down("Backspace", "Backspace");
    up("Backspace", "Backspace");
    advance(20);
    down("s", "KeyS");
    up("s", "KeyS");
    advance(12.5);
    down("a", "KeyA");
    up("a", "KeyA");
    const { attempts, strokes, metadata } = session.latest;
    assert.equal(strokes.length, 5);
    assert.equal(attempts.length, metadata.results.totalAttempts);
    assert.equal(attempts.filter(a => a.correct).length, metadata.results.correctAttempts);
    const context = { position: 0, expected: "a" };
    assert.deepEqual(attempts, [
        { ...context, attemptId: 1, strokeId: 2, typed: "A", code: "KeyA", timestampMs: 10, correct: false },
        { ...context, attemptId: 2, strokeId: 4, typed: "s", code: "KeyS", timestampMs: 30, correct: false },
        { ...context, attemptId: 3, strokeId: 5, typed: "a", code: "KeyA", timestampMs: 42.5, correct: true }
    ]);
});

test("auto-repeat, shortcuts, unmatched and duplicate releases produce no extra evidence", t => {
    const { session, down, up } = fixture(t, " ;");
    down("Tab", "Tab");
    down("v", "KeyV", { ctrlKey: true });
    down(" ", "Space");
    down(" ", "Space", { repeat: true });
    assert.equal(up("x", "KeyX"), false);
    up(" ", "Space");
    assert.equal(up(" ", "Space"), false);
    down(";", "Semicolon");
    up(";", "Semicolon");
    assert.equal(session.latest.eventCount, 4);
    assert.deepEqual(session.latest.attempts.map(a => a.code), ["Space", "Semicolon"]);
    assert.equal(session.latest.metadata.results.accuracy, 100);
});

test("fresh same-code press leaves previous stroke unmatched, retaining both attempts", t => {
    const { session, down, up, advance } = fixture(t, "aa");
    down("a", "KeyA");
    advance(80);
    down("a", "KeyA");
    advance(20);
    up("a", "KeyA");
    const { strokes, attempts, metadata, events } = session.latest;
    assert.deepEqual(strokes.map(s => s.upMs), [null, 100]);
    assert.deepEqual(attempts.map(a => a.position), [0, 1]);
    assert.deepEqual(events.map(e => e.strokeId), [1, 2, 2]);
    assert.equal(metadata.quality.unmatchedKeydowns, 1);
    assert.equal(metadata.features.meanDwell, 20);
});

test("predating release from previous exercise cannot close a new same-code stroke", t => {
    const { session, down, up, advance } = fixture(t, "ab");
    down("a", "KeyA", { timeStamp: 10 });
    session.cancel();
    const first = session.latest;
    assert.equal(first.strokes[0].upMs, null);
    session.reset("a");
    advance(200);
    down("a", "KeyA", { timeStamp: 210 });
    advance(5);
    assert.equal(up("a", "KeyA", { timeStamp: 100 }), false);
    assert.equal(session.state, "finishing");
    assert.deepEqual(session.latest, first);
    advance(50);
    assert.equal(up("a", "KeyA", { timeStamp: 260 }), true);
    const second = session.latest;
    assert.equal(second.eventCount, 2);
    assert.equal(second.strokes[0].upMs, 55);
    assert.equal(second.attempts[0].attemptId, 1);
    assert.equal(second.attempts[0].strokeId, 1);
    second.attempts[0].correct = false;
    second.strokes[0].upMs = 0;
    assert.equal(session.latest.attempts[0].correct, true);
    assert.equal(session.latest.strokes[0].upMs, 55);
});

test("equal browser timestamps permit measured zero and release without a code stays unpaired", t => {
    const { session, down, up } = fixture(t, "ab");
    down("a", "KeyA", { timeStamp: 42 });
    assert.equal(up("a", "KeyA", { timeStamp: 42 }), true);
    down("b", "");
    assert.equal(up("b", ""), false);
    session.interrupt();
    assert.deepEqual(session.latest.strokes.map(s => s.upMs), [0, null]);
    assert.equal(session.latest.metadata.quality.unmatchedKeydowns, 1);
});

test("analyzer rejects inconsistent stroke IDs and physical codes", () => {
    const press = { type: "keydown", key: "a", code: "KeyA", strokeId: 1, timestamp: 0 };
    const release = { ...press, type: "keyup", timestamp: 10 };
    const result = new KeystrokeAnalyzer([
        press, { ...release, strokeId: 2 }, { ...release, code: "KeyB" }
    ]).analyze();
    assert.equal(result.keystrokeCount, 0);
    assert.equal(result.meanDwell, null);
});
