import test from "node:test";
import assert from "node:assert/strict";
import { TypingEngine } from "../typing-engine.js";
import { KeystrokeRecorder } from "../keystroke-recorder.js";

const press = { type: "keydown", key: "a", code: "KeyA", repeat: false, shiftKey: false };

test("shared injected clock includes Shift lead-in and release tail only in recording", () => {
    let now = 0;
    const clock = () => now;
    const engine = new TypingEngine("ab", { clock });
    const recorder = new KeystrokeRecorder({ clock });
    recorder.start();
    recorder.record({ ...press, key: "Shift", code: "ShiftLeft", shiftKey: true }, 0, "a");
    assert.equal(engine.typingDurationMs, null);
    now = 300;
    engine.type("a", recorder.record(press, 0, "a"));
    now = 20300;
    engine.type("b", recorder.record({ ...press, key: "b", code: "KeyB" }, 1, "b"));
    now = 20390;
    assert.equal(recorder.recordingDurationMs, 20390);
    recorder.stop();
    now = 90000;
    engine.interrupt();
    recorder.stop();
    assert.equal(engine.state, "complete");
    assert.equal(engine.typingDurationMs, 20000);
    assert.ok(Math.abs(engine.wpm - 1.2) < 1e-12);
    assert.equal(recorder.recordingDurationMs, 20390);
});

test("interruption freezes counts, partial progress and time even after retries", () => {
    let now = 0;
    const engine = new TypingEngine("abcdef", { clock: () => now });
    engine.type("x");
    now = 2000;
    for (const key of "abcde") engine.type(key);
    now = 4000;
    engine.interrupt();
    now = 9000;
    engine.interrupt();
    engine.type("f");
    assert.equal(engine.state, "interrupted");
    assert.equal(engine.typingDurationMs, 4000);
    assert.equal(engine.progress, 5 / 6);
    assert.equal(engine.accuracy, 5 / 6 * 100);
    assert.equal(engine.wpm, 15);
    engine.reset();
    assert.equal(engine.typingDurationMs, null);
    engine.type("a");
    now += 125.25;
    assert.equal(engine.typingDurationMs, 125.25);
});

test("unavailable durations differ from zero-length recordings and attempts", () => {
    const clock = () => 0;
    const engine = new TypingEngine("a", { clock });
    const recorder = new KeystrokeRecorder({ clock });
    recorder.start();
    recorder.stop();
    engine.interrupt();
    assert.equal(engine.typingDurationMs, null);
    assert.equal(recorder.recordingDurationMs, null);
    recorder.start();
    engine.reset();
    engine.type("a", recorder.record(press, 0, "a"));
    recorder.stop();
    assert.equal(engine.typingDurationMs, 0);
    assert.equal(engine.wpm, 0);
    assert.equal(engine.accuracy, 100);
    assert.equal(recorder.recordingDurationMs, 0);
    recorder.reset();
    assert.equal(recorder.recordingDurationMs, null);
});

test("inspection cannot mutate recorded events or nested final measurements", () => {
    const recorder = new KeystrokeRecorder({ clock: () => 0 });
    recorder.start();
    recorder.record(press, 0, "a");
    recorder.stop(42);
    recorder.metadata.timing = { recordingDurationMs: recorder.recordingDurationMs };
    const snapshot = recorder.getSession();
    snapshot.events[0].timestamp = 500;
    snapshot.metadata.timing.recordingDurationMs = 500;
    const original = recorder.getSession();
    assert.equal(original.events[0].timestamp, 0);
    assert.equal(original.metadata.timing.recordingDurationMs, 42);
});

test("incorrect first attempt starts typing and can yield measured zero accuracy", () => {
    let now = 300;
    const engine = new TypingEngine("a", { clock: () => now });
    engine.type("x");
    now += 700;
    engine.interrupt();
    assert.equal(engine.typingDurationMs, 700);
    assert.equal(engine.wpm, 0);
    assert.equal(engine.accuracy, 0);
    assert.equal(engine.totalAttempts, 1);
});
