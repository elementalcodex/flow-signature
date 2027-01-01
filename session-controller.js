import { monotonicNow } from "./clock.js";
import { TypingEngine } from "./typing-engine.js";
import { EditHistory } from "./edit-history.js";
import { analyzeNaturalMeasurements } from "./natural-measurements.js";
import { naturalMeasurementVersion, validateNaturalSession } from "./natural-export.js";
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
    #onRecording;
    #utcNow;
    #attempt;
    #disposed = false;
    #history = null;
    #completionAttempts;
    #boundaries;

    constructor(passage, { clock = monotonicNow, finishingTimeoutMs = 1000,
        onFinalize = () => {}, onRecording, utcNow = () => new Date().toISOString() } = {}) {
        if (!Number.isInteger(finishingTimeoutMs) || finishingTimeoutMs < 1 ||
            finishingTimeoutMs > 10000) {
            throw new RangeError("finishingTimeoutMs must be 1–10000 ms");
        }
        this.#clock = clock;
        this.#timeout = finishingTimeoutMs;
        this.#onFinalize = onFinalize;
        this.#onRecording = onRecording;
        this.#utcNow = utcNow;
        this.#recorder = new KeystrokeRecorder({ clock });
        this.#prepare(passage);
    }

    #prepare(passage) {
        // Plain text remains the historical Strict Mode API.
        this.#history = passage.settings?.typingMode === "natural" ? new EditHistory(passage) : null;
        this.#completionAttempts = [];
        this.#boundaries = { firstInsertionMs: null, lastEffectiveEditMs: null, successfulEnterMs: null };
        const history = this.#history;
        // Keep mutation private so callers cannot bypass the recorder or finishing lock.
        this.engine = history ? Object.freeze({
            get passage() { return history.passage; },
            get buffer() { return history.buffer; },
            get position() { return history.position; },
            get expected() { return history.expected; },
            get matchesTarget() { return history.matchesTarget; }
        }) : new TypingEngine(passage.text ?? passage, {
            clock: this.#clock, ignoreCase: passage.settings?.capitalization === "ignored"
        });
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
        if (next === "recording") this.#attempt = {};
    }

    // A new exercise has its own engine. Keep the prior export until another recording ends.
    reset(passage) {
        if (!this.finalized || this.#disposed) return false;
        this.#prepare(passage);
        this.#recorder.reset();
        this.#state = "ready";
        return true;
    }

    keyDown(event, metadata = {}) {
        if (this.finalized || this.#state === "finishing" || event.type !== "keydown" || event.repeat ||
            event.ctrlKey || event.metaKey || event.altKey) return;
        if (this.#history) return this.#naturalDown(event, metadata);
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
        if (engine.state === "complete") this.#beginFinishing(now);
        return correct;
    }

    #naturalDown(event, metadata) {
        const history = this.#history;
        const recorder = this.#recorder;
        const key = event.key;
        if (typeof key !== "string" || (!/^[ -~]$/.test(key) &&
            !["Shift", "Backspace", "Enter"].includes(key))) return;
        if (this.#state === "ready") {
            if (key === "Enter") return;
            const context = { ...metadata, ...history.passage.settings };
            // Caller context must not supply analyses from an earlier strict session.
            delete context.errors;
            delete context.rhythm;
            delete context.results;
            recorder.start(context);
            this.#transition("recording");
        }
        const index = recorder.eventCount;
        const now = recorder.record(event, history.position, history.expected);
        const press = recorder.events[index];
        if (now === undefined || !press) return;
        if (key === "Enter") {
            const successful = history.matchesTarget;
            this.#completionAttempts.push({
                strokeId: press.strokeId, timestampMs: press.timestamp, successful
            });
            if (successful) {
                this.#boundaries.successfulEnterMs = press.timestamp;
                this.#beginFinishing(now);
            }
            return successful;
        }
        const edit = history.record(press);
        if (edit?.operation === "insert") {
            if (this.#state === "recording") this.#transition("typing");
            this.#boundaries.firstInsertionMs ??= edit.timestampMs;
        }
        if (edit && edit.operation !== "backspace-noop") {
            this.#boundaries.lastEffectiveEditMs = edit.timestampMs;
        }
        return edit?.operation === "insert" ? true : null;
    }

    #beginFinishing(now) {
        const engine = this.engine;
        this.#transition("finishing");
        this.#deadline = now + this.#timeout;
        // Capture this exercise so a stale callback cannot end a subsequent one.
        this.#timer = setTimeout(() => {
            if (this.engine === engine && this.#state === "finishing") {
                this.#finish("completed", "release-timeout", this.#deadline);
            }
        }, this.#timeout);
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
        let endedAt = null;
        if (this.#onRecording) {
            try {
                endedAt = this.#utcNow();
            } catch (error) {
                console.error("Terminal UTC unavailable", error);
            }
        }
        clearTimeout(this.#timer);
        this.#timer = this.#deadline = null;
        const engine = this.engine;
        const recorder = this.#recorder;
        recorder.stop(now);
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
            features
        });
        if (this.#history) {
            recorder.metadata.measurementVersion = naturalMeasurementVersion;
            recorder.metadata.finishingTimeoutMs = this.#timeout;
            recorder.metadata.timing = {
                recordingDurationMs: recorder.recordingDurationMs, ...this.#boundaries
            };
            const snapshot = recorder.getSession();
            snapshot.recordType = "natural-session";
            snapshot.sourceText = this.#history.passage.original ?? this.#history.passage.text;
            snapshot.attempts = this.#history.attempts;
            snapshot.edits = this.#history.edits;
            snapshot.completionAttempts = this.#completionAttempts.slice();
            snapshot.buffer = this.#history.buffer;
            snapshot.target = this.#history.passage.text;
            const { timing, natural } = analyzeNaturalMeasurements(snapshot);
            Object.assign(snapshot.metadata.timing, timing);
            snapshot.metadata.natural = natural;
            this.#publish(snapshot, endedAt);
            return;
        }
        if (status !== "completed") engine.interrupt(now);
        const typingDurationMs = engine.typingDurationMs;
        Object.assign(recorder.metadata, {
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
            }
        });
        const snapshot = recorder.getSession();
        const errors = analyzeErrors(snapshot.attempts, snapshot.strokes);
        snapshot.metadata.errors = errors;
        snapshot.metadata.rhythm = analyzeRhythm(snapshot.attempts, errors.episodes);
        this.#publish(snapshot, endedAt);
    }

    #publish(snapshot, endedAt) {
        this.#latest = snapshot;
        const recording = this.latest;
        // Capture survives disposal. Only the UI callback can reset or advance.
        try {
            this.#onRecording?.(recording, this.#attempt, endedAt);
        } catch (error) {
            console.error("Recording callback failed", error);
        }
        this.#onFinalize(recording);
    }

    exportLatest() {
        if (!this.#latest) return;
        if (this.#latest.recordType === "natural-session") validateNaturalSession(this.#latest);
        this.#recorder.exportJSON(this.#latest);
    }

    dispose() {
        this.#disposed = true;
        this.#onFinalize = () => {};
        this.cancel("disposed");
    }
}
