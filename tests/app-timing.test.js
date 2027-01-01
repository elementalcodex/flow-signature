import test from "node:test";
import assert from "node:assert/strict";
import { fakeClock } from "./helpers/fake-clock.js";
import passages from "../passages.json" with { type: "json" };

// Exercise the real app handlers and Blob export without a browser or disk writes.
async function setup(t, natural = false, classroom = false, corpus) {
    t.mock.method(console, "table", () => {});
    if (!corpus) {
        // The two-character UI fixture is deliberately outside the production
        // registry. Check its expected rejection without hiding other errors.
        const errors = t.mock.method(console, "error", () => {});
        t.after(() => {
            for (const { arguments: args } of errors.mock.calls) {
                assert.equal(args[0], "Activity result pending retry");
                assert.equal(args[2], "Invalid typing result: exercise id");
            }
        });
    }
    const advance = fakeClock(t);
    const elements = new Map();
    const element = () => ({
        addEventListener(type, fn) { this[type] = fn; },
        children: [], appendChild(child) { this.children.push(child); },
        replaceChildren() { this.children = []; }, removeAttribute() {},
        setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
        focus() { this.focused = true; document.activeElement = this; }, click() {}, remove() {}
    });
    function get(id) {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
    }
    get("mode").value = natural ? "natural" : "strict";
    get("capitalization").value = "ignored";
    get("punctuation").value = "omitted";
    globalThis.document = { getElementById: get, createElement: element, body: element() };
    globalThis.location = { search: classroom ? "" : "?research=1" };
    t.after(() => { delete globalThis.document; delete globalThis.location; });
    t.mock.method(globalThis, "fetch", async () => ({
        ok: true, json: async () => corpus ?? [{ id: "fixture", text: "ab", original: "Ab!", category: "prose" }]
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
    const api = await import("../app.js?case=" + encodeURIComponent(t.name));
    await new Promise(resolve => setImmediate(resolve));
    const input = get("typing-input");
    // Existing timing fixtures exercise the strict literary passage after the opener.
    if (!natural) get("restart").click();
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
    return { get, key, advance, download, timers, ...api, blur: () => input.blur() };
}

async function practice(t, classroom = false, corpus) {
    const app = await setup(t, true, classroom, corpus);
    const { get, key } = app;
    const tap = value => {
        const code = value.length === 1 ? "Key" + value.toUpperCase() : value;
        key("keydown", value, code);
        key("keyup", value, code);
    };
    const change = (id, value) => {
        get(id).value = value;
        get(id).change();
    };
    return { ...app, tap, change, input: get("typing-input"),
        target: () => get("passage").children.map(span => span.textContent).join("") };
}

test("continuous production passages retain recordings and separate immutable results", async t => {
    const app = await practice(t, true, [passages[1]]);
    app.get("reveal-source").checked = false;
    app.tap("Enter");
    assert.deepEqual(app.getActivityResults(), []);
    for (let i = 0; i < 4; i++) {
        for (const char of app.target()) {
            app.advance(100);
            app.tap(char);
        }
        app.key("keydown", "Enter", "Enter");
        assert.equal(app.getActivityResults().length, i);
        app.key("keyup", "Enter", "Enter");
        const r = app.getActivityResults()[i];
        const recording = app.getClassroomRecording(i);
        assert.equal(r.startedAt, recording.metadata.startedAt);
        assert.ok(r.endedAt && r.endedAt >= r.startedAt);
        assert.equal(r.exercise.id, i ? passages[1].id : "opening-art-001");
        assert.equal(r.measurements.values.netProductionWpm, recording.metadata.natural.netProductionWpm);
        assert.equal(recording.metadata.endedAt, undefined);
        assert.equal(document.activeElement, app.input);
    }
    assert.equal(new Set(app.getActivityResults().map(x => x.resultId)).size, 4);
    assert.equal(app.getClassroomRecording(0).attempts.length, 30);
    assert.deepEqual(app.getResultFailures(), []);
});

test("classroom result failure preserves evidence and advancement until explicit retry", async t => {
    const app = await practice(t, true, [passages[1]]);
    app.get("reveal-source").checked = false;
    const error = t.mock.method(console, "error", () => {});
    const fail = t.mock.method(crypto, "randomUUID", () => { throw Error("id unavailable"); });
    for (const char of app.target()) app.tap(char);
    app.tap("Enter");
    fail.mock.restore();
    assert.equal(error.mock.callCount(), 1);
    assert.equal(app.target(), passages[1].text);
    assert.equal(app.getClassroomRecording().metadata.status, "completed");
    assert.equal(app.getResultFailures()[0].index, 0);
    assert.deepEqual(app.getActivityResults(), []);
    const r = app.retryActivityResult(0);
    assert.equal(app.retryActivityResult(0), r);
    assert.equal(app.getActivityResults().length, 1);
    assert.equal(app.getClassroomRecording(1), null);
});

for (const mode of ["natural", "strict"]) {
    test(mode + " research exports keep original evidence and stable result identity", async t => {
        const app = await practice(t, false, [passages[1]]);
        app.change("mode", mode);
        app.change("capitalization", "required");
        assert.deepEqual(app.getActivityResults(), []);
        for (const char of app.target()) app.tap(char);
        if (mode === "natural") app.tap("Enter");
        const [r] = app.getActivityResults();
        assert.equal(r.measurements.profile, "typing-" + mode);
        const saved = await app.download();
        assert.deepEqual(await app.download(), saved);
        assert.equal(saved.metadata.endedAt, undefined);
        assert.equal(saved.resultId, undefined);
        assert.equal(app.getActivityResults()[0], r);
        assert.equal(app.getClassroomRecording(), null);
    });
}

test("classroom defaults ignore research controls and preserve the opening benchmark", async t => {
    const { get, target, tap, getClassroomRecording } = await practice(t, true);
    for (const id of ["research-controls", "details", "export"]) assert.equal(get(id).hidden, true);
    assert.equal(get("reveal-option").hidden, false);
    assert.equal(get("reveal-source").checked, true);
    get("mode").value = "strict";
    get("technique").value = "touch";
    get("capitalization").value = get("punctuation").value = "required";
    for (const char of target().toUpperCase()) tap(char);
    assert.equal(getClassroomRecording(), null);
    tap("Enter");
    const { metadata } = getClassroomRecording();
    assert.equal(metadata.exerciseId, "opening-art-001");
    assert.equal(metadata.technique, "unknown");
    assert.equal(metadata.typingMode, "natural");
    assert.equal(metadata.capitalization, "ignored");
    assert.equal(metadata.punctuation, "omitted");
    assert.equal(get("natural-results").hidden, false);
    assert.equal(get("literary-reveal").hidden, true);
    get("restart").click();
    assert.equal(target(), "ab");
    tap("a");
    tap("b");
    tap("Enter");
    assert.equal(get("literary-reveal").hidden, false);
    assert.equal(get("literary-original").textContent, "Ab!");
});

test("continuous opening advances after correction and feedback stays fixed during new typing", async t => {
    const { get, input, target, tap, advance, getClassroomRecording } = await practice(t, true);
    get("reveal-source").checked = false;
    get("reveal-source").focus();
    get("reveal-source").change();
    assert.equal(document.activeElement, input);
    tap("Enter");
    assert.equal(get("reveal-source").disabled, false);
    tap("x");
    tap("Enter");
    assert.equal(get("reveal-source").disabled, true);
    assert.equal(input.value, "x");
    assert.equal(getClassroomRecording(), null);
    tap("Backspace");
    advance(12000);
    for (const char of target()) tap(char);
    tap("Enter");
    assert.equal(target(), "ab");
    assert.equal(document.activeElement, input);
    assert.equal(input.value, "");
    assert.equal(input.readOnly, false);
    assert.equal(get("previous-performance").hidden, false);
    assert.equal(get("previous-speed").textContent, "30.0 WPM");
    assert.equal(get("previous-efficiency").textContent, "93.8% efficiency");
    assert.match(get("advance-announcement").textContent, /30.0 WPM.*Next passage. ab/);
    const first = getClassroomRecording();
    assert.equal(first.completionAttempts.length, 2);
    tap("a");
    advance(500);
    tap("b");
    assert.equal(get("previous-speed").textContent, "30.0 WPM");
    tap("Enter");
    assert.equal(get("previous-speed").textContent, "48.0 WPM");
    for (const id of ["natural-results", "literary-reveal", "navigation-hint"]) {
        assert.equal(get(id).hidden, true);
    }
    assert.deepEqual(getClassroomRecording(0), first);
    assert.equal(getClassroomRecording(1).attempts[0].attemptId, 1);
    assert.equal(getClassroomRecording(1).strokes[0].strokeId, 1);
    assert.equal(getClassroomRecording(2), null);
    first.buffer = "changed";
    assert.notEqual(getClassroomRecording(0).buffer, first.buffer);
});

test("continuous completion waits for all releases and ignores duplicate navigation and stale timers", async t => {
    const { get, tap, input, key, timers, getClassroomRecording, blur } = await practice(t, true);
    get("restart").click();
    get("reveal-source").checked = false;
    tap("a");
    key("keydown", "b", "KeyB");
    key("keydown", "Enter", "Enter");
    const [[stale]] = timers;
    get("restart").click();
    get("retry").click();
    blur();
    key("keyup", "Enter", "Enter");
    assert.equal(getClassroomRecording(), null);
    key("keyup", "b", "KeyB");
    assert.equal(getClassroomRecording().metadata.quality.completeEventPairs, true);
    assert.equal(get("previous-speed").textContent, "WPM unavailable");
    tap("a");
    stale();
    key("keyup", "Enter", "Enter");
    assert.equal(input.value, "a");
    assert.equal(getClassroomRecording(1), null);
});

test("continuous timeout advances once and switching back restores the reveal", async t => {
    const { get, tap, key, timers, advance, getClassroomRecording } = await practice(t, true);
    get("restart").click();
    get("reveal-source").checked = false;
    tap("a");
    tap("b");
    key("keydown", "Enter", "Enter");
    const [[timeout, delay]] = timers;
    advance(delay);
    timeout();
    timeout();
    key("keyup", "Enter", "Enter");
    assert.equal(getClassroomRecording().metadata.quality.finishingTimedOut, true);
    assert.equal(getClassroomRecording(1), null);
    assert.equal(get("reveal-source").disabled, false);
    get("reveal-source").checked = true;
    tap("a");
    tap("b");
    tap("Enter");
    assert.equal(get("literary-reveal").hidden, false);
    assert.equal(get("previous-performance").hidden, true);
});

test("opening benchmark stays separate and requires Enter after matching", async t => {
    const { get, target, tap, download, input } = await practice(t);
    assert.equal(target(), "art imitates life imitates art");
    tap("Enter");
    assert.equal(get("mode").disabled, false);
    for (const char of target()) tap(char);
    assert.equal(input.readOnly, false);
    assert.equal(get("natural-results").hidden, true);
    tap("Enter");
    assert.equal(get("literary-reveal").hidden, true);
    assert.equal(get("net").textContent, "Unavailable");
    assert.equal(get("efficiency").textContent, "100.0%");
    const result = await download();
    assert.equal(result.metadata.exerciseId, "opening-art-001");
    assert.equal(result.metadata.exerciseVersion, "1.0.0");
    assert.equal(result.metadata.exerciseType, "opening-benchmark");
    assert.equal(result.completionAttempts.length, 1);
    get("retry").click();
    assert.equal(target(), result.target);
    assert.equal(input.value, "");
    assert.equal(get("natural-results").hidden, true);
});

test("an export failure is announced without losing the finalized recording", async t => {
    const { get, tap, target, download } = await practice(t);
    for (const char of target()) tap(char);
    tap("Enter");
    const original = await download();
    t.mock.method(console, "error", () => {});
    URL.createObjectURL.mock.mockImplementationOnce(() => { throw new Error("download failed"); });
    get("export").click();
    assert.match(get("status").textContent, /export failed/);
    assert.deepEqual(await download(), original);
});

test("settings regenerate the same literary source until Shift locks them", async t => {
    const { get, change, target, tap, download } = await practice(t);
    get("restart").click();
    assert.equal(target(), "ab");
    change("punctuation", "required");
    assert.equal(target(), "ab!");
    change("capitalization", "required");
    assert.equal(target(), "Ab!");
    tap("Shift");
    for (const name of ["mode", "punctuation", "capitalization", "technique"]) {
        assert.equal(get(name).disabled, true);
    }
    for (const char of "Ab!") tap(char);
    tap("Enter");
    assert.equal(get("literary-original").textContent, "Ab!");
    assert.equal(get("literary-reveal").hidden, false);
    assert.equal((await download()).metadata.exerciseType, "literary");
});

test("Natural feedback, editing and rounded results preserve precise evidence", async t => {
    const { get, tap, advance, input, download } = await practice(t);
    get("restart").click();
    tap("Backspace");
    tap("A");
    tap("x");
    assert.equal(get("passage").children[1].className, "different");
    tap("Enter");
    assert.match(get("status").textContent, /doesn't match/);
    assert.equal(input.value, "Ax");
    tap("Backspace");
    tap("b");
    tap("z");
    assert.match(get("status").textContent, /extends past/);
    advance(700);
    tap("Backspace");
    advance(300);
    tap("Enter");
    assert.equal(input.value, "Ab");
    assert.equal(get("natural-results").hidden, false);
    assert.equal(get("net").textContent, "34.3");
    assert.equal(get("efficiency").textContent, "28.6%");
    assert.equal(get("gross").textContent, "68.6");
    assert.equal(get("completion-speed").textContent, "24.0");
    assert.equal(get("production").textContent, "0.70 s");
    assert.equal(get("review").textContent, "0.30 s");
    assert.equal(get("completion").textContent, "1.00 s");
    assert.equal(get("extra").textContent, "5");
    assert.equal(get("backspaces").textContent, "3");
    const result = await download();
    assert.equal(result.metadata.natural.netProductionWpm, 24000 / 700);
    assert.equal(result.metadata.natural.keystrokeEfficiencyPercent, 200 / 7);
});

test("unsupported edits, selections and repeat cannot bypass the buffer", async t => {
    const { input, tap, download, blur, get } = await practice(t);
    tap("a");
    for (const type of ["paste", "drop", "beforeinput", "cut"]) {
        let prevented = false;
        input[type]({ preventDefault() { prevented = true; } });
        assert.ok(prevented);
    }
    input.value = "unrecorded";
    input.input();
    assert.equal(input.value, "a");
    input.setSelectionRange(0, 1);
    input.select();
    assert.equal(input.selectionStart, 1);
    input.keydown({ type: "keydown", key: "x", repeat: true, preventDefault() {} });
    tap("ArrowLeft");
    tap("r");
    assert.equal(input.value, "ar");
    blur();
    assert.equal(get("efficiency").textContent, "Unavailable");
    assert.equal(get("extra").textContent, "Unavailable");
    assert.equal((await download()).edits.length, 2);
});

test("strict practice compares case independently and completes without Enter", async t => {
    const { get, change, tap, input, download } = await practice(t);
    get("restart").click();
    change("mode", "strict");
    tap("A");
    tap("b");
    assert.equal(input.readOnly, true);
    assert.equal(get("strict-stats").hidden, false);
    assert.equal(get("natural-results").hidden, true);
    assert.equal((await download()).attempts[0].typed, "A");
});

test("reverse Tab before typing returns to settings with the same target", async t => {
    const { key, target, input, get, download } = await practice(t);
    const before = target();
    key("keydown", "Shift", "ShiftLeft");
    input.keydown({ key: "Tab", shiftKey: true, preventDefault() {} });
    assert.equal(target(), before);
    assert.equal(get("mode").disabled, false);
    assert.equal(get("technique").focused, true);
    assert.equal((await download()).metadata.reason, "settings-navigation");
});

function motionPreference(t, matches = false) {
    const media = { matches, addEventListener(type, fn) { this[type] = fn; } };
    globalThis.matchMedia = () => media;
    t.after(() => { delete globalThis.matchMedia; });
    return media;
}

test("literary swap keeps the result stable, locks navigation and restores retry focus", async t => {
    motionPreference(t);
    const { get, tap, timers, advance, download, input, target } = await practice(t);
    get("restart").click();
    const text = target();
    tap("a");
    advance(1000);
    tap("b");
    tap("Enter");
    const result = await download();
    assert.equal(get("typing-panel").inert, true);
    assert.equal(get("literary-reveal").hidden, false);
    assert.equal(document.activeElement, get("literary-heading"));
    assert.equal(get("stage").className, "discover");
    assert.equal(get("restart").disabled, true);
    get("restart").click();
    get("retry").click();
    assert.equal(get("stage").className, "discover");
    const [[finish, duration]] = timers;
    assert.equal(duration, 1000);
    advance(duration);
    finish();
    assert.deepEqual(await download(), result);
    get("retry").click();
    assert.equal(get("stage").className, "returning");
    assert.equal(get("literary-reveal").inert, true);
    assert.equal(get("typing-panel").hidden, false);
    assert.equal(document.activeElement, input);
    assert.equal(target(), text);
    assert.equal(input.value, "");
    finish();
    assert.equal(get("stage").className, "returning");
    const [stale, returnDuration] = [...timers].at(-1);
    assert.equal(returnDuration, 500);
    tap("a");
    assert.equal(input.value, "a");
    assert.equal(get("stage").className, "");
    tap("b");
    tap("Enter");
    stale();
    assert.equal(get("stage").className, "discover");
    assert.equal((await download()).attempts.length, 2);
});

test("reduced motion replaces panels immediately and suppresses double-click selection", async t => {
    motionPreference(t, true);
    const { get, tap, timers, input } = await practice(t);
    get("restart").click();
    tap("a");
    tap("b");
    tap("Enter");
    assert.equal(get("typing-panel").hidden, true);
    assert.equal(get("restart").disabled, false);
    assert.equal(timers.size, 0);
    get("restart").click({ detail: 1 });
    tap("a");
    get("restart").click({ detail: 2 });
    assert.equal(input.value, "a");
    assert.equal(timers.size, 0);
});

test("strict reveal settles on motion preference change and accepts immediate next input", async t => {
    const media = motionPreference(t);
    const { key, get, timers } = await setup(t);
    for (const char of "ab") {
        key("keydown", char, char);
        key("keyup", char, char);
    }
    assert.equal(get("stage").className, "discover");
    media.matches = true;
    media.change();
    assert.equal(timers.size, 0);
    assert.equal(get("restart").disabled, false);
    get("restart").click();
    key("keydown", "a", "KeyA");
    assert.equal(get("typing-input").value, "a");
});

test("opening completion and interruption never start discovery motion", async t => {
    motionPreference(t);
    const { get, target, tap, timers, blur } = await practice(t);
    for (const char of target()) tap(char);
    tap("Enter");
    assert.equal(get("typing-panel").hidden, false);
    assert.equal(get("literary-reveal").hidden, true);
    get("restart").click();
    tap("a");
    tap("b");
    blur();
    assert.equal(get("literary-reveal").hidden, true);
    assert.equal(get("typing-panel").hidden, false);
    assert.equal(timers.size, 0);
});

test("keyboard access to a fading control immediately exposes the completed experience", async t => {
    motionPreference(t);
    const { get, tap, timers } = await practice(t);
    get("restart").click();
    tap("a");
    tap("b");
    tap("Enter");
    get("details").focusin();
    assert.equal(get("stage").className, "");
    assert.equal(get("retry").disabled, false);
    assert.equal(get("typing-panel").inert, true);
    assert.equal(timers.size, 0);
});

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
