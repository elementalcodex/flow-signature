import test from "node:test";
import assert from "node:assert/strict";
import { createActivityResultFactory, snapshotActivityResult } from "../activity-result.js";
import { validateActivityResult } from "../activity-result-validator.js";
import { snapshotObservation } from "../statistical-observation.js";
import observations from "./fixtures/observations.json" with { type: "json" };
import examples from "./fixtures/cross-activity-results.json" with { type: "json" };
import { profiles, validateExample } from "./fixtures/cross-activity-profiles.js";

const scenarios = {
    circuitFailed: "circuit", circuitSolved: "circuit", circuitInterrupted: "circuit",
    relations: "relations", flightLanded: "flight", flightCrashed: "flight", flightCancelled: "flight",
    exploration: "exploration", pattern: "pattern", prediction: "prediction",
    reading1: "reading", reading2: "reading", comprehension: "comprehension",
    acknowledgment: "acknowledgment", questSelf: "quest", questTeacher: "quest",
    clueResolved: "clue", clueFailed: "clue", avatarCreated: "avatar",
    avatarEnhanced: "avatar", project: "project"
};
const copy = name => structuredClone(examples[name]);
const check = (name, result) => validateExample(result, scenarios[name]);

test("complete inventory spans ten activity families and unique result identities", () => {
    assert.deepEqual(Object.keys(examples).sort(), Object.keys(scenarios).sort());
    const all = Object.values(examples);
    assert.equal(new Set(all.map(r => r.activity.id)).size, 10);
    assert.equal(new Set(all.map(r => r.resultId)).size, 21);
    for (const name of Object.keys(profiles)) assert.ok(Object.values(scenarios).includes(name));
});

for (const [name, scenario] of Object.entries(scenarios)) {
    test(name + " round trip, independent frozen snapshot and profile isolation", () => {
        const parsed = JSON.parse(JSON.stringify(examples[name]));
        assert.equal(check(name, parsed), true);
        const snapshot = snapshotActivityResult(parsed, profiles[scenario]);
        parsed.exercise.id = "changed";
        assert.deepEqual(snapshot, examples[name]);
        assert.throws(() => snapshot.exercise.id = "changed");
        if (snapshot.measurements) {
            assert.throws(() => snapshot.measurements.values.injected = 1);
            assert.ok(Object.isFrozen(snapshot.measurements.missing));
            if (snapshot.measurements.outcome) assert.ok(Object.isFrozen(snapshot.measurements.outcome));
        }
        for (const other of new Set(Object.values(scenarios))) {
            if (scenario !== other) assert.throws(() => validateExample(snapshot, other), TypeError);
        }
        // A valid educational result does not opt the activity into typing analytics.
        assert.throws(() => snapshotObservation({ ...observations[0], sourceResultId: snapshot.resultId },
            snapshot), TypeError);
    });
}

test("failed objectives are terminal measured attempts", () => {
    for (const [name, field, expected] of [
        ["circuitFailed", "objective", "unsatisfied"], ["flightCrashed", "ending", "crashed"],
        ["prediction", "generalization", "unsuccessful"], ["clueFailed", "resolved", false],
        ["project", "evaluation", "needs-revision"]
    ]) {
        const result = examples[name];
        assert.equal(result.status, "completed");
        assert.equal(result.completionMethod, "measured");
        assert.equal(result.measurements.outcome[field], expected);
    }
});

test("numeric-only, descriptive-only and mixed activities have no universal score", () => {
    assert.equal(examples.relations.measurements.outcome, undefined);
    assert.equal(examples.relations.measurements.values.combinations, 2);
    for (const name of ["exploration", "avatarCreated", "avatarEnhanced", "project"]) {
        assert.deepEqual(examples[name].measurements.values, {});
        assert.ok(examples[name].measurements.outcome);
    }
    assert.equal(examples.pattern.measurements.outcome.reproduced, true);
    assert.equal(examples.pattern.measurements.values.moves, 16);
    for (const r of Object.values(examples)) {
        const keys = Object.keys(r.measurements?.values ?? {});
        assert.equal(keys.includes("gameScore"), r.activity.id === "river-braid");
        assert.ok(!keys.some(k => /wpm|keystroke|proficiency/i.test(k)));
    }
});

test("zero, unavailable, unmeasured and incomplete each survive serialization", () => {
    const { flightCrashed, circuitFailed, reading2, circuitInterrupted, flightCancelled } =
        JSON.parse(JSON.stringify(examples));
    assert.equal(flightCrashed.measurements.values.gameScore, 0);
    assert.deepEqual(flightCrashed.measurements.missing, {});
    assert.equal(circuitFailed.measurements.missing.propagationDelayMs, "unavailable");
    assert.equal(reading2.measurements.missing.readingDurationMs, "unmeasured");
    assert.equal(circuitInterrupted.measurements.missing.propagationDelayMs, "incomplete");
    assert.equal(flightCancelled.measurements.missing.gameScore, "incomplete");
    for (const r of [circuitInterrupted, flightCancelled]) {
        assert.equal(r.completionMethod, null);
        assert.equal(r.measurements.outcome, undefined);
    }
});

test("passage positions share one versioned work with independent content and profile versions", () => {
    const { reading1: a, reading2: b } = examples;
    const refs = [a, b].map(r => r.exercise.contentRef);
    assert.deepEqual(refs.map(x => x.sequencePosition), [1, 2]);
    assert.equal(refs[0].workId, refs[1].workId);
    assert.equal(refs[0].workVersion, refs[1].workVersion);
    assert.notEqual(refs[0].passageId, refs[1].passageId);
    assert.equal(new Set([a.activity.version, a.exercise.version, refs[0].collectionVersion,
        refs[0].workVersion, refs[0].passageVersion, a.measurements.version]).size, 6);
    assert.throws(() => { snapshotActivityResult(a, profiles.reading).exercise.contentRef.workVersion = "9"; });
});

test("manual records carry a method claim without invented data or teacher authorization", () => {
    for (const name of ["acknowledgment", "questSelf", "questTeacher"]) {
        const r = examples[name];
        assert.equal(r.measurements, null);
        assert.deepEqual(r.conditions, {});
        assert.equal(r.startedAt, null);
        assert.equal(r.endedAt, null);
        assert.equal(r.completionMethod, name === "questTeacher" ? "teacher-verified" : "self-acknowledged");
    }
});

test("same exercise retries get independent IDs, replay of one token remains idempotent", () => {
    const queue = [examples.circuitFailed, examples.circuitSolved];
    let index = 0;
    const make = createActivityResultFactory({
        newId: () => queue[index].resultId, now: () => queue[index++].recordedAt
    });
    const tokens = [{}, {}];
    assert.deepEqual(queue[0].exercise, queue[1].exercise);
    for (const [i, record] of queue.entries()) {
        const { recordedAt, resultId, recordType, schemaVersion, ...draft } = record;
        const result = make(tokens[i], draft, profiles.circuit);
        assert.deepEqual(result, record);
        assert.equal(make(tokens[i], structuredClone(draft), profiles.circuit), result);
        const changed = structuredClone(draft);
        changed.measurements.values.componentCount++;
        assert.throws(() => make(tokens[i], changed, profiles.circuit), /Conflicting/);
    }
    assert.equal(index, 2);
});

for (const field of ["studentId", "aixBalance", "rewardEntitlement", "teacherAuthorized",
    "skillModel", "rawEvidence", "mythologicalDiscovery", "proficiencyScore", "observations"]) {
    test(field + " cannot be attached to a result, condition, measurement or outcome", () => {
        for (const [name, example] of Object.entries(examples)) {
            const r = copy(name);
            const m = r.measurements;
            for (const target of [r, r.conditions, m, m?.values, m?.outcome].filter(Boolean)) {
                target[field] = true;
                assert.throws(() => validateActivityResult(r, profiles[scenarios[name]]), TypeError);
                delete target[field];
            }
            assert.deepEqual(r, example);
        }
    });
}

for (const [name, label, change] of [
    ["circuitSolved", "wrong version", r => r.measurements.version = "0.4.1"],
    ["circuitSolved", "negative delay", r => r.measurements.values.propagationDelayMs = -1],
    ["circuitSolved", "fractional components", r => r.measurements.values.componentCount = 1.5],
    ["circuitFailed", "omitted missing reason", r => r.measurements.missing = {}],
    ["circuitInterrupted", "unavailable instead of incomplete", r => r.measurements.missing.propagationDelayMs = "unavailable"],
    ["circuitInterrupted", "terminal outcome", r => r.measurements.outcome = { objective: "unsatisfied" }],
    ["relations", "impossible responses", r => r.measurements.values.correctResponses = 9],
    ["relations", "unknown condition", r => r.conditions.relationship = "unregistered"],
    ["flightCancelled", "measured end", r => r.completionMethod = "measured"],
    ["flightCancelled", "wrong reason", r => r.reason = "session-ended"],
    ["flightCancelled", "premature score", r => r.measurements.values.gameScore = 0],
    ["flightCrashed", "zero with missing reason", r => r.measurements.missing.gameScore = "unavailable"],
    ["flightLanded", "negative fuel", r => r.measurements.values.fuelRemainingLiters = -1],
    ["flightLanded", "negative distance", r => r.measurements.values.distanceMeters = -1],
    ["pattern", "incorrect outcome type", r => r.measurements.outcome.reproduced = "true"],
    ["exploration", "no descriptive outcome", r => delete r.measurements.outcome],
    ["prediction", "invalid percent", r => r.measurements.values.predictionAccuracyPercent = 110],
    ["prediction", "negative error", r => r.measurements.values.meanAbsoluteError = -1],
    ["reading1", "unversioned sequence", r => r.exercise.contentRef.workVersion = null],
    ["reading1", "missing work context", r => delete r.exercise.contentRef],
    ["reading2", "unavailable instead of unmeasured", r => r.measurements.missing.readingDurationMs = "unavailable"],
    ["comprehension", "excess correct answers", r => r.measurements.values.correctResponses = 6],
    ["questSelf", "fabricated performance", r => r.measurements = examples.project.measurements],
    ["questTeacher", "incomplete acknowledgment", r => r.status = "interrupted"],
    ["acknowledgment", "forged source", r => r.source = { schemaVersion: 1, measurementVersion: null }],
    ["clueFailed", "unrecognized achievement", r => r.measurements.outcome.resolved = "found"],
    ["clueResolved", "no submissions", r => r.measurements.values.submissions = 0],
    ["avatarCreated", "unregistered action", r => r.measurements.outcome.action = "sold"],
    ["project", "missing competency", r => delete r.measurements.outcome.design]
]) {
    test(name + " rejects " + label, () => {
        const record = copy(name);
        change(record);
        assert.throws(() => check(name, record), TypeError);
    });
}
