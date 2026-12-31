import test from "node:test";
import assert from "node:assert/strict";
import { EditHistory } from "../edit-history.js";
import { analyzeNaturalMeasurements as analyze } from "../natural-measurements.js";

function evidence(target, keys, times, enter, end, status = "completed") {
    const history = new EditHistory({ text: target });
    keys.forEach((key, i) => history.record({ type: "keydown", key, timestamp: times[i] }));
    return structuredClone({
        target, buffer: history.buffer, edits: history.edits, attempts: history.attempts,
        completionAttempts: enter === null ? [] : [{ timestampMs: enter, successful: true }],
        metadata: {
            ...history.passage.settings, status,
            timing: {
                firstInsertionMs: history.attempts[0]?.timestampMs ?? null,
                lastEffectiveEditMs: history.edits.filter(e => e.operation !== "backspace-noop").at(-1)?.timestampMs ?? null,
                successfulEnterMs: enter, recordingDurationMs: end
            }
        }
    });
}

test("spaces count, case is preserved and analysis is repeatable without mutation", () => {
    const session = evidence("a b", ["A", " ", "b"], [100, 600, 1300], 1600, 1700);
    const original = structuredClone(session);
    const result = analyze(session);
    assert.deepEqual(result.natural, {
        targetCharacterCount: 3, characterInsertionCount: 3, backspaceCount: 0,
        effectiveDeletionCount: 0, countedKeyPresses: 3, extraKeyPresses: 0,
        keystrokeEfficiencyPercent: 100, grossProductionWpm: 30, netProductionWpm: 30, completionWpm: 24
    });
    assert.deepEqual(result.timing, {
        productionDurationMs: 1200, completionDurationMs: 1500, reviewDurationMs: 300, recordingDurationMs: 1700
    });
    result.natural.extraKeyPresses = 99;
    assert.equal(analyze(session).natural.extraKeyPresses, 0);
    assert.deepEqual(session, original);
});

test("empty Backspace, failed Enter and final deletion preserve full precision", () => {
    const session = evidence("ab", ["Backspace", "a", "b", "x", "Backspace"],
        [0, 10, 20, 40, 1510], 2010, 2050);
    session.completionAttempts.unshift({ timestampMs: 500, successful: false });
    const { natural, timing } = analyze(session);
    assert.deepEqual(natural, {
        targetCharacterCount: 2, characterInsertionCount: 3, backspaceCount: 2,
        effectiveDeletionCount: 1, countedKeyPresses: 5, extraKeyPresses: 3,
        keystrokeEfficiencyPercent: 40, grossProductionWpm: 24, netProductionWpm: 16, completionWpm: 12
    });
    assert.equal(timing.productionDurationMs, 1500);
    assert.equal(timing.reviewDurationMs, 500);
});

test("fractional milliseconds and repeating ratios are never rounded", () => {
    const { natural, timing } = analyze(evidence("ab", ["Backspace", "a", "b"], [0, 0.1, 0.4], 0.9, 1));
    assert.equal(natural.keystrokeEfficiencyPercent, 200 / 3);
    assert.equal(natural.netProductionWpm, 24000 / (0.4 - 0.1));
    assert.equal(timing.reviewDurationMs, 0.5);
});

test("zero production duration leaves independently measurable completion speed", () => {
    const { natural, timing } = analyze(evidence("a", ["a"], [0], 500, 510));
    assert.equal(timing.productionDurationMs, 0);
    assert.equal(natural.grossProductionWpm, null);
    assert.equal(natural.netProductionWpm, null);
    assert.equal(natural.completionWpm, 24);
    assert.equal(natural.keystrokeEfficiencyPercent, 100);
});

test("simultaneous completion preserves measured zero durations", () => {
    const { natural, timing } = analyze(evidence("a", ["a"], [0], 0, 0));
    assert.equal(timing.reviewDurationMs, 0);
    assert.equal(timing.completionDurationMs, 0);
    assert.equal(natural.completionWpm, null);
    assert.equal(natural.extraKeyPresses, 0);
});

for (const status of ["interrupted", "cancelled"]) {
    test(`${status} exact text retains partial counts without official performance`, () => {
        const { natural, timing } = analyze(evidence("a", ["a", "b", "Backspace"], [10, 20, 80], null, 100, status));
        assert.equal(natural.characterInsertionCount, 2);
        assert.equal(natural.effectiveDeletionCount, 1);
        assert.equal(timing.productionDurationMs, 70);
        assert.equal(timing.completionDurationMs, null);
        assert.equal(timing.reviewDurationMs, null);
        for (const key of ["extraKeyPresses", "keystrokeEfficiencyPercent", "grossProductionWpm",
            "netProductionWpm", "completionWpm"]) assert.equal(natural[key], null);
    });
}

test("recording without insertions has no production interval", () => {
    const { natural, timing } = analyze(evidence("a", ["Backspace"], [0], null, 300, "interrupted"));
    assert.equal(natural.characterInsertionCount, 0);
    assert.equal(natural.backspaceCount, 1);
    assert.equal(timing.productionDurationMs, null);
});

test("inconsistent counts, replay, target, timing and completion evidence fail explicitly", () => {
    for (const corrupt of [
        s => s.attempts.pop(),
        s => { s.target = "abc"; },
        s => { s.target = "ac"; },
        s => { s.buffer = "xx"; },
        s => { s.metadata.timing.firstInsertionMs = 1; },
        s => { s.metadata.timing.lastEffectiveEditMs = 2; },
        s => { s.edits[1].timestampMs = NaN; },
        s => { s.metadata.timing.recordingDurationMs = 50; },
        s => { s.metadata.timing.successfulEnterMs = s.completionAttempts[0].timestampMs = 5; },
        s => { s.metadata.status = "cancelled"; },
        s => s.completionAttempts.pop()
    ]) {
        const session = evidence("ab", ["a", "b"], [0, 10], 100, 120);
        corrupt(session);
        assert.throws(() => analyze(session), RangeError);
    }
});
