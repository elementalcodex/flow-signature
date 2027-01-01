import {
    resultRecordType, resultSchemaVersion, validateActivityResult, validateDraftFields
} from "./activity-result-validator.js";

function freezeTree(value) {
    if (value !== null && typeof value === "object") {
        for (const child of Object.values(value)) freezeTree(child);
        Object.freeze(value);
    }
    return value;
}

// Rehydrate a complete result without allocating an identity or reading a clock.
export function snapshotActivityResult(result, definition) {
    validateActivityResult(result, definition);
    return freezeTree(structuredClone(result));
}

function equivalent(left, right) {
    if (left === right) return true;
    if (!left || !right || typeof left !== "object" || typeof right !== "object" ||
        Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length &&
        keys.every(key => Object.hasOwn(right, key) && equivalent(left[key], right[key]));
}

// Keep one factory for the producer's lifetime and one opaque object per attempt.
// Neither the token nor the definition is included in the portable snapshot.
export function createActivityResultFactory({
    newId = () => crypto.randomUUID(),
    now = () => new Date().toISOString()
} = {}) {
    const attempts = new WeakMap();
    const issued = new Set();
    let constructing = false;
    function construct(attempt, draft, definition) {
        if (!attempt || typeof attempt !== "object" || Array.isArray(attempt)) {
            throw new TypeError("Expected a stable attempt object");
        }
        validateDraftFields(draft);
        const previous = attempts.get(attempt);
        const resultId = previous?.resultId ?? newId();
        if (!previous && issued.has(resultId)) throw new Error("Duplicate resultId");
        const result = snapshotActivityResult({
            ...draft,
            recordType: resultRecordType,
            schemaVersion: resultSchemaVersion,
            resultId,
            recordedAt: previous?.recordedAt ?? now()
        }, definition);
        if (previous) {
            if (!equivalent(previous, result)) throw new Error("Conflicting result for finalized attempt");
            return previous;
        }
        attempts.set(attempt, result);
        issued.add(resultId);
        return result;
    }
    return function finalize(attempt, draft, definition) {
        if (constructing) throw new Error("Reentrant activity result construction");
        constructing = true;
        try {
            return construct(attempt, draft, definition);
        } finally {
            constructing = false;
        }
    };
}
