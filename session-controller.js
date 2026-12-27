import { monotonicNow } from "./clock.js";
import { TypingEngine } from "./typing-engine.js";
import { KeystrokeRecorder } from "./keystroke-recorder.js";
import { KeystrokeAnalyzer } from "./keystroke-analyzer.js";
import { analyzeErrors } from "./error-analyzer.js";
import { analyzeRhythm } from "./rhythm-analyzer.js";

const transitions = {
    ready: ["recording", "cancelled"],
    recording: ["typing", "interrupted", "cancelled"],
    typing: ["finishing", "interrupted", "cancelled"],
    finishing: ["completed"],
    completed: [],
    interrupted: [],
    cancelled: []
};

export class SessionController {
    #state = "ready";
    #latest = null;
    #timer = null;
    #deadline = null;
    #recorder;
    #clock;
    #timeout;
    #onFinalize;
    #disposed = false;

    constructor(passage, { clock = monotonicNow, finishingTimeoutMs = 1000,
        onFinalize = () => {} } = {}) {
        if (!Number.isInteger(finishingTimeoutMs) || finishingTimeoutMs < 1 ||
            finishingTimeoutMs > 10000) {
            throw new RangeError("finishingTimeoutMs must be 1–10000 ms");
        }
        this.#clock = clock;
        this.#timeout = finishingTimeoutMs;
        this.#onFinalize = onFinalize;
        this.#recorder = new KeystrokeRecorder({ clock });
        this.engine = new TypingEngine(passage, { clock });
    }

    get state() { return this.#state; }
    get latest() { return structuredClone(this.#latest); }
    get hasResult() { return this.#latest !== null; }
    get finalized() { return transitions[this.#state].length === 0; }

    #transition(next) {
        if (!transitions[this.#state].includes(next)) {
            throw new Error(`Invalid transition: ${this.#state} -> ${next}`);
        }
        this.#state = next;
    }

    // A new exercise has its own engine. Keep the prior export until another recording ends.
    reset(passage) {
        if (!this.finalized || this.#disposed) return false;
        this.engine = new TypingEngine(passage, { clock: this.#clock });
        this.#recorder.reset();
        this.#state = "ready";
        return true;
    }

    keyDown(event, metadata = {}) {
        if (this.finalized || this.#state === "finishing" || event.type !== "keydown" || event.repeat ||
            event.ctrlKey || event.metaKey || event.altKey) return;
        const character = event.key.length === 1;
        if (!character && event.key !== "Shift" && event.key !== "Backspace") return;
        if (this.#state === "ready") {
            if (event.key === "Backspace") return;
            this.#recorder.start(metadata);
            this.#transition("recording");
        }
        const engine = this.engine;
        const now = this.#recorder.record(event, engine.position, engine.passage[engine.position]);
        if (!character) {
            if (event.key === "Backspace") engine.backspace();
            return null;
        }
        if (this.#state === "recording") this.#transition("typing");
        const correct = engine.type(event.key, now);
        this.#recorder.recordAttempt(correct);
        if (engine.state === "complete") {
            this.#transition("finishing");
            this.#deadline = now + this.#timeout;
            // Capture this exercise so a stale callback cannot end a subsequent one.
            this.#timer = setTimeout(() => {
                if (this.engine === engine && this.#state === "finishing") {
                    this.#finish("completed", "release-timeout", this.#deadline);
                }
            }, this.#timeout);
        }
        return correct;
    }

    keyUp(event) {
        if (event.type !== "keyup" || !this.#recorder.pendingCount) return false;
        const now = this.#clock();
        // The browser may dispatch a late keyup before a throttled timer runs.
        if (this.#expired(now)) return false;
        if (this.#recorder.record(event, undefined, undefined, now) === undefined) return false;
        if (this.#state === "finishing" && !this.#recorder.pendingCount) {
            this.#finish("completed", null, now);
        }
        return true;
    }

    #expired(now) {
        if (this.#deadline === null || now < this.#deadline) return false;
        this.#finish("completed", "release-timeout", this.#deadline);
        return true;
    }

    interrupt(reason = "focus-lost") {
        if (this.#state === "ready" || this.finalized) return false;
        return this.#end("interrupted", reason);
    }

    cancel(reason = "user-cancelled") {
        if (this.finalized) return false;
        if (this.#state === "ready") {
            this.#transition("cancelled");
            return true;
        }
        return this.#end("cancelled", reason);
    }

    #end(status, reason) {
        const now = this.#clock();
        if (!this.#expired(now)) {
            this.#finish(this.#state === "finishing" ? "completed" : status, reason, now);
        }
        return true;
    }

    #finish(status, reason, now) {
        this.#transition(status);
        clearTimeout(this.#timer);
        this.#timer = this.#deadline = null;
        const engine = this.engine;
        const recorder = this.#recorder;
        recorder.stop(now);
        if (status !== "completed") engine.interrupt(now);

        const typingDurationMs = engine.typingDurationMs;
        const features = new KeystrokeAnalyzer(recorder.events).analyze();
        const presses = recorder.events.filter(e => e.type === "keydown").length;
        const unmatchedKeydowns = presses - features.keystrokeCount;
        Object.assign(recorder.metadata, {
            status, reason, interrupted: status === "interrupted",
            quality: {
                unmatchedKeydowns,
                completeEventPairs: unmatchedKeydowns === 0,
                finishingTimedOut: reason === "release-timeout"
            },
            timing: {
                recordingDurationMs: recorder.recordingDurationMs,
                typingDurationMs,
                preTypingDurationMs: typingDurationMs === null ? null : engine.startTime - recorder.startTime,
                postTypingDurationMs: typingDurationMs === null ? null : recorder.endTime - engine.endTime
            },
            results: {
                wpm: typingDurationMs === null ? null : engine.wpm,
                accuracy: typingDurationMs === null ? null : engine.accuracy,
                elapsedSeconds: typingDurationMs === null ? null : engine.elapsedSeconds,
                totalAttempts: engine.totalAttempts,
                correctAttempts: engine.correctAttempts
            },
            features
        });
        const snapshot = recorder.getSession();
        const errors = analyzeErrors(snapshot.attempts, snapshot.strokes);
        snapshot.metadata.errors = errors;
        snapshot.metadata.rhythm = analyzeRhythm(snapshot.attempts, errors.episodes);
        this.#latest = snapshot;
        this.#onFinalize(this.latest);
    }

    exportLatest() {
        if (this.#latest) this.#recorder.exportJSON(this.#latest);
    }

    dispose() {
        this.#disposed = true;
        this.#onFinalize = () => {};
        this.cancel("disposed");
    }
}
