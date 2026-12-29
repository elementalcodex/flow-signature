import test from "node:test";
import assert from "node:assert/strict";
import { analyzeDiagnostics } from "../diagnostic-analyzer.js";
import { KeystrokeAnalyzer } from "../keystroke-analyzer.js";
import { eventsFor } from "./helpers/event-fixtures.js";

// [physical code, down, up, optional reason for exclusion]
function analyze(rows) {
    const attempts = [], episodes = [];
    let position = 0;
    const strokes = rows.map(([code, downMs, upMs, reason], i) => {
        const strokeId = i + 1;
        if (reason !== "control") {
            const correct = reason !== "error";
            attempts.push({ strokeId, attemptId: strokeId, position, correct });
            if (correct) position++;
            if (reason === "retry") episodes.push({ correctionAttemptId: strokeId });
        }
        return { strokeId, downMs, upMs, code };
    });
    return analyzeDiagnostics({ strokes, attempts, metadata: { errors: { episodes } } });
}

for (const [label, firstUp, secondDown, secondUp, expected] of [
    ["ordinary overlap", 130, 100, 180, 30],
    ["nested release order", 200, 100, 125, 25],
    ["disjoint strokes", 80, 100, 180, 0],
    ["exactly touching strokes", 100, 100, 180, 0],
    ["zero-duration second stroke inside the first", 200, 100, 100, 0],
    ["zero-duration first stroke", 0, 0, 100, 0]
]) {
    test("simultaneous depression for " + label, () => {
        const d = analyze([["KeyF", 0, firstUp], ["KeyG", secondDown, secondUp]]);
        for (const stats of [d.all, d.sfo, d.pairs["KeyF → KeyG"]]) {
            assert.equal(stats.eligibleCount, 1);
            assert.equal(stats.maxOverlapMs, expected);
            assert.equal(stats.overlapCount, expected > 0 ? 1 : 0);
            assert.equal(stats.positiveOverlapMs.meanMs, expected > 0 ? expected : null);
        }
    });
}

test("nested DFO uses the shared interval while legacy flight remains signed", () => {
    const d = analyze([["KeyF", 0, 200], ["KeyJ", 100, 125]]);
    const legacy = new KeystrokeAnalyzer(eventsFor([["f", 0, 200], ["j", 100, 125]]));
    assert.equal(legacy.analyze().meanFlight, -100);
    assert.equal(d.dfo.positiveOverlapMs.medianMs, 25);
    assert.equal(d.oppositeHands.maxOverlapMs, 25);
});

test("SFO counts positive overlaps separately from zero and retains direction", () => {
    const d = analyze([["KeyF",0,130],["KeyG",100,180],["KeyF",200,340],["KeyG",280,360]]);
    assert.equal(d.sfo.eligibleCount, 3);
    assert.equal(d.sfo.overlapCount, 2);
    assert.equal(d.sfo.overlapPercent, 200 / 3);
    assert.equal(d.sfo.positiveOverlapMs.meanMs, 45);
    assert.equal(d.sfo.positiveOverlapMs.medianMs, 45);
    assert.equal(d.sfo.maxOverlapMs, 60);
    assert.equal(d.sfo.intervalMs.medianMs, 100);
    assert.deepEqual(d.byFinger.LI, d.sfo);
    assert.deepEqual(d.byFingerPair["LI → LI"], d.sfo);
    const fg = d.pairs["KeyF → KeyG"], gf = d.pairs["KeyG → KeyF"];
    assert.equal(fg.intervalMs.meanMs, 90);
    assert.equal(fg.intervalMs.medianMs, 90);
    assert.equal(fg.distance, 1);
    assert.equal(fg.relationship, "same-finger");
    assert.equal(fg.overlapPercent, 100);
    assert.equal(gf.overlapPercent, 0);
    assert.equal(gf.maxOverlapMs, 0);
    assert.equal(gf.positiveOverlapMs.meanMs, null);
    assert.equal(gf.intervalMs.sampleSDMs, null);
});

test("DFO partitions same-hand and opposite-hand movements including exact release boundaries", () => {
    const d = analyze([["KeyD",0,120],["KeyF",100,200],["KeyJ",200,320],
        ["KeyF",300,350],["KeyD",400,450]]);
    assert.equal(d.dfo.eligibleCount, 4);
    assert.equal(d.dfo.overlapPercent, 50);
    assert.equal(d.sameHandDifferent.overlapPercent, 50);
    assert.equal(d.oppositeHands.overlapPercent, 50);
    assert.equal(d.dfo.positiveOverlapMs.meanMs, 20);
    assert.equal(d.sfo.overlapPercent, null);
    assert.equal(d.pairs["KeyF → KeyJ"].relationship, "opposite-hands");
});

test("repeated keys are separate from both finger comparisons", () => {
    const d = analyze([["KeyF",0,40],["KeyF",90,150]]);
    assert.equal(d.repeated.eligibleCount, 1);
    assert.equal(d.repeated.overlapPercent, 0);
    assert.equal(d.sfo.eligibleCount + d.dfo.eligibleCount, 0);
});

test("missing releases, modifiers, Backspace and unmapped positions cannot be bridged", () => {
    for (const middle of [["KeyD",100,null],["ShiftLeft",100,180,"control"],
        ["Backspace",100,180,"control"],["Space",100,180]]) {
        const d = analyze([["KeyF",0,250],middle,["KeyG",200,270]]);
        assert.equal(d.all.eligibleCount, 0);
        assert.deepEqual(d.pairs, {});
    }
});

test("incorrect presses and successful retries exclude every incident transition", () => {
    const d = analyze([["KeyF",0,130],["KeyD",100,260,"error"],["KeyG",200,350,"retry"],
        ["KeyF",300,420],["KeyG",400,450]]);
    assert.equal(d.all.eligibleCount, 1);
    assert.equal(d.sfo.maxOverlapMs, 20);
});

test("empty and singleton samples have unavailable rates and durations", () => {
    for (const rows of [[], [["KeyF",0,70]]]) {
        const d = analyze(rows);
        assert.equal(d.all.eligibleCount, 0);
        assert.equal(d.all.overlapPercent, null);
        assert.equal(d.all.intervalMs.meanMs, null);
        assert.equal(d.all.positiveOverlapMs.medianMs, null);
        assert.equal(d.all.maxOverlapMs, null);
    }
});
