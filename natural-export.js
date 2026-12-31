import { EditHistory } from "./edit-history.js";
import { KeystrokeRecorder } from "./keystroke-recorder.js";
import { KeystrokeAnalyzer } from "./keystroke-analyzer.js";
import { analyzeNaturalMeasurements } from "./natural-measurements.js";
import { createPracticePassage } from "./practice-text.js";
import { openingBenchmark } from "./opening-benchmark.js";

export const naturalMeasurementVersion = "natural-1.0.0";

function check(condition, path) {
    if (!condition) throw new RangeError(`Invalid Natural session: ${path}`);
}

// Compare numeric values without coercion or display rounding. Object key order
// is irrelevant. JSON omits undefined optional fields from synthetic key events.
function compare(actual, expected, path) {
    if (expected === null || typeof expected !== "object") {
        check(actual === expected && (typeof expected !== "number" || Number.isFinite(expected)), path);
        return;
    }
    check(actual && typeof actual === "object" && Array.isArray(actual) === Array.isArray(expected), path);
    if (Array.isArray(expected)) check(actual.length === expected.length, path);
    for (const key of Object.keys(expected)) {
        compare(actual[key], expected[key], `${path}.${key}`);
    }
    for (const key of Object.keys(actual)) check(Object.hasOwn(expected, key), `${path}.${key}`);
}

function validateExercise(session) {
    const { metadata: m, sourceText, target } = session;
    check(m.typingMode === "natural" && m.measurementVersion === naturalMeasurementVersion, "measurement version");
    check(["ignored", "required"].includes(m.capitalization) &&
        ["omitted", "required"].includes(m.punctuation), "settings");
    check(typeof sourceText === "string", "sourceText");
    const practice = createPracticePassage({ original: sourceText }, {
        typingMode: m.typingMode, capitalization: m.capitalization, punctuation: m.punctuation
    });
    check(practice.text === target && (m.passage === undefined || m.passage === target), "target");
    if (m.exerciseType !== undefined || m.exerciseId !== undefined || m.passageId !== undefined) {
        check(typeof m.exerciseId === "string" && m.exerciseId && m.exerciseId === m.passageId, "exercise identity");
        if (m.exerciseType === "opening-benchmark") {
            check(m.exerciseId === openingBenchmark.id && m.exerciseVersion === openingBenchmark.version &&
                sourceText === openingBenchmark.text, "opening benchmark");
        } else {
            check(m.exerciseType === "literary" && m.exerciseId !== openingBenchmark.id, "exercise type");
        }
    }
    for (const key of ["results", "errors", "rhythm"]) check(!Object.hasOwn(m, key), key);
    return practice;
}

// Rebuild physical and editing evidence from the event stream. Never write the
// reconstructed records into the supplied session, even when a field is missing.
export function validateNaturalSession(session) {
    check(session?.schemaVersion === 1 && session.recordType === "natural-session" &&
        session.metadata?.timing, "envelope");
    const { metadata: m, events } = session;
    const history = new EditHistory(validateExercise(session));
    const recorder = new KeystrokeRecorder();
    recorder.start();
    const requests = [];
    const end = m.timing.recordingDurationMs;
    check(Array.isArray(events) && events.length && events.length === session.eventCount, "eventCount");
    check(Number.isFinite(end) && end >= 0, "recordingDurationMs");
    let previous = 0;
    let success = null;
    for (const [i, event] of events.entries()) {
        const path = `events.${i}`;
        check(event && typeof event.key === "string" && event.key.length &&
            (event.code === undefined || typeof event.code === "string") &&
            (event.shift === undefined || typeof event.shift === "boolean") &&
            (event.repeat === undefined || event.repeat === false), path);
        const time = event.timestamp;
        check(Number.isFinite(time) && time >= previous && time <= end && (i || time === 0), path + ".timestamp");
        previous = time;
        // Release key labels may differ after Shift changes. The physical code
        // and pending press determine which stroke is released.
        const recorded = recorder.record({ ...event, shiftKey: event.shift },
            history.position, history.expected, time);
        check(recorded !== undefined, path + " unmatched or unsupported");
        compare(event, recorder.events[i], path);
        if (event.type === "keyup") continue;
        check(success === null, path + " press after completion");
        if (event.key === "Enter") {
            check(i > 0, "Enter cannot start recording");
            const successful = history.matchesTarget;
            requests.push({ strokeId: event.strokeId, timestampMs: time, successful });
            if (successful) success = time;
        } else if (event.key !== "Shift") {
            check(history.record(event), path + " unsupported key");
        }
    }

    const strokes = recorder.getSession().strokes;
    compare(session.strokes, strokes, "strokes");
    compare(session.attempts, history.attempts, "attempts");
    compare(session.edits, history.edits, "edits");
    compare(session.completionAttempts, requests, "completionAttempts");
    check(session.buffer === history.buffer, "buffer");
    check(["completed", "interrupted", "cancelled"].includes(m.status) &&
        m.interrupted === (m.status === "interrupted") &&
        (m.status === "completed") === (success !== null), "status");
    const missing = strokes.filter(stroke => stroke.upMs === null).length;
    const timedOut = m.reason === "release-timeout";
    check(Number.isInteger(m.finishingTimeoutMs) && m.finishingTimeoutMs >= 1 &&
        m.finishingTimeoutMs <= 10000, "finishingTimeoutMs");
    check(m.reason === null || typeof m.reason === "string", "reason");
    if (success !== null) {
        const tail = end - success;
        const tolerance = 1e-6; // relative clock subtraction can lose fractional milliseconds
        // The controller expires before processing releases at the deadline.
        // Only a timeout snapshot can end there without recording that event.
        check(previous - success < m.finishingTimeoutMs &&
            (timedOut || tail < m.finishingTimeoutMs), "finishing deadline");
        // Superseded presses remain unpaired but cannot delay finalization.
        check(recorder.pendingCount ? m.reason !== null : m.reason === null && end === previous,
            "release boundary");
        if (timedOut) check(Math.abs(tail - m.finishingTimeoutMs) <= tolerance, "timeout");
    } else {
        check(!timedOut && m.reason !== null, "incomplete reason");
    }
    compare(m.quality, {
        unmatchedKeydowns: missing, completeEventPairs: missing === 0, finishingTimedOut: timedOut
    }, "metadata.quality");
    compare(m.features, new KeystrokeAnalyzer(events).analyze(), "metadata.features");
    const { timing, natural } = analyzeNaturalMeasurements(session);
    compare(m.natural, natural, "metadata.natural");
    compare(m.timing, {
        ...timing, firstInsertionMs: history.attempts[0]?.timestampMs ?? null,
        lastEffectiveEditMs: session.edits.findLast(edit => edit.operation !== "backspace-noop")?.timestampMs ?? null,
        successfulEnterMs: success
    }, "metadata.timing");
    return true;
}
