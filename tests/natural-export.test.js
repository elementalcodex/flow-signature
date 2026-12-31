import test from "node:test";
import assert from "node:assert/strict";
import { SessionController } from "../session-controller.js";
import { createPracticePassage } from "../practice-text.js";
import { validateNaturalSession as validate } from "../natural-export.js";
import { KeystrokeRecorder } from "../keystroke-recorder.js";
import { openingBenchmark } from "../opening-benchmark.js";
import { CalibrationRun, techniques, validateCorpus } from "../calibration-run.js";
import calibration from "../calibration.json" with { type: "json" };

function fixture(original = "Ab!", settings = {}, metadata = {}) {
    let time = 31.5;
    const session = new SessionController(createPracticePassage({ original }, settings), {
        clock: () => time, finishingTimeoutMs: 100
    });
    const event = (type, key, code = key) => ({ type, key, code, repeat: false, shiftKey: key === "A" });
    const down = (key, code) => session.keyDown(event("keydown", key, code), metadata);
    const up = (key, code) => session.keyUp(event("keyup", key, code));
    function tap(key, code) {
        down(key, code);
        time += 1.25;
        up(key, code);
        time += 10;
    }
    return { session, down, up, tap, advance(ms) { time += ms; } };
}

function completed() {
    const { session, tap, down, up } = fixture();
    tap("Backspace");
    down("Shift", "ShiftLeft");
    down("A", "KeyA");
    up("Shift", "ShiftLeft");
    up("a", "KeyA");
    tap("Enter");
    tap("x", "KeyX");
    tap("Backspace");
    tap("b", "KeyB");
    tap("!", "Digit1");
    tap("Backspace");
    tap("Enter");
    return session;
}

const roundTrip = value => JSON.parse(JSON.stringify(value));

test("versioned Natural evidence validates before download and after JSON round trip", t => {
    const session = completed();
    const result = session.latest;
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.recordType, "natural-session");
    assert.equal(result.metadata.measurementVersion, "natural-1.0.0");
    assert.equal(result.sourceText, "Ab!");
    assert.equal(result.target, "ab");
    assert.equal(result.buffer, "Ab");
    assert.equal(validate(result), true);
    let saved;
    t.mock.method(KeystrokeRecorder.prototype, "exportJSON", value => { saved = roundTrip(value); });
    session.reset("strict");
    session.exportLatest();
    assert.deepEqual(saved, result);
    assert.equal(validate(saved), true);
    assert.deepEqual(result, session.latest);
});

for (const action of ["interrupt", "cancel"]) {
    test(`${action} preserves edits and missing releases without official results`, () => {
        const { session, down, tap } = fixture();
        tap("Backspace");
        down("a", "KeyA");
        tap("Enter");
        session[action]();
        const result = roundTrip(session.latest);
        assert.equal(validate(result), true);
        assert.equal(result.strokes[1].upMs, null);
        assert.equal(result.metadata.timing.productionDurationMs, 0);
        assert.equal(result.metadata.timing.completionDurationMs, null);
        assert.equal(result.metadata.natural.backspaceCount, 1);
        for (const field of ["netProductionWpm", "grossProductionWpm", "completionWpm",
            "keystrokeEfficiencyPercent", "extraKeyPresses"]) {
            assert.equal(result.metadata.natural[field], null);
            const bad = structuredClone(result);
            bad.metadata.natural[field] = 0;
            assert.throws(() => validate(bad), RangeError);
        }
    });
}

test("zero boundaries, repeated physical code with lost release and release timeout", () => {
    const { session, down, up, advance } = fixture("aa");
    down("a", "KeyA");
    down("a", "KeyA");
    up("a", "KeyA");
    down("Enter");
    advance(101);
    up("Enter");
    const result = roundTrip(session.latest);
    assert.equal(validate(result), true);
    assert.equal(result.metadata.quality.unmatchedKeydowns, 2);
    assert.equal(result.metadata.timing.completionDurationMs, 0);
    assert.equal(result.metadata.natural.completionWpm, null);
    assert.equal(result.metadata.natural.extraKeyPresses, 0);
    result.metadata.timing.recordingDurationMs--;
    assert.throws(() => validate(result), /timeout/);
});

test("superseded missing release contributes to quality without delaying normal completion", () => {
    const { session, down, up, tap } = fixture("aa");
    down("a", "KeyA");
    down("a", "KeyA");
    up("a", "KeyA");
    tap("Enter");
    const result = roundTrip(session.latest);
    assert.equal(result.metadata.reason, null);
    assert.equal(result.metadata.quality.unmatchedKeydowns, 1);
    assert.equal(result.strokes[0].upMs, null);
    assert.equal(validate(result), true);
    result.metadata.reason = "focus-lost";
    assert.throws(() => validate(result), /release boundary/);
});

test("a recorded release must precede the finishing deadline, even for a timeout", () => {
    for (const held of [false, true]) {
        const { session, down, up, advance } = fixture("a");
        down("a");
        if (!held) up("a");
        advance(0.25);
        down("Enter");
        advance(50);
        up("Enter");
        if (held) {
            advance(50);
            up("a");
        }
        const result = roundTrip(session.latest);
        assert.equal(validate(result), true);
        result.metadata.finishingTimeoutMs = 50;
        if (held) result.metadata.timing.recordingDurationMs = 50.25;
        assert.throws(() => validate(result), /finishing deadline/);
    }
});

test("inconsistent exercise metadata blocks download before serialization", t => {
    const { session, tap } = fixture("a", {}, { passage: "different" });
    tap("a");
    tap("Enter");
    const download = t.mock.method(KeystrokeRecorder.prototype, "exportJSON", () => {});
    assert.throws(() => session.exportLatest(), /target/);
    assert.equal(download.mock.callCount(), 0);
});

test("shift-only and completed-with-interrupted-release evidence are both valid", () => {
    const { session, down } = fixture("a");
    down("Shift");
    session.interrupt();
    assert.equal(validate(roundTrip(session.latest)), true);
    session.reset(createPracticePassage({ text: "a" }));
    down("a");
    down("Enter");
    session.interrupt();
    assert.equal(validate(roundTrip(session.latest)), true);
});

test("opening identity and required punctuation survive regeneration", () => {
    const { id, version, text } = openingBenchmark;
    const opening = fixture(text, {}, {
        exerciseType: "opening-benchmark", exerciseId: id, passageId: id, exerciseVersion: version
    });
    opening.tap("a");
    opening.session.cancel();
    const result = roundTrip(opening.session.latest);
    assert.equal(validate(result), true);
    result.metadata.exerciseVersion = "other";
    assert.throws(() => validate(result), /benchmark/);
    const literary = fixture("A!", { capitalization: "required", punctuation: "required" });
    for (const key of ["A", "!", "Enter"]) literary.tap(key);
    assert.equal(validate(roundTrip(literary.session.latest)), true);
});

const corruptions = {
    envelope: s => s.recordType = "calibration-run",
    version: s => s.metadata.measurementVersion = "1.0.1",
    mode: s => s.metadata.typingMode = "strict",
    capitalization: s => s.metadata.capitalization = "required",
    punctuation: s => s.metadata.punctuation = "required",
    target: s => s.target = "aB",
    status: s => s.metadata.status = "cancelled",
    interruption: s => s.metadata.interrupted = true,
    count: s => s.eventCount--,
    repeat: s => s.events[0].repeat = true,
    origin: s => s.events[0].timestamp++,
    release: s => s.events[1].strokeId++,
    physicalCode: s => s.events[1].code = "Other",
    pressContext: s => s.events[0].expected = null,
    stroke: s => s.strokes[0].upMs = null,
    missingStroke: s => s.strokes.pop(),
    attemptLink: s => s.attempts[0].strokeId++,
    attemptId: s => s.attempts[1].attemptId++,
    attemptTime: s => s.attempts[1].timestampMs++,
    attemptCode: s => s.attempts[1].code = "KeyA",
    attemptCase: s => s.attempts[0].typed = "a",
    acceptance: s => s.attempts[0].accepted = false,
    positionalMatch: s => s.attempts[1].matchesTargetAtPosition = true,
    overflow: s => s.attempts.at(-1).expected = "!",
    insertion: s => s.edits[1].attemptId++,
    deletion: s => s.edits.at(-1).removedAttemptId--,
    noOp: s => s.edits[0].removedCharacter = "x",
    buffer: s => s.buffer = "ab",
    failedEnter: s => s.completionAttempts[0].successful = true,
    successfulEnter: s => s.completionAttempts.pop(),
    enterLink: s => s.completionAttempts[1].strokeId--,
    timing: s => s.metadata.timing.lastEffectiveEditMs++,
    duration: s => s.metadata.timing.reviewDurationMs++,
    recording: s => s.metadata.timing.recordingDurationMs++,
    quality: s => s.metadata.quality.completeEventPairs = false,
    physicalFeature: s => s.metadata.features.meanDwell = null,
    speed: s => s.metadata.natural.netProductionWpm++,
    efficiency: s => s.metadata.natural.keystrokeEfficiencyPercent = 100,
    nullCount: s => s.metadata.natural.extraKeyPresses = null
};
for (const [name, corrupt] of Object.entries(corruptions)) {
    test(`reject corrupted Natural evidence: ${name}`, () => {
        const bad = roundTrip(completed().latest);
        corrupt(bad);
        const before = structuredClone(bad);
        assert.throws(() => validate(bad), RangeError);
        assert.deepEqual(bad, before);
    });
}

test("Strict v1 and calibration 1.0.1 retain their historical contracts", () => {
    const strict = new SessionController("a");
    strict.keyDown({ type: "keydown", key: "a", code: "KeyA" });
    strict.keyUp({ type: "keyup", key: "a", code: "KeyA" });
    const result = roundTrip(strict.latest);
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.attempts[0].correct, true);
    assert.equal(result.metadata.measurementVersion, undefined);
    assert.equal(result.recordType, undefined);
    assert.throws(() => validate(result), RangeError);
    const run = new CalibrationRun(validateCorpus(calibration), { technique: techniques[0] });
    const snapshot = roundTrip(run.snapshot());
    assert.equal(snapshot.recordType, "calibration-run");
    assert.equal(snapshot.schemaVersion, 1);
    assert.equal(snapshot.plan.measurementVersion, "1.0.1");
    assert.throws(() => validate(snapshot), RangeError);
});
