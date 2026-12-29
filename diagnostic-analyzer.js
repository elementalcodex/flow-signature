import { KeyboardGeometry } from "./keyboard-geometry.js";
import { summarizeIntervals } from "./timing-statistics.js";

export const measurementVersion = "1.0.1";
const geometry = new KeyboardGeometry();

function summarize(rows) {
    const positive = rows.filter(r => r.overlap > 0).map(r => r.overlap);
    return {
        eligibleCount: rows.length,
        overlapCount: positive.length,
        overlapPercent: rows.length ? 100 * positive.length / rows.length : null,
        positiveOverlapMs: summarizeIntervals(positive),
        maxOverlapMs: rows.length ? rows.reduce((m, r) => Math.max(m, r.overlap), 0) : null,
        intervalMs: summarizeIntervals(rows.map(r => r.interval))
    };
}

function grouped(rows, label) {
    const groups = new Map();
    for (const row of rows) {
        const key = label(row);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    }
    return Object.fromEntries([...groups].map(([key, group]) => [key, summarize(group)]));
}

function transitions({ strokes, attempts, metadata }) {
    const retries = new Set(metadata.errors.episodes.map(e => e.correctionAttemptId));
    const byStroke = new Map(attempts.map(a => [a.strokeId, a]));
    const eligible = a => a?.correct && !retries.has(a.attemptId);
    const rows = [];
    // Inspect original neighbors only. Never compress gaps or join separate trials.
    for (let i = 1; i < strokes.length; i++) {
        const previous = strokes[i - 1], next = strokes[i];
        const a = byStroke.get(previous.strokeId), b = byStroke.get(next.strokeId);
        if (!eligible(a) || !eligible(b) || b.position !== a.position + 1 ||
            next.strokeId !== previous.strokeId + 1 ||
            !Number.isFinite(previous.downMs) || !Number.isFinite(next.downMs) ||
            !Number.isFinite(previous.upMs) || !Number.isFinite(next.upMs)) continue;
        const movement = geometry.describeTransition(previous.code, next.code);
        if (!movement) continue;
        rows.push({
            ...movement, fromCode: previous.code, toCode: next.code,
            interval: next.downMs - previous.downMs,
            overlap: Math.max(0,
                Math.min(previous.upMs, next.upMs) - Math.max(previous.downMs, next.downMs)
            )
        });
    }
    return rows;
}

export function analyzeDiagnostics(...sessions) {
    const rows = sessions.flatMap(transitions);
    const category = name => summarize(rows.filter(r => r.relationship === name));
    const pairs = grouped(rows, r => r.fromCode + " → " + r.toCode);
    for (const [name, stats] of Object.entries(pairs)) {
        const [from, to] = name.split(" → ");
        Object.assign(stats, geometry.describeTransition(from, to));
    }
    return {
        measurementVersion,
        all: summarize(rows),
        sfo: category("same-finger"),
        dfo: summarize(rows.filter(r => r.fromFinger !== r.toFinger)),
        sameHandDifferent: category("same-hand-different-fingers"),
        oppositeHands: category("opposite-hands"),
        repeated: category("same-key"),
        byFinger: grouped(rows, r => r.fromFinger),
        byFingerPair: grouped(rows, r => r.fromFinger + " → " + r.toFinger),
        pairs
    };
}
