import test from "node:test";
import assert from "node:assert/strict";
import data from "../calibration.json" with { type: "json" };
import { CalibrationRun, compareConditions, planRun, techniques, validateCorpus } from "../calibration-run.js";

const corpus = validateCorpus(data);
const technique = techniques[0];

test("versioned corpus has exact IDs, text and computed movement coverage", () => {
    const patterns = ["fg","jh","fr","ju","qz","p;","df","jk","fj","a;","asdf","jkl;","f","j","asdffdsa","jkl;;lkj"];
    const totals = {};
    assert.equal(corpus.exercises.length, 16);
    corpus.exercises.forEach((e, i) => {
        assert.equal(e.id, "ABC"[Math.floor(i / 6)] + (i % 6 + 1));
        assert.equal(e.text, patterns[i].repeat(16 / patterns[i].length));
        assert.equal(e.characterCount, 16);
        for (const [k, n] of Object.entries(e.movements)) totals[k] = (totals[k] ?? 0) + n;
    });
    assert.deepEqual(totals, { "same-finger":90, "same-key":36, "same-hand-different-fingers":84, "opposite-hands":30 });
    assert.equal(corpus.exercises[0].meanDistance, 1);
    assert.equal(corpus.exercises[12].meanDistance, 0);
});

test("invalid content, identifiers and conventional assignments are rejected", () => {
    for (const change of [{ id: "A2" }, { title: "" }, { text: "ff:" }, { group: "C" },
        { instructions: "" }, { objective: null }, { assignments: { f: "RP", g: "LI" } }]) {
        const copy = structuredClone(data);
        Object.assign(copy.exercises[0], change);
        assert.throws(() => validateCorpus(copy));
    }
    assert.throws(() => validateCorpus({ ...data, schemaVersion: 2 }));
});

test("select a single exercise, group or complete sequential run", () => {
    assert.equal(planRun(corpus, { technique }).schedule.length, 16);
    assert.equal(planRun(corpus, { technique, group: "B" }).schedule.length, 6);
    assert.deepEqual(planRun(corpus, { technique, exerciseId: "C4" }).schedule,
        [{ exerciseId: "C4", repetition: 1 }]);
    for (const invalid of [{ group: "A", exerciseId: "B1" }, { technique: "unknown" },
        { repetitions: 0 }, { repetitions: 1.5 }, { order: "randomized", seed: -1 }]) {
        assert.throws(() => planRun(corpus, { technique, ...invalid }));
    }
});

test("seeded shuffle is reproducible and each repetition contains every selected ID once", () => {
    const settings = { technique, repetitions: 2, group: "C", order: "randomized", seed: 42 };
    const plan = planRun(corpus, settings);
    assert.deepEqual(plan, planRun(corpus, settings));
    assert.deepEqual(plan.schedule.map(s => s.exerciseId), ["C3","C4","C1","C2","C3","C4","C2","C1"]);
    assert.deepEqual(plan.schedule.map(s => s.repetition), [1,1,1,1,2,2,2,2]);
});

function simulate(run, interrupt = false) {
    let now = 0;
    let result;
    const { controller, metadata, exercise } = run.present(session => { result = session; }, { clock: () => now });
    for (const key of exercise.text) {
        const code = key === ";" ? "Semicolon" : "Key" + key.toUpperCase();
        controller.keyDown({ type: "keydown", key, code }, metadata);
        now += 40;
        controller.keyUp({ type: "keyup", key, code });
        if (interrupt) { controller.interrupt(); break; }
        now += 60;
    }
    return result;
}

test("automatic completion waits for manual advancement, full JSON retains actual order and evidence", () => {
    const run = new CalibrationRun(corpus, { technique, order: "randomized", seed: 7 });
    simulate(run, true);
    assert.equal(run.completed, 0);
    const first = simulate(run);
    assert.equal(first.metadata.status, "completed");
    assert.equal(run.presentations.length, 2);
    assert.equal(run.presentations[0].exerciseId, run.presentations[1].exerciseId);
    for (let i = 1; i < 16; i++) simulate(run);
    assert.ok(run.done);
    assert.throws(() => run.present(() => {}));
    const exported = JSON.parse(JSON.stringify(run.snapshot()));
    assert.equal(exported.sessions.length, 17);
    assert.equal(exported.plan.seed, 7);
    assert.equal(exported.plan.measurementVersion, "1.0.1");
    exported.sessions.forEach((session, i) => {
        const m = session.metadata;
        assert.equal(m.runId, exported.runId);
        assert.equal(m.presentationOrder, i + 1);
        assert.equal(m.exerciseId, exported.presentations[i].exerciseId);
        assert.equal(m.corpusVersion, data.corpusVersion);
        assert.equal(m.measurementVersion, exported.plan.measurementVersion);
        assert.equal(m.measurementVersion, m.diagnostics.measurementVersion);
        assert.equal(session.schemaVersion, 1);
        assert.equal(session.events.length, i ? 32 : 2);
        assert.equal(session.strokes.length, i ? 16 : 1);
        assert.equal(session.attempts.length, i ? 16 : 1);
        assert.equal(m.diagnostics.all.eligibleCount, i ? 15 : 0);
    });
});

test("comparisons exclude interruptions, split techniques and never join session boundaries", () => {
    const one = new CalibrationRun(corpus, { technique, exerciseId: "A1", repetitions: 2 });
    const two = new CalibrationRun(corpus, { technique: techniques[1], exerciseId: "A1" });
    const rows = compareConditions([simulate(one, true), simulate(one), simulate(one), simulate(two)]);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].sessions, 2);
    assert.equal(rows[0].diagnostics.sfo.eligibleCount, 30);
    assert.equal(rows[1].diagnostics.sfo.eligibleCount, 15);
});
