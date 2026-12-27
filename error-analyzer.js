import { summarizeIntervals } from "./timing-statistics.js";

export function analyzeErrors(attempts, strokes) {
    const episodes = [];
    let open = null;
    let incorrectAttempts = 0;

    for (const attempt of attempts) {
        const { position, expected, timestampMs, attemptId } = attempt;
        // Never resolve a previous target with a press at a different position.
        if (open && (open.position !== position || open.expected !== expected)) open = null;
        if (attempt.correct) {
            if (open) {
                open.resolved = true;
                open.correctionAttemptId = attemptId;
                open.correctedAtMs = timestampMs;
                open.recoveryDurationMs = timestampMs - open.firstErrorMs;
                open.finalRetryDurationMs = timestampMs - open.lastErrorMs;
                open = null;
            }
            continue;
        }

        incorrectAttempts++;
        if (!open) {
            open = {
                episodeId: episodes.length + 1, position, expected,
                rejectedAttemptIds: [], rejectedCharacters: [],
                classification: "isolated", resolved: false,
                firstErrorMs: timestampMs, lastErrorMs: timestampMs,
                correctionAttemptId: null, correctedAtMs: null,
                recoveryDurationMs: null, finalRetryDurationMs: null
            };
            episodes.push(open);
        }
        open.rejectedAttemptIds.push(attemptId);
        open.rejectedCharacters.push(attempt.typed);
        open.lastErrorMs = timestampMs;
        if (open.rejectedAttemptIds.length > 1) open.classification = "cascade";
    }

    const resolved = episodes.filter(e => e.resolved);
    const cascadeCount = episodes.filter(e => e.classification === "cascade").length;
    return {
        incorrectAttempts,
        backspaceCount: strokes.filter(s => s.key === "Backspace").length,
        episodeCount: episodes.length,
        isolatedCount: episodes.length - cascadeCount,
        cascadeCount,
        resolvedEpisodeCount: resolved.length,
        unresolvedEpisodeCount: episodes.length - resolved.length,
        recovery: summarizeIntervals(resolved.map(e => e.recoveryDurationMs)),
        finalRetry: summarizeIntervals(resolved.map(e => e.finalRetryDurationMs)),
        episodes
    };
}
