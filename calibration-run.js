import { KeyboardGeometry } from "./keyboard-geometry.js";
import { SessionController } from "./session-controller.js";
import { analyzeDiagnostics, measurementVersion } from "./diagnostic-analyzer.js";

export const techniques = ["Conventional touch typing", "Deliberate alternative fingering", "Hunt-and-peck typing"];
export const groups = { A: "Same-finger movement", B: "Different-finger coordination", C: "Repetition and reversal" };
const code = key => key === ";" ? "Semicolon" : "Key" + key.toUpperCase();
const nonempty = value => typeof value === "string" && value.trim().length > 0;

export function validateCorpus(data) {
    if (data?.schemaVersion !== 1 || data.corpusId !== "flow-calibration-lab" ||
        !nonempty(data.corpusVersion) || !Array.isArray(data.exercises) || !data.exercises.length) {
        throw new Error("Invalid calibration corpus");
    }
    const ids = new Set();
    const geometry = new KeyboardGeometry();
    const exercises = data.exercises.map(e => {
        if (!e || ![e.id, e.title, e.objective, e.instructions, e.text].every(nonempty) ||
            !/^[ABC][1-9]\d*$/.test(e.id) || e.group !== e.id[0] || ids.has(e.id) ||
            !/^[a-z;]{2,}$/.test(e.text)) throw new Error("Invalid or duplicate exercise: " + e?.id);
        ids.add(e.id);
        const keys = new Set(e.text);
        if (Object.keys(e.assignments ?? {}).length !== keys.size ||
            [...keys].some(k => e.assignments[k] !== geometry.getKey(code(k)).finger)) {
            throw new Error("Invalid assignments: " + e.id);
        }
        const movements = {};
        let distance = 0;
        for (let i = 1; i < e.text.length; i++) {
            const move = geometry.describeTransition(code(e.text[i - 1]), code(e.text[i]));
            movements[move.relationship] = (movements[move.relationship] ?? 0) + 1;
            distance += move.distance;
        }
        return { ...e, characterCount: e.text.length, movements, meanDistance: distance / (e.text.length - 1) };
    });
    return { ...data, exercises };
}

export function planRun(corpus, { group = "", exerciseId = "", technique, repetitions = 1,
    order = "sequential", seed = null }) {
    const selected = corpus.exercises.filter(e => (!group || e.group === group) &&
        (!exerciseId || e.id === exerciseId));
    if (!selected.length || !techniques.includes(technique) || !Number.isInteger(repetitions) ||
        repetitions < 1 || repetitions > 100 || !["sequential", "randomized"].includes(order)) {
        throw new Error("Invalid experiment settings");
    }
    if (order === "sequential") seed = null;
    else {
        seed ??= crypto.getRandomValues(new Uint32Array(1))[0];
        if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Invalid seed");
    }
    let state = seed;
    const schedule = [];
    for (let repetition = 1; repetition <= repetitions; repetition++) {
        const block = [...selected];
        if (order === "randomized") {
            for (let i = block.length - 1; i > 0; i--) {
                state = (Math.imul(1664525, state) + 1013904223) >>> 0;
                const j = Math.floor(state / 2 ** 32 * (i + 1));
                [block[i], block[j]] = [block[j], block[i]];
            }
        }
        for (const e of block) schedule.push({ exerciseId: e.id, repetition });
    }
    return { corpusId: corpus.corpusId, corpusVersion: corpus.corpusVersion, measurementVersion,
        group, exerciseId, technique, repetitions, order, seed, schedule };
}

// Run bookkeeping only. All keyboard input, timing and finalization stay in SessionController.
export class CalibrationRun {
    constructor(corpus, settings) {
        this.runId = crypto.randomUUID();
        this.corpus = corpus;
        this.plan = planRun(corpus, settings);
        this.sessions = [];
        this.presentations = [];
        this.completed = 0;
    }

    get done() { return this.completed === this.plan.schedule.length; }

    present(onResult, options = {}) {
        if (this.done || (this.controller && !this.controller.finalized)) {
            throw new Error("Cannot advance this run");
        }
        const slot = this.plan.schedule[this.completed];
        const exercise = this.corpus.exercises.find(e => e.id === slot.exerciseId);
        const presentation = { ...slot, presentationOrder: this.presentations.length + 1 };
        this.presentations.push(presentation);
        const { corpusId, corpusVersion, technique, order, seed } = this.plan;
        const metadata = { runId: this.runId, mode: "calibration", typingMode: "strict", passage: exercise.text,
            ...presentation, group: exercise.group, corpusId, corpusVersion, measurementVersion,
            technique, order, seed, techniqueSource: "instructed-or-self-reported" };
        this.controller = new SessionController(exercise.text, {
            ...options,
            onRecording: (result, attempt, endedAt) => {
                result.metadata.diagnostics = analyzeDiagnostics(result);
                this.sessions.push(result);
                if (result.metadata.status === "completed") this.completed++;
                options.onRecording?.(result, attempt, endedAt);
            },
            onFinalize: onResult
        });
        return { exercise, metadata, controller: this.controller };
    }

    snapshot() {
        return structuredClone({ schemaVersion: 1, recordType: "calibration-run", runId: this.runId, plan: this.plan,
            presentations: this.presentations, completed: this.completed, done: this.done, sessions: this.sessions });
    }
}

export function compareConditions(sessions) {
    const buckets = new Map();
    for (const session of sessions) {
        const { status, exerciseId, technique } = session.metadata;
        if (status !== "completed") continue;
        const key = exerciseId + "/" + technique;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(session);
    }
    return [...buckets.values()].map(bucket => ({
        exerciseId: bucket[0].metadata.exerciseId, technique: bucket[0].metadata.technique,
        sessions: bucket.length, diagnostics: analyzeDiagnostics(...bucket)
    })).sort((a, b) => a.exerciseId.localeCompare(b.exerciseId));
}
