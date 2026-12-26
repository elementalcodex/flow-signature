
import { monotonicNow } from "./clock.js";

export class KeystrokeRecorder {

    constructor({ clock = monotonicNow } = {}) {
        this.clock = clock;
        this.reset();
    }

    reset() {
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

        if (!this.active) {
            return;
        }

        const now = timestamp ?? this.clock();

        if (this.startTime === null) {
            this.startTime = now;
        }

        this.events.push({
            type: event.type,
            key: event.key,
            code: event.code,
            timestamp: now - this.startTime,
            position: position,
            expected: expected ?? null,
            shift: event.shiftKey,
            repeat: event.repeat
        });
        // Share the absolute press/release instant with the typing engine.
        return now;
    }

    stop(timestamp) {
        if (!this.active) return;
        if (this.startTime !== null) {
            this.endTime = timestamp ?? this.clock();
        }
        this.active = false;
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
            events: this.events.map(event => ({ ...event }))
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
