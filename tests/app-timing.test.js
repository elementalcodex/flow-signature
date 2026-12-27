import test from "node:test";
import assert from "node:assert/strict";
import { fakeClock } from "./helpers/fake-clock.js";

// Exercise the real app handlers and Blob export without a browser or disk writes.
async function setup(t) {
    t.mock.method(console, "table", () => {});
    const advance = fakeClock(t);
    const elements = new Map();
    const element = () => ({
        addEventListener(type, fn) { this[type] = fn; },
        appendChild() {}, replaceChildren() {}, removeAttribute() {},
        focus() {}, click() {}, remove() {}
    });
    function get(id) {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
    }
    globalThis.document = { getElementById: get, createElement: element, body: element() };
    t.after(() => { delete globalThis.document; });
    t.mock.method(globalThis, "fetch", async () => ({
        ok: true, json: async () => [{ id: "fixture", text: "ab", category: "prose" }]
    }));
    t.mock.method(globalThis, "setInterval", () => {});
    const timers = new Map();
    t.mock.method(globalThis, "setTimeout", (fn, delay) => {
        timers.set(fn, delay);
        return fn;
    });
    t.mock.method(globalThis, "clearTimeout", fn => timers.delete(fn));
    let blob;
    t.mock.method(URL, "createObjectURL", value => { blob = value; return "blob:test"; });
    await import("../app.js?case=" + encodeURIComponent(t.name));
    await new Promise(resolve => setImmediate(resolve));
    const input = get("typing-input");
    assert.equal(input.readOnly, false);
    function key(type, key, code) {
        input[type]({ type, key, code, shiftKey: key === "Shift", repeat: false, preventDefault() {} });
    }
    async function download() {
        assert.equal(get("export").disabled, false);
        blob = null;
        get("export").click();
        return JSON.parse(await blob.text());
    }
    return { get, key, advance, download, timers, blur: () => input.blur() };
}

test("missing release still reveals literature and permits previous export after restart", async t => {
    const { get, key, advance, download, timers } = await setup(t);
    key("keydown", "a", "KeyA");
    key("keyup", "a", "KeyA");
    advance(2000);
    key("keydown", "b", "KeyB");
    assert.equal(get("literary-reveal").hidden, true);
    const [[timeout, delay]] = timers;
    advance(delay);
    timeout();
    assert.equal(get("literary-reveal").hidden, false);
    const result = await download();
    assert.equal(result.metadata.status, "completed");
    assert.equal(result.metadata.quality.unmatchedKeydowns, 1);
    assert.deepEqual(result.strokes.map(s => s.upMs), [0, null]);
    assert.deepEqual(result.attempts.map(a => a.correct), [true, true]);
    assert.equal(result.metadata.rhythm.cleanRhythm.meanMs, 2000);
    assert.equal(result.metadata.features.meanInterval, null);
    get("restart").click();
    assert.equal(get("literary-reveal").hidden, true);
    key("keyup", "b", "KeyB");
    assert.deepEqual(await download(), result);
});

test("Next passage retains a cancelled recording without triggering a literary reveal", async t => {
    const { get, key, advance, download } = await setup(t);
    key("keydown", "a", "KeyA");
    advance(300);
    let prevented = false;
    get("restart").mousedown({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    get("restart").click();
    const { metadata } = await download();
    assert.equal(metadata.status, "cancelled");
    assert.equal(metadata.interrupted, false);
    assert.equal(metadata.reason, "next-exercise");
    assert.equal(get("literary-reveal").hidden, true);
});

test("completed v1 export separates Shift and final release and remains stable", async t => {
    const { get, key, advance, download } = await setup(t);
    key("keydown", "Shift", "ShiftLeft");
    advance(100);
    key("keyup", "Shift", "ShiftLeft");
    advance(200);
    key("keydown", "a", "KeyA");
    advance(100);
    key("keyup", "a", "KeyA");
    advance(1900);
    key("keydown", "b", "KeyB");
    advance(90);
    key("keyup", "b", "KeyB");
    const session = await download();
    assert.equal(session.schemaVersion, 1);
    assert.equal(session.eventCount, 6);
    assert.deepEqual(session.events.map(e => e.strokeId), [1, 1, 2, 2, 3, 3]);
    assert.deepEqual(session.strokes.map(s => s.upMs), [100, 400, 2390]);
    assert.deepEqual(session.attempts.map(a => a.strokeId), [2, 3]);
    assert.equal(session.metadata.features.keystrokeCount, 3);
    assert.equal(session.metadata.errors.episodeCount, 0);
    assert.equal(session.metadata.rhythm.longestCorrectSequence, 2);
    assert.equal(session.metadata.rhythm.longestCleanSequence, 2);
    assert.equal(session.metadata.rhythm.cleanRhythm.count, 1);
    assert.equal(session.metadata.rhythm.cleanRhythm.sampleSDMs, null);
    assert.equal(session.metadata.interrupted, false);
    assert.equal(get("literary-reveal").hidden, false);
    assert.deepEqual(session.metadata.timing, {
        recordingDurationMs: 2390, typingDurationMs: 2000,
        preTypingDurationMs: 300, postTypingDurationMs: 90
    });
    assert.deepEqual(session.metadata.results, {
        wpm: 12, accuracy: 100, elapsedSeconds: 2, totalAttempts: 2, correctAttempts: 2
    });
    advance(60000);
    assert.deepEqual(await download(), session);
});

test("blur freezes typing and recording before analysis and refreshes final display", async t => {
    const { get, key, advance, download, blur } = await setup(t);
    key("keydown", "a", "KeyA");
    advance(4000);
    blur();
    const session = await download();
    assert.equal(session.metadata.interrupted, true);
    assert.equal(session.metadata.results.wpm, 3);
    assert.equal(session.metadata.results.elapsedSeconds, 4);
    assert.equal(get("time").textContent, "4.0");
    assert.deepEqual(session.metadata.timing, {
        recordingDurationMs: 4000, typingDurationMs: 4000,
        preTypingDurationMs: 0, postTypingDurationMs: 0
    });
    advance(9000);
    blur();
    key("keyup", "a", "KeyA");
    assert.deepEqual(await download(), session);
});

test("Shift-only interruption has recording time but no typing measurements", async t => {
    const { key, advance, download, blur } = await setup(t);
    key("keydown", "Shift", "ShiftLeft");
    advance(750);
    blur();
    const { metadata } = await download();
    assert.deepEqual(metadata.timing, {
        recordingDurationMs: 750, typingDurationMs: null,
        preTypingDurationMs: null, postTypingDurationMs: null
    });
    assert.deepEqual(metadata.results, {
        wpm: null, accuracy: null, elapsedSeconds: null, totalAttempts: 0, correctAttempts: 0
    });
});
