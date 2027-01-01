import { createActivityResultFactory } from "./activity-result.js";
import { validateNaturalSession } from "./natural-export.js";
import { TypingEngine } from "./typing-engine.js";
import { KeystrokeRecorder } from "./keystroke-recorder.js";
import { analyzeErrors } from "./error-analyzer.js";
import { analyzeDiagnostics } from "./diagnostic-analyzer.js";
import { typingDefinition, typingSource, practiceContext, practiceTarget,
    checkTypingRelations } from "./measurement-profiles.js";

function check(ok, name) {
    if (!ok) throw new TypeError("Inconsistent typing recording: " + name);
}

// Compare the fields used for conversion, tolerating omitted undefined event
// attributes after JSON transport. Never copy the recording into the result.
function compare(actual, expected, path) {
    if (expected === null || typeof expected !== "object") {
        check(actual === expected, path);
        return;
    }
    check(actual && typeof actual === "object" && Array.isArray(actual) === Array.isArray(expected), path);
    if (Array.isArray(expected)) check(actual.length === expected.length, path);
    for (const key of Object.keys(expected)) compare(actual[key], expected[key], path + "." + key);
}

function strictValues(session, calibration) {
    const { metadata: m, events, strokes, attempts } = session;
    const { timing: t, results: r, status, quality, passage } = m;
    const end = t.recordingDurationMs;
    const complete = status === "completed";
    const legacy = !("strokes" in session) && !("attempts" in session);
    check(!["recordType", "edits", "completionAttempts", "buffer", "target", "sourceText"]
        .some(key => key in session) && !("natural" in m) &&
        m.typingMode === "strict" && m.interrupted === (status === "interrupted") &&
        Array.isArray(events) && events.length && events.length === session.eventCount &&
        Number.isFinite(end) && end >= 0 && (!legacy || !calibration), "Strict envelope");
    const engine = new TypingEngine(passage, { ignoreCase: m.capitalization === "ignored" });
    const recorder = new KeystrokeRecorder();
    recorder.start();
    let previous = 0;
    for (const [i, event] of events.entries()) {
        const { type, timestamp, key, code } = event;
        check(Number.isFinite(timestamp) && timestamp >= previous && timestamp <= end &&
            (i || timestamp === 0) && typeof key === "string" && key &&
            (code === undefined || typeof code === "string") &&
            (event.shift === undefined || typeof event.shift === "boolean") &&
            (event.repeat === undefined || event.repeat === false), "event");
        previous = timestamp;
        const position = engine.position, expected = passage[position];
        check(recorder.record({ ...event, shiftKey: event.shift }, position, expected, timestamp)
            !== undefined, "unmatched release");
        if (legacy) {
            check(!("strokeId" in event) && event.position === position &&
                event.expected === (expected ?? null), "legacy event");
        } else compare(event, recorder.events[i], "event");
        if (type === "keyup") continue;
        check(engine.state !== "complete" && (key.length === 1 || key === "Shift" ||
            (i && key === "Backspace")), "Strict keydown");
        if (key.length === 1) recorder.recordAttempt(engine.type(key, timestamp));
    }
    const replay = recorder.getSession();
    if (!legacy) {
        compare(strokes, replay.strokes, "strokes");
        compare(attempts, replay.attempts, "attempts");
    }
    const unmatched = replay.strokes.filter(s => s.upMs === null).length;
    compare(quality, { unmatchedKeydowns: unmatched, completeEventPairs: !unmatched,
        finishingTimedOut: m.reason === "release-timeout" }, "quality");
    check(complete === (engine.state === "complete"), "status");
    if (complete) {
        check(recorder.pendingCount ? typeof m.reason === "string" && m.reason :
            m.reason === null && previous === end, "finishing");
        // Strict v1 did not store the configured integer timeout.
        const tail = t.postTypingDurationMs;
        check(tail <= 10000 + 1e-6, "finishing limit");
        if (quality.finishingTimedOut) {
            check(tail >= 1 - 1e-6 && Math.abs(tail - Math.round(tail)) <= 1e-6 &&
                previous < end, "timeout boundary");
        }
    } else engine.interrupt(end);

    // Original engine used absolute monotonic instants. Replay subtracts
    // relative timestamps, which may differ by floating point cancellation.
    const typed = engine.startTime !== null;
    const duration = t.typingDurationMs;
    const close = (a, b) => Number.isFinite(a) && a >= 0 && Math.abs(a - b) <=
        8 * Number.EPSILON * end;
    check(typed ? t.preTypingDurationMs === engine.startTime &&
        close(duration, engine.typingDurationMs) && close(t.postTypingDurationMs, end - engine.endTime) :
        duration === null && t.preTypingDurationMs === null && t.postTypingDurationMs === null, "timing");
    compare(r, { correctAttempts: engine.correctAttempts, totalAttempts: engine.totalAttempts,
        elapsedSeconds: typed ? duration / 1000 : null,
        accuracy: typed ? engine.accuracy : null }, "Strict measurements");
    if (!duration) check(r.wpm === (typed ? 0 : null), "Strict speed fallback");
    const values = { recordingDurationMs: end, typingDurationMs: duration,
        targetCharacterCount: passage.length, totalAttempts: r.totalAttempts,
        correctAttempts: r.correctAttempts, accuracy: r.accuracy, wpm: duration ? r.wpm : null };
    if (calibration) {
        compare(m.errors, analyzeErrors(attempts, strokes), "errors");
        const diagnostics = analyzeDiagnostics(session);
        compare(m.diagnostics, diagnostics, "diagnostics");
        for (const key of ["sfo", "dfo"]) {
            const stats = m.diagnostics[key];
            values[key + "EligibleCount"] = stats.eligibleCount;
            values[key + "OverlapCount"] = stats.overlapCount;
            values[key + "OverlapPercent"] = stats.overlapPercent;
        }
    }
    return values;
}

function practice(session, item, natural) {
    const m = session.metadata;
    const context = practiceContext(item.id);
    const old = !natural && !("exerciseId" in m);
    check(m.passageId === item.id && (old ? !("exerciseType" in m) &&
        !("capitalization" in m) && !("punctuation" in m) && context !== "opening-benchmark" :
        m.exerciseId === item.id && m.exerciseType ===
        (context === "opening-benchmark" ? context : "literary")), "exercise identity");
    check(!["mode", "diagnostics", "runId", "corpusId", "corpusVersion", "presentationOrder",
        "group", "repetition", "seed", "order", "techniqueSource"].some(key => key in m) &&
        (m.category === undefined || m.category === item.category), "practice metadata");
    const conditions = { context, typingMode: m.typingMode, technique: m.technique ?? "unknown",
        capitalization: old ? "unknown" : m.capitalization,
        punctuation: old ? "unknown" : m.punctuation };
    check(old || (m.capitalization !== "unknown" && m.punctuation !== "unknown"), "settings");
    const target = practiceTarget(item, conditions);
    check(natural ? session.target === target && session.sourceText === (item.original ?? item.text) :
        m.passage === target, "source passage");
    return conditions;
}

function trial(m, item) {
    check(m.passage === item.text && m.exerciseId === item.id && m.typingMode === "strict" &&
        !("passageId" in m) && !("capitalization" in m) && !("punctuation" in m) &&
        (m.order === "sequential" ? m.seed === null : Number.isInteger(m.seed)), "trial exercise");
    return { typingMode: m.typingMode, group: m.group, technique: m.technique,
        techniqueSource: m.techniqueSource, repetition: m.repetition, order: m.order,
        seed: m.seed === null ? "none" : m.seed };
}

function convert(session) {
    const m = session.metadata;
    check(session.schemaVersion === 1 && m, "schema");
    check(["completed", "cancelled", "interrupted"].includes(m.status) && m.quality, "lifecycle");
    const natural = session.recordType === "natural-session";
    const calibration = m.mode === "calibration";
    check(!(natural && calibration), "mode");
    if (natural) validateNaturalSession(session);
    const profile = calibration ? "typing-calibration" : natural ? "typing-natural" : "typing-strict";
    const item = typingSource(m.exerciseId ?? m.passageId, calibration);
    const conditions = calibration ? trial(m, item) : practice(session, item, natural);
    const definition = typingDefinition(profile, conditions);
    const exercise = { id: item.id, version: m.exerciseVersion ?? null };
    if (calibration) {
        exercise.contentRef = { collectionId: m.corpusId, collectionVersion: m.corpusVersion };
    } else if (conditions.context !== "opening-benchmark") exercise.contentRef = { passageId: item.id };

    const values = natural ? Object.fromEntries(Object.keys(definition.metrics).map(key =>
        [key, Object.hasOwn(m.natural, key) ? m.natural[key] : m.timing[key]])) :
        strictValues(session, calibration);
    const complete = m.status === "completed";
    const missing = {};
    for (const [key, value] of Object.entries(values)) {
        if (value === null) missing[key] = !complete && definition.metrics[key].completionOnly ?
            "incomplete" : "unavailable";
    }
    const draft = {
        activity: { id: definition.activityId, version: null }, exercise,
        startedAt: m.startedAt ?? null, endedAt: m.endedAt ?? null,
        status: m.status, completionMethod: complete ? "measured" : null, conditions,
        source: { schemaVersion: session.schemaVersion, measurementVersion: m.measurementVersion ?? null },
        measurements: { profile, version: definition.version, values, missing }
    };
    if (!complete) draft.reason = m.reason;
    if (calibration) Object.assign(draft, { runId: m.runId, presentationOrder: m.presentationOrder });
    if (m.quality.unmatchedKeydowns) {
        draft.qualityFlags = ["missing-releases"];
        if (m.quality.finishingTimedOut) draft.qualityFlags.push("release-timeout");
    }
    checkTypingRelations(draft, definition);
    return { draft, definition };
}

export function createTypingResultFactory(options) {
    const finalize = createActivityResultFactory(options);
    return (attempt, session) => {
        const { draft, definition } = convert(session);
        return finalize(attempt, draft, definition);
    };
}
