// Synthetic compatibility examples only. No production registry or scoring policy.
import { validateActivityResult } from "../../activity-result-validator.js";

const count = { type: "count" };
const percent = { type: "percent" };
const number = { type: "number" };
const duration = { type: "durationMs" };

function example(activityId, name, metrics, outcome, options = {}) {
    return { activityId, profile: "example-" + name, version: "0.4.0", metrics, outcome, ...options };
}

export const profiles = {
    circuit: example("logic-lab", "circuit", {
        componentCount: count,
        propagationDelayMs: { ...duration, completionOnly: true, allowMissing: ["unavailable"] }
    }, { objective: ["satisfied", "unsatisfied"] }, {
        reasons: { interrupted: ["session-ended"] }
    }),
    relations: example("semantic-signature", "relations", {
        responses: count, correctResponses: count, combinations: count
    }, undefined, { conditions: { relationship: ["synonym", "antonym"] } }),
    flight: example("river-braid", "flight", {
        distanceMeters: number, fuelRemainingLiters: number,
        gameScore: { ...number, completionOnly: true }
    }, { ending: ["landed", "crashed"] }, { reasons: { cancelled: ["player-exit"] } }),
    exploration: example("elemental-studio", "exploration", {}, { artifact: ["created"] }),
    pattern: example("elemental-studio", "pattern", { moves: count }, { reproduced: [true, false] }),
    prediction: example("ai-lab", "prediction", {
        predictionAccuracyPercent: percent, meanAbsoluteError: number
    }, { generalization: ["successful", "unsuccessful"] }),
    reading: example("codex-library", "reading", {
        readingDurationMs: { ...duration, allowMissing: ["unmeasured"] }
    }, { progress: ["passage-complete"] }),
    comprehension: example("codex-library", "comprehension", {
        questions: count, correctResponses: count
    }),
    clue: example("scavenger-hunts", "clue", { submissions: count }, { resolved: [true, false] }),
    avatar: example("avatar-forge", "avatar", {}, { action: ["created", "enhanced"] }),
    project: example("nanodegree-projects", "project", {}, {
        design: ["demonstrated", "needs-revision"],
        evaluation: ["demonstrated", "needs-revision"]
    })
};

// Expected profile is selected by the test scenario, independently of the payload.
// The common contract intentionally delegates cross-field domain rules.
export function validateExample(result, scenario) {
    if (scenario === "quest" || scenario === "acknowledgment") {
        validateActivityResult(result);
        const quest = scenario === "quest";
        if (result.activity.id !== (quest ? "honor-system-quests" : "codex-library") ||
            result.measurements !== null || (!quest && result.completionMethod !== "self-acknowledged")) {
            throw new TypeError("Unexpected manual context");
        }
        return true;
    }
    if (!Object.hasOwn(profiles, scenario)) throw new TypeError("Unknown fixture profile");
    validateActivityResult(result, profiles[scenario]);
    if (!result.measurements) throw new TypeError("Expected measured activity");
    const v = result.measurements.values;
    if (scenario === "reading" && !result.exercise.contentRef?.sequencePosition) {
        throw new TypeError("This example requires a position in a versioned work");
    }
    if (scenario === "clue" && result.measurements.outcome?.resolved && !v.submissions) {
        throw new TypeError("This example requires a submitted resolution");
    }
    if ((scenario === "relations" && v.correctResponses > v.responses) ||
        (scenario === "comprehension" && v.correctResponses > v.questions) ||
        (scenario === "flight" && (v.distanceMeters < 0 || v.fuelRemainingLiters < 0)) ||
        (scenario === "prediction" && v.meanAbsoluteError < 0)) {
        throw new TypeError("Inconsistent example values");
    }
    return true;
}
