import { validateTypingResult } from "./measurement-profiles.js";

function requirePolicy(ok) {
    if (!ok) throw new TypeError("Invalid retention policy input");
}

function identifiers(items) {
    requirePolicy(Array.isArray(items));
    const ids = new Set();
    for (const id of items) {
        requirePolicy(typeof id === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(id) &&
            !ids.has(id));
        ids.add(id);
    }
    return ids;
}

// Pure readiness audit. The future trusted plan is separate from processing
// receipts. This module accepts no raw evidence and has no release operation.
export function assessRetention(context, state = {}, plan = null) {
    requirePolicy(["classroom", "research", "calibration"].includes(context));
    const blockers = [];
    if (context !== "classroom") blockers.push("research-retention");
    if (state.evidenceValidated !== true) blockers.push("validation-required");
    const source = state.result;
    if (state.construction !== "succeeded" || !source) {
        blockers.push("result-required");
    } else {
        validateTypingResult(source);
        requirePolicy((context === "calibration") === (source.activity.id === "typing-calibration"));
    }

    if (!plan) {
        blockers.push("processing-plan-required");
    } else {
        const derivations = identifiers(plan.derivations);
        const handoffs = identifiers(plan.handoffs);
        const receipts = state.receipts;
        const bound = source && state.construction === "succeeded" &&
            receipts?.sourceResultId === source.resultId;
        if (!bound) blockers.push("source-confirmation-required");
        for (const [kind, required] of [["derivations", derivations], ["handoffs", handoffs]]) {
            const confirmed = identifiers(bound ? receipts[kind] ?? [] : []);
            for (const id of confirmed) requirePolicy(required.has(id));
            for (const id of required) {
                if (!confirmed.has(id)) blockers.push(kind + ":" + id);
            }
        }
    }
    // No approved extraction or disposal implementation exists.
    blockers.push("disposal-disabled");
    return Object.freeze({ context, retainEvidence: true, canRelease: false,
        blockers: Object.freeze(blockers) });
}
