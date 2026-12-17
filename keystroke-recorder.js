
export class KeystrokeRecorder {

    constructor() {
        this.reset();
    }

    reset() {
        this.events = [];
        this.startTime = null;
        this.active = false;
        this.metadata = {};
    }

    start(metadata = {}) {
        this.reset();
        this.metadata = { ...metadata };
        this.active = true;
    }

    record(event, position, expected) {

        if (!this.active) {
            return;
        }

        const now = performance.now();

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
    }

    stop() {
        this.active = false;
    }

    get eventCount() {
        return this.events.length;
    }

    getSession() {
        return {
            schemaVersion: 1,
            metadata: { ...this.metadata },
            eventCount: this.eventCount,
            events: [...this.events]
        };
    }

    exportJSON() {

        const session = this.getSession();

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
