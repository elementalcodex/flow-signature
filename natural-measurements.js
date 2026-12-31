import { replayEdits } from "./edit-history.js";
import { matchesPracticeText } from "./practice-text.js";

function check(condition, detail) {
    if (!condition) throw new RangeError(`Inconsistent Natural Mode evidence: ${detail}`);
}

function wpm(characters, durationMs) {
    return durationMs > 0 ? 12000 * characters / durationMs : null;
}

// Read only finalized evidence. Never use a live clock or cached results.
export function analyzeNaturalMeasurements(session) {
    const { metadata, edits, attempts, completionAttempts, target, buffer } = session;
    const { status, timing } = metadata;
    const { firstInsertionMs, lastEffectiveEditMs, successfulEnterMs, recordingDurationMs } = timing;
    const completed = status === "completed";
    check(completed || status === "interrupted" || status === "cancelled", "unfinished lifecycle");
    check(metadata.typingMode === "natural" && ["ignored", "required"].includes(metadata.capitalization),
        "exercise settings");
    check(typeof target === "string" && target.length > 0, "empty target");
    check(Number.isFinite(recordingDurationMs) && recordingDurationMs >= 0, "recording duration");
    check(replayEdits(edits) === buffer, "buffer differs from replay");

    const N = target.length;
    let C = 0;
    let B = 0;
    let D = 0;
    let first = null;
    let last = null;
    let previous = 0;
    for (const edit of edits) {
        const time = edit.timestampMs;
        check(Number.isFinite(time) && time >= previous && time <= recordingDurationMs, "edit time");
        previous = time;
        if (edit.operation === "insert") {
            first ??= time;
            C++;
        } else {
            B++;
            if (edit.operation === "backspace-noop") continue;
            D++;
        }
        last = time;
    }
    check(C === attempts.length && C - D === buffer.length, "insertion or deletion count");
    check(first === firstInsertionMs && last === lastEffectiveEditMs, "edit boundaries");

    previous = 0;
    let success = null;
    for (const request of completionAttempts) {
        const time = request.timestampMs;
        check(success === null && typeof request.successful === "boolean" &&
            Number.isFinite(time) && time >= previous && time <= recordingDurationMs, "completion attempt");
        previous = time;
        if (request.successful) success = time;
    }
    check(success === successfulEnterMs && completed === (success !== null), "completion status");

    const counted = C + B;
    const extra = completed ? counted - N : null;
    const production = first === null ? null : last - first;
    const completion = completed ? success - first : null;
    const review = completed ? success - last : null;
    if (completed) {
        check(C - D === N && extra === D + B, "completed counts");
        check(matchesPracticeText(buffer, { text: target, settings: metadata }), "target mismatch");
        check(first !== null && success >= last, "successful Enter before last edit");
        // Subtracting fractional millisecond timestamps can round differently.
        const tolerance = 4 * Number.EPSILON * completion;
        check(Math.abs(completion - (production + review)) <= tolerance, "duration sum");
    }

    return {
        timing: {
            recordingDurationMs,
            productionDurationMs: production,
            completionDurationMs: completion,
            reviewDurationMs: review
        },
        natural: {
            targetCharacterCount: N,
            characterInsertionCount: C,
            backspaceCount: B,
            effectiveDeletionCount: D,
            countedKeyPresses: counted,
            extraKeyPresses: extra,
            keystrokeEfficiencyPercent: completed ? 100 * N / counted : null,
            grossProductionWpm: completed ? wpm(C, production) : null,
            netProductionWpm: completed ? wpm(N, production) : null,
            completionWpm: completed ? wpm(N, completion) : null
        }
    };
}
