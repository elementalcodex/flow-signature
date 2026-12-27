import test from "node:test";
import assert from "node:assert/strict";
import { SessionController } from "../session-controller.js";
import { analyzeErrors } from "../error-analyzer.js";
import { analyzeRhythm } from "../rhythm-analyzer.js";

// [press time in ms, logical key, omit release]. No wall-clock waits.
function analyze(text, rows, end = "interrupt") {
    let now = 0;
    const session = new SessionController(text, { clock: () => now });
    try {
        for (const [time, key, missing] of rows) {
            now = time;
            const code = key === " " ? "Space" : key.length === 1 ? "Key" + key.toUpperCase() : key;
            session.keyDown({ type: "keydown", key, code });
            if (!missing) session.keyUp({ type: "keyup", key, code });
        }
        if (!session.finalized) session[end]();
        return session.latest.metadata;
    } finally {
        session.dispose();
    }
}

const empty = { count: 0, meanMs: null, medianMs: null, sampleSDMs: null, cv: null };

test("error-free press sequence includes spaces and uses sample SD", () => {
    const { errors, rhythm } = analyze("ab c", [[0,"a"], [100,"b"], [400," "], [600,"c"]]);
    assert.equal(errors.incorrectAttempts, 0);
    assert.deepEqual(errors.episodes, []);
    assert.deepEqual(errors.recovery, empty);
    assert.deepEqual(rhythm, {
        longestCorrectSequence: 4, longestCleanSequence: 4, excludedIntervalCount: 0,
        cleanRhythm: { count: 3, meanMs: 200, medianMs: 200, sampleSDMs: 100, cv: 0.5 }
    });
});

test("isolated first-character error excludes the retry but starts a correct streak", () => {
    const { errors, rhythm } = analyze("abc", [[0,"x"], [80,"a"], [100,"b"], [160,"c"]]);
    assert.equal(errors.isolatedCount, 1);
    assert.equal(errors.episodes[0].classification, "isolated");
    assert.equal(errors.episodes[0].position, 0);
    assert.equal(errors.recovery.meanMs, 80);
    assert.deepEqual(errors.recovery, errors.finalRetry);
    assert.equal(rhythm.longestCorrectSequence, 3);
    assert.equal(rhythm.longestCleanSequence, 2);
    assert.deepEqual(rhythm.cleanRhythm, {
        count: 1, meanMs: 60, medianMs: 60, sampleSDMs: null, cv: null
    });
});

test("cascade preserves rejected keys and both durations across Backspace and Shift", () => {
    const { errors, rhythm } = analyze("af", [
        [0,"a"], [1000,"d"], [1100,"Backspace"], [1150,"Shift"], [1220,"g"], [1510,"f"]
    ]);
    assert.equal(errors.backspaceCount, 1);
    assert.equal(errors.incorrectAttempts, 2);
    assert.equal(errors.cascadeCount, 1);
    assert.deepEqual(errors.episodes, [{
        episodeId: 1, position: 1, expected: "f", classification: "cascade",
        rejectedCharacters: ["d", "g"], rejectedAttemptIds: [2, 3],
        firstErrorMs: 1000, lastErrorMs: 1220, resolved: true,
        correctionAttemptId: 4, correctedAtMs: 1510,
        recoveryDurationMs: 510, finalRetryDurationMs: 290
    }]);
    assert.deepEqual(rhythm.cleanRhythm, empty);
    assert.equal(rhythm.excludedIntervalCount, 3);
});

test("multiple episodes include unresolved last target only in counts", () => {
    const { errors } = analyze("abc", [
        [0,"x"], [100,"a"], [110,"x"], [210,"x"], [410,"b"], [500,"z"], [520,"z"]
    ]);
    assert.equal(errors.episodeCount, 3);
    assert.equal(errors.incorrectAttempts, 5);
    assert.equal(errors.isolatedCount, 1);
    assert.equal(errors.cascadeCount, 2);
    assert.equal(errors.resolvedEpisodeCount, 2);
    assert.equal(errors.unresolvedEpisodeCount, 1);
    assert.equal(errors.recovery.count, 2);
    assert.equal(errors.recovery.medianMs, 200);
    assert.equal(errors.finalRetry.meanMs, 150);
    const last = errors.episodes[2];
    assert.equal(last.resolved, false);
    for (const key of ["correctedAtMs", "correctionAttemptId", "recoveryDurationMs", "finalRetryDurationMs"]) {
        assert.equal(last[key], null);
    }
});

test("cancelled all-error recording measures zero correct characters with no recovery", () => {
    const { errors, rhythm } = analyze("a", [[0,"x"]], "cancel");
    assert.equal(errors.unresolvedEpisodeCount, 1);
    assert.equal(errors.isolatedCount, 1);
    assert.deepEqual(errors.recovery, empty);
    assert.deepEqual(errors.finalRetry, empty);
    assert.equal(rhythm.longestCorrectSequence, 0);
    assert.equal(rhythm.longestCleanSequence, 0);
});

test("Shift-only session has unavailable streaks and no intervals", () => {
    const { rhythm } = analyze("a", [[0,"Shift"]]);
    assert.equal(rhythm.longestCorrectSequence, null);
    assert.equal(rhythm.longestCleanSequence, null);
    assert.deepEqual(rhythm.cleanRhythm, empty);
});

test("Shift and Backspace break clean runs without breaking consecutive correct attempts", () => {
    const { rhythm, errors } = analyze("abcd", [
        [0,"a"], [10,"Shift"], [30,"b"], [50,"Backspace"], [100,"c"], [300,"d"]
    ]);
    assert.equal(errors.backspaceCount, 1);
    assert.equal(errors.episodeCount, 0);
    assert.equal(rhythm.longestCorrectSequence, 4);
    assert.equal(rhythm.longestCleanSequence, 2);
    assert.equal(rhythm.cleanRhythm.count, 1);
    assert.equal(rhythm.cleanRhythm.meanMs, 200);
    assert.equal(rhythm.excludedIntervalCount, 2);
});

test("excluded attempts and successful retry never bridge two clean runs", () => {
    const { rhythm } = analyze("abcde", [
        [0,"a"], [100,"b"], [120,"x"], [500,"c"], [550,"d"], [850,"e"]
    ]);
    assert.equal(rhythm.longestCorrectSequence, 3);
    assert.equal(rhythm.longestCleanSequence, 2);
    assert.equal(rhythm.excludedIntervalCount, 3);
    assert.equal(rhythm.cleanRhythm.count, 2);
    assert.equal(rhythm.cleanRhythm.meanMs, 200);
    assert.equal(rhythm.cleanRhythm.medianMs, 200);
    assert.equal(rhythm.cleanRhythm.sampleSDMs, Math.sqrt(20000));
});

test("a long pause remains in a correct run and affects the mean", () => {
    const { rhythm } = analyze("abcd", [[0,"a"], [100,"b"], [60100,"c"], [60200,"d"]]);
    assert.equal(rhythm.longestCleanSequence, 4);
    assert.equal(rhythm.cleanRhythm.count, 3);
    assert.equal(rhythm.cleanRhythm.meanMs, 60200 / 3);
    assert.equal(rhythm.cleanRhythm.medianMs, 100);
});

test("missing releases preserve press rhythm and recovery independent of complete pairs", () => {
    const { features, errors, rhythm, quality } = analyze("abcd", [
        [0,"x",true], [100,"a",true], [200,"b",true], [350,"c",true], [550,"d",true]
    ]);
    assert.equal(quality.unmatchedKeydowns, 5);
    assert.equal(features.keystrokeCount, 0);
    assert.equal(features.meanDwell, null);
    assert.equal(errors.recovery.meanMs, 100);
    assert.equal(rhythm.cleanRhythm.count, 2);
    assert.equal(rhythm.cleanRhythm.meanMs, 175);
});

test("measured zero recovery, singleton clean run and zero mean CV boundary", () => {
    const { errors, rhythm } = analyze("ab", [[0,"x"], [0,"a"], [0,"b"]]);
    assert.equal(errors.recovery.meanMs, 0);
    assert.equal(errors.finalRetry.count, 1);
    assert.equal(rhythm.longestCleanSequence, 1);
    assert.deepEqual(rhythm.cleanRhythm, empty);
    const zero = analyze("abc", [[0,"a"], [0,"b"], [0,"c"]]);
    assert.deepEqual(zero.rhythm.cleanRhythm, {
        count: 2, meanMs: 0, medianMs: 0, sampleSDMs: 0, cv: null
    });
    const constant = analyze("abc", [[0,"a"], [10,"b"], [20,"c"]]);
    assert.equal(constant.rhythm.cleanRhythm.cv, 0);
});

test("nonadjacent positions cannot create a clean transition or resolve another target", () => {
    const a = { position: 0, strokeId: 1, attemptId: 1, correct: true, timestampMs: 0, expected: "a" };
    const c = { position: 2, strokeId: 2, attemptId: 2, correct: true, timestampMs: 200, expected: "c" };
    assert.equal(analyzeRhythm([a, c], []).cleanRhythm.count, 0);
    const errors = analyzeErrors([{ ...a, typed: "x", correct: false }, c], []);
    assert.equal(errors.unresolvedEpisodeCount, 1);
});
