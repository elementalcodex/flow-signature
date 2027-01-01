import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createTypingResultFactory } from "../typing-activity-result.js";
import { validateTypingResult, typingDefinition } from "../measurement-profiles.js";
import { snapshotActivityResult } from "../activity-result.js";
import { CalibrationRun, techniques, validateCorpus } from "../calibration-run.js";
import { SessionController } from "../session-controller.js";
import { createPracticePassage } from "../practice-text.js";
import { openingBenchmark } from "../opening-benchmark.js";
import passages from "../passages.json" with { type: "json" };
import data from "../calibration.json" with { type: "json" };

const json = x => JSON.parse(JSON.stringify(x));
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const now = () => "2026-01-01T12:01:00Z";
function factory() {
    let n = 0;
    return createTypingResultFactory({ now, newId: () => uuid(++n) });
}
const convert = session => factory()({}, session);

function recording(mode = "natural", { item = openingBenchmark, trial = "A1", settings = {},
    step = 100, stop, first, overlap = false, timeout = false, randomized = false,
    finishingTimeoutMs = 1000 } = {}) {
    let time = 0, controller, metadata, result;
    const clock = () => time;
    if (mode === "calibration") {
        const run = new CalibrationRun(validateCorpus(data), { exerciseId: trial,
            technique: techniques[0], ...randomized && { order: "randomized", seed: 0 } });
        run.runId = uuid(100);
        ({ controller, metadata } = run.present(s => { result = s; }, { clock, finishingTimeoutMs }));
    } else {
        const p = createPracticePassage(item, { typingMode: mode, ...settings });
        controller = new SessionController(p, { clock, finishingTimeoutMs, onFinalize: s => { result = s; } });
        metadata = { ...p.settings, passage: p.text, passageId: item.id, exerciseId: item.id,
            exerciseType: item === openingBenchmark ? "opening-benchmark" : "literary",
            exerciseVersion: item.version ?? null, technique: "unknown" };
    }
    metadata.startedAt = "2026-01-01T12:00:00Z";
    const keys = [...(first ?? []), ...(stop ? [] : metadata.passage),
        ...(!stop && mode === "natural" ? ["Enter"] : [])];
    let held;
    for (const [i, key] of keys.entries()) {
        const code = key.length === 1 ? "Key" + key.toUpperCase() : key;
        const event = { key, code };
        controller.keyDown({ ...event, type: "keydown" }, metadata);
        time += step / 2;
        if (timeout && i === keys.length - 1) time += finishingTimeoutMs;
        if (overlap && !i) held = event;
        else controller.keyUp({ ...event, type: "keyup" });
        if (held && i === 1) controller.keyUp({ ...held, type: "keyup" });
        time += step / 2;
    }
    if (stop) controller[stop]();
    assert.ok(result);
    return result;
}

function historical(eventsOnly = false, item = passages[0]) {
    const s = recording("strict", { item, first: ["x"] });
    for (const k of ["exerciseId", "exerciseType", "exerciseVersion", "capitalization",
        "punctuation", "startedAt"]) delete s.metadata[k];
    if (eventsOnly) {
        delete s.strokes;
        delete s.attempts;
        delete s.metadata.errors;
        delete s.metadata.rhythm;
        for (const e of s.events) {
            delete e.strokeId;
            if (e.type === "keyup") {
                e.position += Number(e.key === e.expected);
                e.expected = s.metadata.passage[e.position] ?? null;
            }
        }
    }
    return s;
}

for (const mode of ["natural", "strict", "calibration"]) {
    test(mode + " compact timeout accepts controller minimum and fractional clock tolerance", () => {
        const session = recording(mode, { timeout: true, finishingTimeoutMs: 1, step: 10.125 });
        const result = json(convert(session));
        const v = result.measurements.values;
        const elapsed = mode === "natural" ? v.completionDurationMs : v.typingDurationMs;
        assert.ok(result.qualityFlags.includes("release-timeout"));
        assert.equal(v.recordingDurationMs - elapsed, 1);
        assert.equal(validateTypingResult(result), true);
        v.recordingDurationMs -= 0.0000005;
        assert.equal(validateTypingResult(result), true);
    });

    test(mode + " compact timeout rejects missing or insufficient finishing time", () => {
        const result = json(convert(recording(mode, { timeout: true })));
        const v = result.measurements.values;
        const elapsed = mode === "natural" ? v.completionDurationMs : v.typingDurationMs;
        for (const tail of [0, 0.5, 0.999998]) {
            v.recordingDurationMs = elapsed + tail;
            assert.throws(() => validateTypingResult(result), /timeout/);
        }
    });

    test(mode + " missing releases alone need no minimum tail, pre-typing time is not timeout", () => {
        const result = json(convert(recording(mode, {
            timeout: true, finishingTimeoutMs: 1, first: ["Shift"], step: 10000.25
        })));
        const v = result.measurements.values;
        assert.ok(v.recordingDurationMs - (v.completionDurationMs ?? v.typingDurationMs) > 10000);
        assert.equal(validateTypingResult(result), true);
        result.qualityFlags = ["missing-releases"];
        v.recordingDurationMs = v.completionDurationMs ?? v.typingDurationMs;
        assert.equal(validateTypingResult(result), true);
    });

    for (const stop of [undefined, "interrupt", "cancel"]) {
        test(mode + " round trip " + (stop ?? "complete"), () => {
            const s = recording(mode, { stop, first: stop ? ["a"] : [] });
            s.metadata.studentId = "private";
            const original = structuredClone(s);
            const r = convert(s);
            assert.deepEqual(s, original);
            assert.equal(r.status, stop === "interrupt" ? "interrupted" : stop ? "cancelled" : "completed");
            assert.equal(r.completionMethod, stop ? null : "measured");
            assert.equal(r.endedAt, null);
            assert.equal(r.startedAt, s.metadata.startedAt);
            assert.equal(r.measurements.profile, "typing-" + mode);
            assert.equal(validateTypingResult(json(r)), true);
            const copy = snapshotActivityResult(json(r), typingDefinition(r.measurements.profile, r.conditions));
            assert.deepEqual(copy, r);
            assert.deepEqual(convert(json(s)), r);
            assert.ok(Object.isFrozen(r.measurements.values));
            assert.doesNotMatch(JSON.stringify(r), /private|studentId|events|strokes|buffer|edits|typed|sourceText|imitates/);
            if (stop && mode === "natural") {
                assert.equal(r.measurements.values.productionDurationMs, 0);
                for (const key of ["keystrokeEfficiencyPercent", "completionWpm", "grossProductionWpm",
                    "netProductionWpm", "extraKeyPresses", "reviewDurationMs", "completionDurationMs"]) {
                    assert.equal(r.measurements.values[key], null);
                    assert.equal(r.measurements.missing[key], "incomplete");
                }
            }
        });
    }
    test(mode + " timeout quality flags", () => {
        const r = convert(recording(mode, { timeout: true }));
        assert.deepEqual(r.qualityFlags, ["missing-releases", "release-timeout"]);
        assert.equal(r.status, "completed");
    });
    test(mode + " zero duration", () => {
        const r = convert(recording(mode, { step: 0 })).measurements;
        assert.equal(r.values.recordingDurationMs, 0);
        for (const k of mode === "natural" ? ["netProductionWpm", "grossProductionWpm", "completionWpm"] : ["wpm"]) {
            assert.equal(r.values[k], null);
            assert.equal(r.missing[k], "unavailable");
        }
        assert.equal(r.values[mode === "natural" ? "keystrokeEfficiencyPercent" : "accuracy"], 100);
    });
    test(mode + " Shift only", () => {
        const m = convert(recording(mode, { first: ["Shift"], stop: "interrupt" })).measurements;
        assert.equal(m.values.recordingDurationMs, 100);
        assert.equal(m.values[mode === "natural" ? "characterInsertionCount" : "totalAttempts"], 0);
        assert.equal(m.missing[mode === "natural" ? "productionDurationMs" : "accuracy"], "unavailable");
    });
}

test("Natural preserves full precision, corrections, noop and benchmark", () => {
    const s = recording("natural", { first: ["Backspace", "x", "Backspace"], step: 101.125 });
    const r = convert(s);
    assert.deepEqual(r.exercise, { id: openingBenchmark.id, version: openingBenchmark.version });
    assert.equal(r.source.measurementVersion, "natural-1.0.0");
    assert.equal(r.conditions.context, "opening-benchmark");
    assert.equal(r.measurements.values.extraKeyPresses, 3);
    assert.equal(r.measurements.values.keystrokeEfficiencyPercent, 100 * s.target.length / (s.target.length + 3));
    for (const [key, value] of Object.entries(s.metadata.natural)) assert.equal(r.measurements.values[key], value);
    assert.ok(!("accuracy" in r.measurements.values));
});

for (const mode of ["natural", "strict"]) {
    test(mode + " literary conditions and version", () => {
        const settings = { capitalization: "required", punctuation: "required" };
        const r = convert(recording(mode, { item: passages[1], settings }));
        assert.deepEqual(r.conditions, { typingMode: mode, context: "literary", technique: "unknown", ...settings });
        assert.deepEqual(r.exercise, { id: "lit-001", version: null, contentRef: { passageId: "lit-001" } });
    });
}
for (const legacy of [false, true]) {
    test("Strict Ocean v1, events only = " + legacy, () => {
        const s = historical(legacy);
        const r = convert(json(s));
        assert.equal(r.startedAt, null);
        assert.equal(r.source.measurementVersion, null);
        assert.equal(r.measurements.version, "strict-v1-adapter-1.0.0");
        assert.equal(r.conditions.context, "ocean-benchmark");
        assert.equal(r.conditions.capitalization, "unknown");
        assert.equal(r.conditions.punctuation, "unknown");
        assert.equal(r.measurements.values.accuracy, s.metadata.results.accuracy);
        assert.equal(r.measurements.values.wpm, s.metadata.results.wpm);
        assert.ok(!("keystrokeEfficiencyPercent" in r.measurements.values));
    });
}
test("Strict partial measured zeros", () => {
    const m = convert(recording("strict", { first: ["x"], stop: "interrupt" })).measurements;
    assert.equal(m.values.wpm, 0);
    assert.equal(m.values.accuracy, 0);
    assert.deepEqual(m.missing, {});
});
for (const [trial, prefix] of [["A1", "sfo"], ["B3", "dfo"]]) {
    test(trial + " overlap frequency and context", () => {
        const r = convert(recording("calibration", { trial, overlap: true, randomized: true }));
        const v = r.measurements.values;
        assert.equal(r.runId, uuid(100));
        assert.equal(r.presentationOrder, 1);
        assert.equal(r.conditions.repetition, 1);
        assert.equal(r.conditions.seed, 0);
        assert.equal(r.measurements.version, "1.0.1");
        assert.deepEqual(r.exercise.contentRef, { collectionId: data.corpusId, collectionVersion: data.corpusVersion });
        assert.equal(v[prefix + "EligibleCount"], 15);
        assert.equal(v[prefix + "OverlapCount"], 1);
        assert.equal(v[prefix + "OverlapPercent"], 100 / 15);
        assert.equal(v[(prefix === "sfo" ? "dfo" : "sfo") + "OverlapPercent"], null);
    });
}
test("eligible without overlap vs no eligible pairs", () => {
    const m = convert(recording("calibration")).measurements;
    assert.equal(m.values.sfoOverlapPercent, 0);
    assert.equal(m.missing.dfoOverlapPercent, "unavailable");
    const repeated = convert(recording("calibration", { trial: "C1" })).measurements;
    assert.equal(repeated.values.sfoEligibleCount, 0);
    assert.equal(repeated.values.dfoEligibleCount, 0);
});
test("factory scope, independent snapshots, conflicts and retries", () => {
    const make = factory(), token = {}, s = recording();
    const r = make(token, s);
    assert.equal(make(token, json(s)), r);
    assert.notEqual(make({}, s).resultId, r.resultId);
    assert.throws(() => make(token, recording("strict")), /Conflicting/);
    s.metadata.natural.characterInsertionCount++;
    assert.throws(() => make(token, s));
    assert.equal(r.measurements.values.characterInsertionCount, openingBenchmark.text.length);
});

for (const [mode, label, corrupt] of [
    ["natural", "version", s => s.metadata.measurementVersion = "1.0.1"],
    ["natural", "buffer", s => s.buffer = ""],
    ["natural", "derived WPM", s => s.metadata.natural.netProductionWpm++],
    ["natural", "benchmark", s => s.metadata.exerciseVersion = null],
    ["strict", "stroke", s => s.strokes[0].upMs++],
    ["strict", "event", s => s.events[0].shift = "false"],
    ["strict", "mixed format", s => s.completionAttempts = []],
    ["strict", "attempt", s => s.attempts[0].correct = false],
    ["strict", "WPM", s => s.metadata.results.wpm++],
    ["strict", "elapsed", s => s.metadata.results.elapsedSeconds++],
    ["strict", "accuracy", s => s.metadata.results.accuracy--],
    ["strict", "timing", s => s.metadata.timing.postTypingDurationMs++],
    ["strict", "status", s => s.metadata.status = "cancelled"],
    ["strict", "unversioned", s => s.metadata.measurementVersion = "1.0.1"],
    ["strict", "identity", s => s.metadata.passageId = "student123"],
    ["calibration", "diagnostic version", s => s.metadata.diagnostics.measurementVersion = "1.0.0"],
    ["calibration", "denominator", s => s.metadata.diagnostics.sfo.eligibleCount--],
    ["calibration", "group", s => s.metadata.group = "B"],
    ["calibration", "presentation", s => s.metadata.presentationOrder = 0],
    ["calibration", "corpus", s => s.metadata.corpusVersion = "bad"],
    ["calibration", "run", s => delete s.metadata.runId],
    ["calibration", "seed", s => s.metadata.seed = 0]
]) {
    test("reject recording " + mode + " " + label, () => {
        const s = recording(mode);
        corrupt(s);
        assert.throws(() => convert(s));
    });
}

for (const [mode, field, value] of [
    ["natural", "effectiveDeletionCount", 1], ["natural", "extraKeyPresses", 1],
    ["natural", "netProductionWpm", 0], ["natural", "reviewDurationMs", 0],
    ["natural", "keystrokeEfficiencyPercent", 1], ["natural", "countedKeyPresses", 0],
    ["strict", "accuracy", 0], ["strict", "correctAttempts", 1], ["strict", "wpm", 0],
    ["calibration", "sfoOverlapPercent", 100], ["calibration", "sfoEligibleCount", 16],
    ["calibration", "sfoOverlapCount", 16], ["calibration", "dfoEligibleCount", 1]
]) {
    test("reject parsed " + mode + " " + field, () => {
        const r = json(convert(recording(mode)));
        r.measurements.values[field] = value;
        assert.throws(() => validateTypingResult(r));
    });
}

test("Strict opening requires explicit settings in compact and source records", () => {
    const result = json(convert(recording("strict")));
    assert.equal(validateTypingResult(result), true);
    result.conditions.capitalization = result.conditions.punctuation = "unknown";
    assert.throws(() => validateTypingResult(result), /legacy settings/);
    assert.throws(() => convert(historical(false, openingBenchmark)), /exercise identity/);
});

for (const item of [passages[0], passages[1]]) {
    test("Strict legacy settings remain paired for " + item.id, () => {
        for (const eventsOnly of [true, false]) {
            const result = json(convert(historical(eventsOnly, item)));
            assert.equal(result.conditions.capitalization, "unknown");
            assert.equal(result.conditions.punctuation, "unknown");
            assert.equal(validateTypingResult(result), true);
            for (const key of ["capitalization", "punctuation"]) {
                const partial = json(result);
                partial.conditions[key] = "required";
                assert.throws(() => validateTypingResult(partial), /legacy settings/);
            }
        }
    });
}

test("reject impossible Strict timeout", () => {
    const s = recording("strict", { timeout: true });
    const t = s.metadata.timing;
    t.postTypingDurationMs = 0;
    t.recordingDurationMs = t.typingDurationMs;
    assert.throws(() => convert(s));
});

test("documentation examples reproduce all three profile snapshots", () => {
    const doc = readFileSync(new URL("../docs/typing-activity-results.md", import.meta.url), "utf8");
    const examples = Array.from(doc.matchAll(/```json\s+([\s\S]*?)```/g), match => JSON.parse(match[1]));
    const make = factory();
    assert.deepEqual(examples, [recording(), historical(), recording("calibration", { overlap: true })]
        .map(s => make({}, s)));
    for (const example of examples) assert.equal(validateTypingResult(example), true);
});

test("trial retry preserves actual presentation order and separate repetition", () => {
    const s = recording("calibration", { trial: "B3", first: ["x"] });
    Object.assign(s.metadata, { presentationOrder: 4, repetition: 2 });
    const r = convert(s);
    assert.equal(r.presentationOrder, 4);
    assert.equal(r.conditions.repetition, 2);
    assert.equal(r.measurements.values.dfoEligibleCount, 14);
    assert.equal(r.measurements.values.totalAttempts, 17);
});

test("pre-lifecycle Strict cannot be upgraded from progress alone", () => {
    const s = historical(true);
    delete s.metadata.status;
    delete s.metadata.quality;
    assert.throws(() => convert(s), /lifecycle/);
});

test("reject contaminated compact results and conflicting provenance", () => {
    const r = convert(recording());
    for (const corrupt of [
        x => x.source.measurementVersion = null,
        x => x.conditions.context = "literary",
        x => x.conditions.studentId = "private",
        x => x.measurements.values.accuracy = 100,
        x => x.qualityFlags = ["release-timeout"],
        x => x.exercise.contentRef = { passageId: openingBenchmark.id }
    ]) {
        const copy = json(r);
        corrupt(copy);
        assert.throws(() => validateTypingResult(copy));
    }
});
