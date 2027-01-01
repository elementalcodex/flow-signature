import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import examples from "./fixtures/observations.json" with { type: "json" };
import { observationKey, snapshotObservation, snapshotObservationBatch } from "../statistical-observation.js";
import { assessRetention } from "../evidence-retention.js";
import { createPageResults } from "../page-results.js";
import { SessionController } from "../session-controller.js";
import { openingBenchmark } from "../opening-benchmark.js";
import { createPracticePassage } from "../practice-text.js";

const doc = readFileSync(new URL("../docs/typing-activity-results.md", import.meta.url), "utf8");
const sources = Array.from(doc.matchAll(/```json\s+([\s\S]*?)```/g), match => JSON.parse(match[1]));
const [source, strict, calibration] = sources;
const fixture = (index = 0, overrides = {}) => ({ ...structuredClone(examples[index]), ...overrides });
const key = record => observationKey(record, source);
const snapshot = record => snapshotObservation(record, source);

test("all levels and formats survive JSON transport without embedding evidence or conditions", () => {
    const batch = snapshotObservationBatch(examples, source);
    assert.deepEqual(JSON.parse(JSON.stringify(batch)), examples);
    assert.deepEqual(new Set(batch.map(o => o.subject.level)),
        new Set(["key", "bigram", "trigram", "sequence", "word", "passage"]));
    assert.equal(batch[2].values[0].value, -12);
    assert.throws(() => batch[1].values[0].value++);
    assert.throws(() => batch.pop());
    assert.doesNotMatch(JSON.stringify(batch), /conditions|technique|typed|studentId|events|buffer/);
});

test("snapshot is independent and recursively immutable", () => {
    const input = fixture();
    const result = snapshot(input);
    input.values.mean = 0;
    input.subject.codes[0] = "KeyB";
    assert.deepEqual(result, examples[0]);
    assert.throws(() => result.subject.codes.reverse().push("KeyZ"));
    assert.throws(() => result.values.mean++);
    assert.throws(() => result.qualityFlags.push("missing-releases"));
});

test("source linkage is mandatory across all typing profiles", () => {
    for (const result of sources) {
        const record = fixture(0, { sourceResultId: result.resultId });
        assert.deepEqual(snapshotObservation(record, result), record);
    }
    assert.throws(() => snapshotObservation(examples[0], strict));
    const corrupt = structuredClone(source);
    corrupt.measurements.values.netProductionWpm++;
    assert.throws(() => snapshotObservation(examples[0], corrupt));
});

test("canonical keys distinguish order, version and source while grouping representations", () => {
    const pair = fixture(1);
    const reverse = fixture(1);
    reverse.subject.codes.reverse();
    const aggregate = fixture(1, { format: "aggregate", values: { mean: 6, m2: 72 } });
    const revised = fixture(1, { extractionVersion: "2.0.0" });
    const other = fixture(1, { sourceResultId: strict.resultId });
    assert.equal(new Set([key(pair), key(reverse), key(revised),
        observationKey(other, strict)]).size, 4);
    assert.equal(key(aggregate), key(pair));
    assert.equal(key(pair), key(Object.fromEntries(Object.entries(pair).reverse())));
    assert.doesNotThrow(() => snapshotObservationBatch([pair, reverse, revised], source));
    assert.throws(() => snapshotObservationBatch([pair, aggregate], source), /duplicate/);
    assert.throws(() => snapshotObservationBatch([], null));
});

test("duplicate and conflicting deliveries both fail within a batch", () => {
    const changed = fixture(0, { values: { mean: 81, m2: 200 } });
    assert.equal(key(changed), key(examples[0]));
    for (const second of [fixture(), changed]) {
        assert.throws(() => snapshotObservationBatch([examples[0], second], source), /duplicate/);
    }
});

test("unavailable moments, measured zeros, repeated codes and nonletter sequences", () => {
    const empty = fixture(0, { sampleCount: 0, values: { mean: null, m2: null },
        qualityFlags: ["partial-coverage", "missing-releases"] });
    assert.equal(snapshot(empty).values.mean, null);
    assert.equal(snapshot(examples[5]).values.mean, 0);
    const sequence = fixture(4);
    sequence.subject.codes = ["ShiftLeft", "BracketLeft", "Digit1", "Semicolon", "Semicolon", "Space"];
    assert.deepEqual(snapshot(sequence), sequence);
});

for (const [name, index, change] of [
    ["schema", 0, o => o.schemaVersion++],
    ["type", 0, o => o.recordType = "activity-result"],
    ["missing source", 0, o => delete o.sourceResultId],
    ["empty version", 0, o => o.extractionVersion = ""],
    ["extractor", 0, o => o.extractorId = "free text"],
    ["raw data", 0, o => o.events = []],
    ["finger claim", 0, o => o.subject.actualFinger = "LP"],
    ["units", 0, o => o.unit = "seconds"],
    ["metric", 0, o => o.metric = "accuracy"],
    ["level", 0, o => o.subject.level = "finger"],
    ["pair length", 1, o => o.subject.codes.pop()],
    ["trigram length", 3, o => o.subject.codes.push("KeyF")],
    ["sequence length", 4, o => o.subject.codes.pop()],
    ["unidentified key", 0, o => o.subject.codes[0] = "Unidentified"],
    ["invented key", 0, o => o.subject.codes[0] = "not-a-real-key"],
    ["impossible dwell dispersion", 0, o => o.values = { mean: 1, m2: 100 }],
    ["fractional total", 5, o => o.values = { mean: 0.25, m2: 0 }],
    ["fractional count dispersion", 5, o => o.values = { mean: 1, m2: 1 }],
    ["impossible overlap dispersion", 1, o => {
        o.format = "aggregate";
        o.values = { mean: 1, m2: 1 };
    }],
    ["wrong passage", 6, o => o.subject.id = "lit-001"],
    ["unsafe count", 0, o => o.eligibleCount = 2 ** 53],
    ["too many samples", 0, o => o.sampleCount++],
    ["negative count", 0, o => o.sampleCount = -1],
    ["missing partial flag", 3, o => o.qualityFlags = []],
    ["spurious partial flag", 0, o => o.qualityFlags = ["partial-coverage"]],
    ["unknown quality", 0, o => o.qualityFlags = ["excellent"]],
    ["repeated flags", 3, o => o.qualityFlags.push("partial-coverage")],
    ["negative M2", 0, o => o.values.m2 = -1],
    ["singleton M2", 3, o => o.values.m2++],
    ["infinite mean", 0, o => o.values.mean = Infinity],
    ["negative dwell", 0, o => o.values.mean = -1],
    ["zero nonnegative mean with dispersion", 0, o => o.values.mean = 0],
    ["missing moments", 0, o => o.values.mean = null],
    ["invented empty moments", 0, o => o.sampleCount = o.eligibleCount = 0],
    ["unrelated overlap", 0, o => o.overlapCount = 0],
    ["overlap mismatch", 1, o => o.overlapCount = 2],
    ["overlap excess", 1, o => o.overlapCount = 3],
    ["negative overlap", 1, o => o.values[0].value = -1],
    ["out of order", 1, o => o.values.reverse()],
    ["duplicate ordinal", 1, o => o.values[1].ordinal = 1],
    ["wrong length", 1, o => o.values.pop()],
    ["sparse samples", 1, o => delete o.values[0]],
    ["unrecognized format", 1, o => o.format = "stream"],
    ["accessor", 0, o => Object.defineProperty(o, "metric", { get() { return "dwell"; } })],
    ["symbol", 0, o => o[Symbol()] = 3]
]) {
    test("observation rejects " + name, () => {
        const record = fixture(index);
        change(record);
        assert.throws(() => snapshot(record), TypeError);
    });
}

const plan = { derivations: ["key-v1", "pair-v1"], handoffs: ["processing-v1"] };
const state = () => ({ evidenceValidated: true, construction: "succeeded", result: source,
    receipts: { sourceResultId: source.resultId, ...structuredClone(plan) } });
const audit = (progress, requirements = plan) => assessRetention("classroom", progress, requirements);

test("complete processing still cannot authorize release", () => {
    const result = audit(state());
    assert.equal(result.canRelease, false);
    assert.equal(result.retainEvidence, true);
    assert.deepEqual(result.blockers, ["disposal-disabled"]);
    assert.throws(() => result.blockers.pop());
    assert.throws(() => result.canRelease = true);
});

for (const [name, change, blocker] of [
    ["unvalidated", s => s.evidenceValidated = false, "validation-required"],
    ["pending", s => s.construction = "pending", "result-required"],
    ["failed", s => s.construction = "failed", "result-required"],
    ["missing result", s => delete s.result, "result-required"],
    ["missing receipts", s => delete s.receipts, "source-confirmation-required"],
    ["wrong source", s => s.receipts.sourceResultId = strict.resultId, "source-confirmation-required"],
    ["partial observations", s => s.receipts.derivations.pop(), "derivations:pair-v1"],
    ["missing handoff", s => s.receipts.handoffs = [], "handoffs:processing-v1"]
]) {
    test("retention blocks " + name, () => {
        const input = state();
        change(input);
        const result = audit(input);
        assert.ok(result.blockers.includes(blocker));
        assert.equal(result.canRelease, false);
    });
}

test("absent plan and deliberate research hold independently block disposal", () => {
    assert.ok(assessRetention("classroom").blockers.includes("processing-plan-required"));
    for (const [context, result] of [["research", strict], ["calibration", calibration]]) {
        const s = state();
        s.result = result;
        s.receipts.sourceResultId = result.resultId;
        assert.deepEqual(assessRetention(context, s, plan).blockers, ["research-retention", "disposal-disabled"]);
    }
    assert.throws(() => assessRetention("calibration", state(), plan));
    assert.throws(() => assessRetention("other"));
    assert.throws(() => audit(state(), { derivations: ["x", "x"], handoffs: [] }));
    assert.throws(() => audit(state(), { derivations: ["key-v1"], handoffs: [] }));
});

test("policy checks leave genuine pending recording, retry, result and research snapshot available", t => {
    t.mock.method(console, "error", () => {});
    let failed = true;
    const page = createPageResults({ newId() {
        if (failed) throw Error("temporary");
        return source.resultId;
    } });
    const p = createPracticePassage(openingBenchmark);
    const controller = new SessionController(p, { clock: () => 0, onRecording: page.capture });
    controller.keyDown({ type: "keydown", key: "a", code: "KeyA" }, {
        passageId: p.id, exerciseId: p.id, exerciseType: "opening-benchmark", exerciseVersion: p.version
    });
    controller.interrupt();
    const evidence = controller.latest;
    assert.equal(page.getResultFailures().length, 1);
    assert.equal(audit({ construction: "failed" }).retainEvidence, true);
    failed = false;
    const result = page.retryActivityResult(0);
    assert.equal(result.status, "interrupted");
    assert.equal(assessRetention("classroom", { construction: "succeeded", result }).canRelease, false);
    assert.deepEqual(controller.latest, evidence);
    assert.equal(page.getActivityResults()[0], result);
    assert.deepEqual(page.getResultFailures(), []);
});
