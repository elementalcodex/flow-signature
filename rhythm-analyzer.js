import { summarizeIntervals } from "./timing-statistics.js";

export function analyzeRhythm(attempts, episodes) {
    const retries = new Set(episodes.filter(e => e.resolved).map(e => e.correctionAttemptId));
    const intervals = [];
    let correctRun = 0;
    let cleanRun = 0;
    let longestCorrectSequence = attempts.length ? 0 : null;
    let longestCleanSequence = attempts.length ? 0 : null;

    // Walk the original stream. Filtering first would join presses across gaps.
    for (let i = 0; i < attempts.length; i++) {
        const current = attempts[i];
        const previous = attempts[i - 1];
        correctRun = current.correct ? correctRun + 1 : 0;
        longestCorrectSequence = Math.max(longestCorrectSequence, correctRun);

        if (!current.correct || retries.has(current.attemptId)) {
            cleanRun = 0;
            continue;
        }
        // Stroke IDs count all recorded presses, including Shift and Backspace.
        if (cleanRun && current.strokeId === previous.strokeId + 1 &&
            current.position === previous.position + 1) {
            intervals.push(current.timestampMs - previous.timestampMs);
            cleanRun++;
        } else {
            cleanRun = 1;
        }
        longestCleanSequence = Math.max(longestCleanSequence, cleanRun);
    }
    return {
        longestCorrectSequence,
        longestCleanSequence,
        excludedIntervalCount: Math.max(0, attempts.length - 1) - intervals.length,
        cleanRhythm: summarizeIntervals(intervals)
    };
}
