
import { monotonicNow } from "./clock.js";

export class KeystrokeRecorder {
    #pending = new Map();
    #strokes = [];
    #attempts = [];

    constructor({ clock = monotonicNow } = {}) {
        this.clock = clock;
        this.reset();
    }

    reset() {
        this.#pending.clear();
        this.#strokes = [];
        this.#attempts = [];
        this.events = [];
        this.startTime = null;
        this.endTime = null;
        this.active = false;
        this.metadata = {};
    }

    start(metadata = {}) {
        this.reset();
        this.metadata = { ...metadata };
        this.active = true;
    }

    record(event, position, expected, timestamp) {

        if (!this.active || event.repeat) return;
        const down = event.type === "keydown";
        if (!down && event.type !== "keyup") return;

        const pending = this.#pending.get(event.code);
        if (!down) {
            if (!pending || !event.code || event.code === "Unidentified") return;
            // Compare browser event creation times only with each other. Delivery
            // can be delayed across exercises. Measurement uses the injected clock.
            if (Number.isFinite(event.timeStamp) && Number.isFinite(pending.sourceTime) &&
                event.timeStamp < pending.sourceTime) return;
        }

        const now = timestamp ?? this.clock();

        if (this.startTime === null) {
            this.startTime = now;
        }

        const relative = now - this.startTime;
        const stroke = down ? {
            strokeId: this.#strokes.length + 1,
            key: event.key,
            code: event.code,
            position,
            expected: expected ?? null,
            downMs: relative,
            upMs: null
        } : pending.stroke;
        if (down) {
            this.#strokes.push(stroke);
            // A fresh non-repeat press supersedes a lost release, leaving it unpaired.
            this.#pending.set(event.code, { stroke, sourceTime: event.timeStamp });
        } else {
            stroke.upMs = relative;
            this.#pending.delete(event.code);
        }

        this.events.push({
            strokeId: stroke.strokeId,
            type: event.type,
            key: event.key,
            code: event.code,
            timestamp: relative,
            position: stroke.position,
            expected: stroke.expected,
            shift: event.shiftKey,
            repeat: event.repeat
        });
        // Share the absolute press/release instant with the typing engine.
        return now;
    }

    recordAttempt(correct) {
        const press = this.events.at(-1);
        if (!this.active || press?.type !== "keydown" || press.key.length !== 1 ||
            typeof correct !== "boolean" || this.#attempts.at(-1)?.strokeId === press.strokeId) return;
        this.#attempts.push({
            attemptId: this.#attempts.length + 1,
            strokeId: press.strokeId,
            position: press.position,
            expected: press.expected,
            typed: press.key,
            code: press.code,
            timestampMs: press.timestamp,
            correct
        });
    }

    get pendingCount() {
        return this.#pending.size;
    }

    stop(timestamp) {
        if (!this.active) return;
        if (this.startTime !== null) {
            this.endTime = timestamp ?? this.clock();
        }
        this.active = false;
        this.#pending.clear();
    }

    get recordingDurationMs() {
        if (this.startTime === null) return null;
        return (this.endTime ?? this.clock()) - this.startTime;
    }

    get eventCount() {
        return this.events.length;
    }

    getSession() {
        return {
            schemaVersion: 1,
            metadata: structuredClone(this.metadata),
            eventCount: this.eventCount,
            events: this.events.map(event => ({ ...event })),
            strokes: this.#strokes.map(stroke => ({ ...stroke })),
            attempts: this.#attempts.map(attempt => ({ ...attempt }))
        };
    }

    exportJSON(session = this.getSession()) {

        const json = JSON.stringify(
            session,
            null,
            2
        );

        const blob = new Blob(
            [json],
            { type: "application/json" }
        );

        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");

        link.href = url;
        link.download = `flow-session-${Date.now()}.json`;

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
