import { validateActivityResult } from "./activity-result-validator.js";
import { techniques } from "./calibration-run.js";
import { openingBenchmark } from "./opening-benchmark.js";
import { createPracticePassage } from "./practice-text.js";
import passages from "./passages.json" with { type: "json" };
import corpus from "./calibration.json" with { type: "json" };

export const strictAdapterVersion = "strict-v1-adapter-1.0.0";
const count = { type: "count" };
const duration = { type: "durationMs" };
const nullable = type => ({ type, allowMissing: ["unavailable"] });
const officialSpeed = { ...nullable("number"), completionOnly: true };
const practice = {
    context: ["opening-benchmark", "ocean-benchmark", "literary"],
    technique: ["unknown", "touch", "hunt-peck", "hybrid"],
    capitalization: ["ignored", "required"],
    punctuation: ["omitted", "required"]
};
const strict = {
    recordingDurationMs: duration, typingDurationMs: nullable("durationMs"),
    targetCharacterCount: count, totalAttempts: count, correctAttempts: count,
    accuracy: nullable("percent"), wpm: nullable("number")
};
const overlap = Object.fromEntries(["sfo", "dfo"].flatMap(prefix => [
    [prefix + "EligibleCount", count], [prefix + "OverlapCount", count],
    [prefix + "OverlapPercent", nullable("percent")]
]));

function check(ok, field) {
    if (!ok) throw new TypeError("Invalid typing result: " + field);
}

// Bind open numeric conditions only after checking their domain. The common
// contract accepts enumerated categories, so no submitted definition is used.
function calibrationConditions(c) {
    check(Number.isInteger(c.repetition) && c.repetition >= 1 && c.repetition <= 100, "repetition");
    check(c.order === "sequential" ? c.seed === "none" :
        Number.isInteger(c.seed) && c.seed >= 0 && c.seed <= 0xffffffff, "seed");
    return {
        typingMode: ["strict"], technique: [...techniques], techniqueSource: ["instructed-or-self-reported"],
        group: ["A", "B", "C"], order: ["sequential", "randomized"],
        repetition: [c.repetition], seed: [c.seed]
    };
}

export function typingDefinition(profile, conditions) {
    return structuredClone(buildDefinition(profile, conditions));
}

function buildDefinition(profile, conditions) {
    const common = {
        profile, qualityFlags: ["missing-releases", "release-timeout"],
        reasons: {
            interrupted: ["focus-lost", "page-hidden", "settings-navigation"],
            cancelled: ["user-cancelled", "end-run", "next-exercise", "disposed"]
        }
    };
    switch (profile) {
    case "typing-natural":
        return { ...common, activityId: "typing-practice", version: "natural-1.0.0",
            conditions: { ...practice, typingMode: ["natural"] },
            metrics: {
                targetCharacterCount: count, characterInsertionCount: count,
                backspaceCount: count, effectiveDeletionCount: count, countedKeyPresses: count,
                extraKeyPresses: { ...count, completionOnly: true },
                keystrokeEfficiencyPercent: { type: "percent", completionOnly: true },
                grossProductionWpm: officialSpeed, netProductionWpm: officialSpeed,
                completionWpm: officialSpeed, recordingDurationMs: duration,
                productionDurationMs: nullable("durationMs"),
                completionDurationMs: { ...duration, completionOnly: true },
                reviewDurationMs: { ...duration, completionOnly: true }
            } };
    case "typing-strict":
        return { ...common, activityId: "typing-practice", version: strictAdapterVersion,
            conditions: { ...practice, typingMode: ["strict"],
                capitalization: [...practice.capitalization, "unknown"],
                punctuation: [...practice.punctuation, "unknown"] }, metrics: strict };
    case "typing-calibration":
        return { ...common, activityId: "typing-calibration", version: "1.0.1",
            conditions: calibrationConditions(conditions), metrics: { ...strict, ...overlap } };
    default:
        throw new TypeError("Unknown typing profile");
    }
}

function natural(v, complete) {
    const { targetCharacterCount: n, characterInsertionCount: c, backspaceCount: b,
        effectiveDeletionCount: d, productionDurationMs: p, completionDurationMs: t } = v;
    check(d <= b && d <= c && v.countedKeyPresses === c + b, "edits");
    check((p === null) === (c === 0) && (p === null || p <= v.recordingDurationMs), "production");
    if (c === 1 && !d) check(p === 0, "single insertion");
    if (!complete) return;
    check(c - d === n && v.extraKeyPresses === b + d &&
        v.keystrokeEfficiencyPercent === 100 * n / (c + b), "efficiency");
    check(t <= v.recordingDurationMs && Math.abs(t - (p + v.reviewDurationMs)) <=
        4 * Number.EPSILON * t, "completion");
    check(v.netProductionWpm === (p ? 12000 * n / p : null) &&
        v.grossProductionWpm === (p ? 12000 * c / p : null) &&
        v.completionWpm === (t ? 12000 * n / t : null), "Natural WPM");
}

function strictMath(v, complete, calibration) {
    const { correctAttempts: c, totalAttempts: a, typingDurationMs: t, targetCharacterCount: n } = v;
    check(c <= a && c <= n && complete === (c === n) && (t === null) === (a === 0) &&
        (t === null || t <= v.recordingDurationMs), "Strict attempts");
    check(v.accuracy === (a ? c / a * 100 : null) &&
        v.wpm === (t ? (c / 5) / (t / 1000 / 60) : null), "Strict results");
    if (!calibration) return;
    for (const key of ["sfo", "dfo"]) {
        const eligible = v[key + "EligibleCount"], overlaps = v[key + "OverlapCount"];
        check(overlaps <= eligible && v[key + "OverlapPercent"] ===
            (eligible ? 100 * overlaps / eligible : null), key);
    }
    check(v.sfoEligibleCount + v.dfoEligibleCount <= Math.max(0, c - 1), "eligible transitions");
}

export function typingSource(id, calibration) {
    const source = calibration ? corpus.exercises.find(x => x.id === id) :
        id === openingBenchmark.id ? openingBenchmark : passages.find(x => x.id === id);
    check(source, "exercise id");
    return structuredClone(source);
}

export function practiceTarget(item, { typingMode, capitalization, punctuation }) {
    if (capitalization === "unknown") return item.text;
    return createPracticePassage(item, { typingMode, capitalization, punctuation }).text;
}

export function practiceContext(id) {
    if (id === openingBenchmark.id) return "opening-benchmark";
    return id === "ocean-001" ? "ocean-benchmark" : "literary";
}

// Additional invariants for both a constructed draft and a parsed v1 result.
export function checkTypingRelations(result, definition) {
    const { exercise, status, source, conditions: c, measurements, qualityFlags: flags = [] } = result;
    const v = measurements.values;
    const calibration = definition.profile === "typing-calibration";
    const complete = status === "completed";
    const ref = exercise.contentRef;
    const item = typingSource(exercise.id, calibration);
    check(result.activity.version === null && exercise.version === (item.version ?? null) &&
        source?.schemaVersion === 1 && source.measurementVersion ===
        (definition.profile === "typing-strict" ? null : definition.version), "provenance");
    if (flags.includes("release-timeout")) {
        // SessionController allows timeouts starting at 1 ms. The difference
        // can include time before typing. Check only the minimum required gap.
        const elapsed = definition.profile === "typing-natural" ? v.completionDurationMs : v.typingDurationMs;
        const minimumMs = 1;
        const toleranceMs = 1e-6; // same clock subtraction allowance as recording validation
        check(complete && flags.includes("missing-releases") && Number.isFinite(elapsed) &&
            v.recordingDurationMs - elapsed >= minimumMs - toleranceMs, "timeout");
    }
    check(complete || result.reason, "termination");
    if (calibration) {
        check(result.runId && result.presentationOrder >= c.repetition && c.group === item.group &&
            ref?.collectionId === corpus.corpusId && ref.collectionVersion === corpus.corpusVersion &&
            Object.keys(ref).length === 2 && v.targetCharacterCount === item.text.length, "trial");
    } else {
        check(!("runId" in result) && !("presentationOrder" in result) &&
            c.context === practiceContext(item.id) && (item.id === openingBenchmark.id ? !ref :
                ref?.passageId === item.id && Object.keys(ref).length === 1), "practice context");
        const legacy = c.capitalization === "unknown";
        const eligible = definition.profile === "typing-strict" &&
            ["ocean-benchmark", "literary"].includes(c.context);
        check(legacy === (c.punctuation === "unknown") && (!legacy || eligible), "legacy settings");
        check(v.targetCharacterCount === practiceTarget(item, c).length, "target");
    }
    if (definition.profile === "typing-natural") natural(v, complete);
    else strictMath(v, complete, calibration);
}

export function validateTypingResult(result) {
    const definition = typingDefinition(result.measurements?.profile, result.conditions);
    validateActivityResult(result, definition);
    checkTypingRelations(result, definition);
    return true;
}
