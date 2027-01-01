import test from "node:test";
import assert from "node:assert/strict";
import { createPageResults } from "../page-results.js";
import { SessionController } from "../session-controller.js";
import { openingBenchmark } from "../opening-benchmark.js";
import { createPracticePassage } from "../practice-text.js";
import { CalibrationRun, validateCorpus, techniques } from "../calibration-run.js";
import corpus from "../calibration.json" with { type: "json" };

const start = "2026-01-01T11:00:00Z";
const terminal = "2026-01-01T11:05:00Z";
const now = () => "2026-01-01T11:05:01Z";
const utcNow = () => terminal;
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
function page() {
    let n = 0;
    return createPageResults({ now, newId: () => id(++n) });
}

function fixture(typingMode, store, options = {}) {
    const p = createPracticePassage(openingBenchmark, { typingMode });
    const metadata = { ...p.settings, exerciseId: p.id, passageId: p.id,
        exerciseType: "opening-benchmark", exerciseVersion: p.version,
        startedAt: start, technique: "unknown", passage: p.text };
    let time = 0;
    const controller = new SessionController(p, {
        onRecording: store.capture, clock: () => time, utcNow, ...options
    });
    function tap(key) {
        const code = key === " " ? "Space" : key.length === 1 ? "Key" + key.toUpperCase() : key;
        controller.keyDown({ type: "keydown", key, code }, metadata);
        time += 10;
        controller.keyUp({ type: "keyup", key, code });
        time += 10;
    }
    function complete() {
        for (const c of p.text) tap(c);
        if (typingMode === "natural") tap("Enter");
    }
    return { controller, tap, complete, p };
}

for (const mode of ["natural", "strict"]) {
    for (const end of ["completed", "cancelled", "interrupted"]) {
        test(mode + " capture before UI reset on " + end, () => {
            const store = page();
            let seen;
            const { controller, tap, complete, p } = fixture(mode, store, {
                onFinalize(recording) {
                    seen = store.getActivityResults().at(-1);
                    assert.equal(recording.metadata.endedAt, undefined);
                    assert.ok(controller.reset(p));
                }
            });
            if (end === "completed") complete();
            else {
                tap("a");
                controller[end === "cancelled" ? "cancel" : "interrupt"]();
            }
            assert.equal(seen.status, end);
            assert.equal(seen.startedAt, start);
            assert.equal(seen.endedAt, terminal);
            assert.equal(seen.recordedAt, now());
            assert.equal(seen.measurements.values.recordingDurationMs,
                end === "completed" ? (mode === "natural" ? 610 : 590) : 20);
            assert.equal(controller.state, "ready");
            assert.equal(seen.resultId, id(1));
            complete();
            assert.equal(seen.resultId, id(2));
            assert.equal(store.getActivityResults().length, 2);
            assert.deepEqual(store.getResultFailures(), []);
        });
    }
}

test("ready resets and disposal produce no records, active disposal captures once without UI", () => {
    const store = page();
    let notified = 0;
    const { controller, p, tap } = fixture("natural", store, { onFinalize: () => notified++ });
    tap("Enter");
    controller.cancel();
    controller.reset(p);
    fixture("strict", store).controller.dispose();
    assert.equal(store.getActivityResults().length, 0);
    tap("Shift");
    controller.dispose();
    controller.dispose();
    assert.equal(notified, 0);
    assert.equal(store.getActivityResults().length, 1);
    assert.equal(store.getActivityResults()[0].reason, "disposed");
    assert.equal(controller.latest.metadata.status, "cancelled");
});

test("disposal during finishing retains completed result and missing release evidence", () => {
    const store = page();
    const { controller, tap, p } = fixture("natural", store);
    for (const key of p.text) tap(key);
    controller.keyDown({ type: "keydown", key: "Enter", code: "Enter" });
    assert.equal(store.getActivityResults().length, 0);
    controller.dispose();
    assert.equal(store.getActivityResults()[0].status, "completed");
    assert.deepEqual(store.getActivityResults()[0].qualityFlags, ["missing-releases"]);
    assert.equal(controller.keyUp({ type: "keyup", key: "Enter", code: "Enter" }), false);
    assert.equal(store.getActivityResults().length, 1);
});

test("duplicate processing, serialization and mutation cannot alter retained results", () => {
    const store = page();
    let args;
    const f = fixture("natural", store, { onRecording(...values) {
        args = values;
        store.capture(...values);
    } });
    f.complete();
    const list = store.getActivityResults();
    const snapshot = JSON.stringify(list);
    assert.equal(store.capture(...args), list[0]);
    assert.throws(() => list.pop());
    assert.throws(() => list[0].measurements.values.completionWpm++);
    args[0].metadata.startedAt = null;
    assert.equal(JSON.stringify(store.getActivityResults()), snapshot);
    assert.equal(store.retryActivityResult(0), list[0]);
    assert.throws(() => store.retryActivityResult(-1));
});

test("failed ID allocation retains the original source and retry restores terminal order", t => {
    t.mock.method(console, "error", () => {});
    let n = 0, args;
    const store = createPageResults({ now, newId() {
        if (++n === 1) throw Error("temporary failure");
        return id(n);
    } });
    fixture("natural", store, { onRecording(...values) {
        args = values;
        store.capture(...values);
    } }).complete();
    assert.equal(store.capture(...args), null);
    assert.equal(n, 1);
    args[0].metadata.startedAt = "invalid";
    fixture("strict", store).complete();
    const failures = store.getResultFailures();
    assert.deepEqual(failures, [{ index: 0, error: "temporary failure" }]);
    assert.throws(() => failures[0].index++);
    const r = store.retryActivityResult(0);
    assert.equal(r.startedAt, start);
    assert.equal(store.retryActivityResult(0), r);
    assert.deepEqual(store.getActivityResults().map(x => x.resultId), [id(3), id(2)]);
    assert.deepEqual(store.getResultFailures(), []);
});

test("temporary snapshot failure is retryable", t => {
    t.mock.method(console, "error", () => {});
    const store = page();
    const f = fixture("natural", store, { onRecording() {} });
    f.complete();
    const s = f.controller.latest;
    const clone = t.mock.method(globalThis, "structuredClone", () => { throw Error("clone"); });
    assert.equal(store.capture(s, {}, terminal), null);
    clone.mock.restore();
    assert.equal(store.getResultFailures()[0].error, "clone");
    assert.equal(store.retryActivityResult(0).resultId, id(1));
});

test("UTC failure leaves the terminal boundary unavailable without losing the session", t => {
    t.mock.method(console, "error", () => {});
    const store = page();
    const f = fixture("strict", store, { utcNow() { throw Error("clock"); } });
    f.complete();
    assert.equal(store.getActivityResults()[0].endedAt, null);
    assert.equal(f.controller.latest.metadata.status, "completed");
});

test("unexpected recording hook failure cannot suppress UI completion", t => {
    const error = t.mock.method(console, "error", () => {});
    let notified;
    const f = fixture("natural", page(), {
        onRecording() { throw Error("hook"); }, onFinalize(s) { notified = s; }
    });
    f.complete();
    assert.equal(error.mock.callCount(), 1);
    assert.deepEqual(notified, f.controller.latest);
});

test("enriched calibration retries and cancellations remain distinct from scheduled slots", () => {
    const store = page();
    const run = new CalibrationRun(validateCorpus(corpus), { exerciseId: "A1", technique: techniques[0] });
    run.runId = id(100);
    let time = 0;
    for (const action of ["untouched", "interrupt", "cancel", "complete"]) {
        const { controller, exercise, metadata } = run.present(s => {
            assert.equal(store.getActivityResults().at(-1).presentationOrder, metadata.presentationOrder);
            assert.equal(s.metadata.diagnostics.measurementVersion, "1.0.1");
        }, { clock: () => time, utcNow, onRecording: store.capture });
        if (action === "untouched") {
            controller.cancel();
            continue;
        }
        for (const key of exercise.text) {
            const code = "Key" + key.toUpperCase();
            controller.keyDown({ type: "keydown", key, code }, { ...metadata, startedAt: start });
            time += 10;
            controller.keyUp({ type: "keyup", key, code });
            if (action !== "complete") {
                controller[action]();
                break;
            }
        }
    }
    const results = store.getActivityResults();
    assert.deepEqual(results.map(r => r.presentationOrder), [2, 3, 4]);
    assert.deepEqual(results.map(r => r.resultId), [id(1), id(2), id(3)]);
    assert.deepEqual(results.map(r => r.status), ["interrupted", "cancelled", "completed"]);
    assert.equal(results[2].measurements.values.sfoEligibleCount, 15);
    assert.equal(run.snapshot().sessions.length, 3);
    assert.doesNotMatch(JSON.stringify(run.snapshot()), /endedAt|resultId|activity-result/);
    assert.deepEqual(store.getResultFailures(), []);
});
