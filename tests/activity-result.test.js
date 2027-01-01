import test from "node:test";
import assert from "node:assert/strict";
import { createActivityResultFactory, snapshotActivityResult } from "../activity-result.js";
import { validateActivityResult } from "../activity-result-validator.js";

// Synthetic contract fixtures only. No production activity profiles are registered.
const definition = {
    activityId: "fixture",
    profile: "fixture-measured",
    version: "obs-2.0.0",
    conditions: { assistance: [true, false], level: [1, 2] },
    metrics: {
        actions: { type: "count" },
        duration: { type: "durationMs", allowMissing: ["unmeasured"] },
        rate: { type: "percent", completionOnly: true, allowMissing: ["unavailable"] }
    },
    outcome: { objectiveMet: [true, false], ending: ["end", "crash"] },
    qualityFlags: ["partial-evidence"],
    reasons: { interrupted: ["focus-lost"], cancelled: ["user-cancelled"] }
};
const id = "844ea47b-8be4-490e-8fc2-9108558bf1d2";
const second = "94b6b06e-2d1e-4732-a57a-4f948b050dad";
const recordedAt = "2026-12-31T12:00:03.000Z";
const factory = () => createActivityResultFactory({ newId: () => id, now: () => recordedAt });

function draft() {
    return {
        activity: { id: "fixture", version: "1.0.0" },
        exercise: {
            id: "p3", version: "3.0.0",
            contentRef: {
                collectionId: "fables", collectionVersion: "2",
                workId: "fox", workVersion: "1.2", passageId: "p3", sequencePosition: 3
            }
        },
        startedAt: "2026-12-31T12:00:00Z",
        endedAt: "2026-12-31T12:00:02.25Z",
        status: "completed", completionMethod: "measured",
        conditions: { assistance: false, level: 1 },
        measurements: {
            profile: definition.profile, version: definition.version,
            values: { actions: 0, duration: null, rate: null },
            missing: { duration: "unmeasured", rate: "unavailable" },
            outcome: { objectiveMet: false, ending: "crash" }
        }
    };
}

function record() {
    return { ...draft(), resultId: id, recordedAt, recordType: "activity-result", schemaVersion: 1 };
}

test("failed objective can complete, preserving zero, unmeasured and unavailable", () => {
    const result = factory()({}, draft(), definition);
    assert.deepEqual(result, record());
    assert.equal(validateActivityResult(JSON.parse(JSON.stringify(result)), definition), true);
});

test("isolated snapshots freeze every nested object and array without freezing caller input", () => {
    const data = record();
    data.qualityFlags = ["partial-evidence"];
    const a = snapshotActivityResult(data, definition);
    const b = snapshotActivityResult(a, definition);
    for (const key of ["measurements", "qualityFlags", "conditions", "exercise"]) {
        assert.notEqual(a[key], b[key]);
        assert.ok(Object.isFrozen(b[key]));
    }
    data.exercise.contentRef.workId = "other";
    data.measurements.values.actions++;
    assert.equal(a.exercise.contentRef.workId, "fox");
    assert.equal(a.measurements.values.actions, 0);
    assert.throws(() => a.qualityFlags.push("x"), TypeError);
    assert.throws(() => { a.exercise.contentRef.sequencePosition++; }, TypeError);
    assert.throws(() => { b.measurements.outcome.objectiveMet = true; }, TypeError);
    assert.throws(() => { a.status = "cancelled"; }, TypeError);
});

test("one attempt has one immutable outcome, independent of object key ordering", () => {
    const ids = [id, second];
    let ticks = 0;
    const make = createActivityResultFactory({ newId: () => ids.shift(), now: () => { ticks++; return recordedAt; } });
    const attempt = {};
    const result = make(attempt, draft(), definition);
    const copy = draft();
    copy.conditions = { level: 1, assistance: false };
    assert.equal(make(attempt, copy, definition), result);
    copy.measurements.values.actions = 2;
    assert.throws(() => make(attempt, copy, definition), /Conflicting/);
    assert.equal(ticks, 1);
    assert.equal(make({}, draft(), definition).resultId, second);
    assert.equal(ticks, 2);
});

test("invalid drafts do not finalize attempts, collisions and caller-generated IDs fail", () => {
    const make = factory();
    const attempt = {};
    assert.throws(() => make(null, draft(), definition));
    assert.throws(() => make(attempt, record(), definition));
    assert.throws(() => make(attempt, { ...draft(), status: "typing" }, definition));
    assert.equal(make(attempt, draft(), definition).resultId, id);
    assert.throws(() => make({}, draft(), definition), /Duplicate/);
});

test("historical unknown UTC boundaries and versions remain null", () => {
    const r = record();
    r.startedAt = r.endedAt = r.activity.version = r.exercise.version = null;
    r.source = { schemaVersion: 1, measurementVersion: null };
    r.runId = second;
    r.presentationOrder = 2;
    assert.deepEqual(snapshotActivityResult(r, definition), r);
});

test("reentrant construction is rejected and a failed clock does not reserve an identity", () => {
    const attempt = {};
    let first = true;
    const make = createActivityResultFactory({ newId: () => id, now() {
        assert.throws(() => make(attempt, draft(), definition), /Reentrant/);
        if (first) { first = false; return null; }
        return recordedAt;
    } });
    assert.throws(() => make(attempt, draft(), definition), /recordedAt/);
    assert.deepEqual(make(attempt, draft(), definition), record());
});

test("outcomes are optional and fractional durations and percentage endpoints are valid", () => {
    const r = record();
    const spec = { ...definition, outcome: undefined };
    delete r.measurements.outcome;
    r.measurements.missing = {};
    r.measurements.values.duration = 0.125;
    for (const rate of [0, 100]) {
        r.measurements.values.rate = rate;
        assert.equal(validateActivityResult(r, spec), true);
    }
    assert.throws(() => validateActivityResult(r));
    assert.throws(() => validateActivityResult(record(), spec));
});

test("optional references distinguish collection only, inherited and independently versioned passages", () => {
    for (const ref of [
        { collectionId: "poetry", collectionVersion: null },
        { workId: "story", workVersion: null },
        { passageId: "p3" }, { passageId: "p3", passageVersion: "3.0.0" },
        { passageId: "different", passageVersion: "v7", workId: "work", workVersion: "v1", sequencePosition: 1 }
    ]) {
        const r = record();
        r.exercise.contentRef = ref;
        assert.equal(validateActivityResult(r, definition), true);
    }
});

for (const status of ["interrupted", "cancelled"]) {
    test(status + " keeps eligible observations and withholds completion-only values", () => {
        const r = record();
        r.status = status;
        r.reason = definition.reasons[status][0];
        r.completionMethod = null;
        delete r.measurements.outcome;
        r.measurements.missing.rate = "incomplete";
        assert.equal(validateActivityResult(r, definition), true);
        r.measurements.values.rate = 0;
        delete r.measurements.missing.rate;
        assert.throws(() => validateActivityResult(r, definition));
    });
}

for (const completionMethod of ["teacher-verified", "self-acknowledged"]) {
    test(completionMethod + " carries neither scores nor authorization", () => {
        const r = { ...record(), completionMethod, measurements: null, conditions: {}, startedAt: null, endedAt: null };
        assert.equal(validateActivityResult(r), true);
        for (const extra of [{ measurements: draft().measurements }, { authorized: true },
            { conditions: { score: 100 } }, { qualityFlags: ["measured"] }, { status: "cancelled" }]) {
            assert.throws(() => validateActivityResult({ ...r, ...extra }, definition));
        }
    });
}

test("a categorical outcome can be recorded without a numerical criterion", () => {
    const r = record();
    r.measurements.values = r.measurements.missing = {};
    r.measurements.outcome = { ending: "explored" };
    delete r.exercise.contentRef;
    assert.equal(validateActivityResult(r, {
        ...definition, metrics: {}, outcome: { ending: ["explored"] }
    }), true);
    r.measurements.outcome = {};
    assert.throws(() => validateActivityResult(r, {
        ...definition, metrics: {}, outcome: {}
    }), /empty measurement definition/);
});

const invalid = {
    schema: r => r.schemaVersion = "1",
    recordType: r => r.recordType = "natural-session",
    badId: r => r.resultId = "not-a-uuid",
    identity: r => r.studentId = "student",
    evidence: r => r.events = [],
    models: r => r.skillModel = {},
    observations: r => r.observations = [],
    rewards: r => r.aix = 100,
    activity: r => r.activity.id = "other",
    exercise: r => r.exercise.id = "",
    version: r => delete r.exercise.version,
    unknownField: r => r.exercise.sourceText = "secret",
    orphanVersion: r => delete r.exercise.contentRef.collectionId,
    unknownWork: r => r.exercise.contentRef.workVersion = null,
    noWork: r => r.exercise.contentRef = { passageId: "p3", sequencePosition: 1 },
    noPassage: r => delete r.exercise.contentRef.passageId,
    foreignPassage: r => r.exercise.contentRef.passageId = "other",
    conflictingVersion: r => r.exercise.contentRef.passageVersion = "v2",
    sequenceZero: r => r.exercise.contentRef.sequencePosition = 0,
    fractionalPosition: r => r.exercise.contentRef.sequencePosition = 1.5,
    missingRun: r => r.presentationOrder = 1,
    invalidRun: r => r.runId = "bad",
    source: r => r.source = { schemaVersion: 1, measurementVersion: null, strokes: [] },
    missingTime: r => delete r.endedAt,
    impossibleDate: r => r.startedAt = "2026-02-29T10:00:00Z",
    rollover: r => r.startedAt = "2026-12-30T24:00:00Z",
    offset: r => r.startedAt = "2026-12-31T09:00:00+00:00",
    noRecordingTime: r => r.recordedAt = null,
    reversed: r => r.endedAt = "2026-12-30T00:00:00Z",
    afterRecording: r => r.endedAt = "2027-01-01T00:00:00Z",
    inProgress: r => r.status = "typing",
    missingMethod: r => r.completionMethod = null,
    manualScore: r => r.completionMethod = "teacher-verified",
    unfinishedClaim: r => r.status = "interrupted",
    terminalReason: r => r.reason = "focus-lost",
    flags: r => r.qualityFlags = ["partial-evidence", "partial-evidence"],
    unsupportedFlag: r => r.qualityFlags = ["other"],
    settings: r => r.conditions.level = "1",
    freeText: r => r.conditions.notes = "secret",
    profile: r => r.measurements.profile = "unknown",
    profileVersion: r => r.measurements.version = "1",
    noMeasurements: r => r.measurements = null,
    extraMetric: r => r.measurements.values.unknown = 1,
    missingMetric: r => delete r.measurements.values.actions,
    invalidCount: r => r.measurements.values.actions = -1,
    nonfinite: r => r.measurements.values.actions = Infinity,
    notNumber: r => r.measurements.values.actions = NaN,
    incorrectType: r => r.measurements.values.actions = false,
    unknownReason: r => r.measurements.missing.rate = "none",
    missingReason: r => delete r.measurements.missing.rate,
    reasonOnZero: r => r.measurements.missing.actions = "unavailable",
    impossibleReason: r => r.measurements.missing.rate = "incomplete",
    invalidPercent: r => { r.measurements.values.rate = 101; delete r.measurements.missing.rate; },
    badOutcome: r => r.measurements.outcome.objectiveMet = "false",
    hiddenData: r => Object.defineProperty(r, "raw", { value: "secret" }),
    symbol: r => r[Symbol()] = true,
    accessor: r => Object.defineProperty(r, "activity", { get() { throw new Error("must not run"); } })
};
for (const [name, corrupt] of Object.entries(invalid)) {
    test("reject invalid result: " + name, () => {
        const r = record();
        corrupt(r);
        assert.throws(() => snapshotActivityResult(r, definition), TypeError);
    });
}
