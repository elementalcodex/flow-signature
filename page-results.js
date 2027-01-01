import { createTypingResultFactory } from "./typing-activity-result.js";

// One producer per page. Slots preserve terminal order even across late retries.
export function createPageResults(options) {
    const make = createTypingResultFactory(options);
    const attempts = new WeakMap();
    const slots = [];

    function construct(slot) {
        if (slot.result || slot.busy) return slot.result;
        slot.busy = true;
        try {
            const { attempt, endedAt } = slot.pending;
            // Keep the controller snapshot if cloning itself fails. Otherwise
            // isolate any pending retry from later changes to research data.
            if (!slot.pending.isolated) {
                slot.pending.recording = structuredClone(slot.pending.recording);
                slot.pending.isolated = true;
            }
            const { recording } = slot.pending;
            // The terminal UTC observation belongs only to the adapter input.
            slot.result = make(attempt, {
                ...recording, metadata: { ...recording.metadata, endedAt }
            });
            delete slot.pending;
            delete slot.error;
            return slot.result;
        } catch (error) {
            slot.error = String(error?.message ?? error);
            console.error("Activity result pending retry", slot.index, slot.error);
            return null;
        } finally {
            slot.busy = false;
        }
    }

    function capture(recording, attempt, endedAt) {
        const previous = attempts.get(attempt);
        if (previous) return previous.result;
        const slot = { index: slots.length, result: null,
            pending: { recording, attempt, endedAt } };
        attempts.set(attempt, slot);
        slots.push(slot);
        return construct(slot);
    }

    function retryActivityResult(index) {
        if (!Number.isSafeInteger(index) || !slots[index]) throw new RangeError("Unknown result slot");
        return construct(slots[index]);
    }

    function getActivityResults() {
        return Object.freeze(slots.flatMap(slot => slot.result ? [slot.result] : []));
    }

    function getResultFailures() {
        return Object.freeze(slots.filter(slot => slot.pending).map(({ index, error }) =>
            Object.freeze({ index, error })));
    }

    return { capture, retryActivityResult, getActivityResults, getResultFailures };
}
