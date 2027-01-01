import { CalibrationRun, compareConditions, groups, techniques, validateCorpus } from "./calibration-run.js";
import { createPageResults } from "./page-results.js";

const results = createPageResults();
export const { getActivityResults, getResultFailures, retryActivityResult } = results;

const $ = id => document.getElementById(id);
const input = $("typing-input");
const history = [];
let corpus, run, trial, timer;
const fingerNames = { LP: "Left pinky", LR: "Left ring", LM: "Left middle", LI: "Left index",
    RP: "Right pinky", RR: "Right ring", RM: "Right middle", RI: "Right index" };
const movementNames = { "same-finger": "same finger", "same-key": "repeated key",
    "opposite-hands": "opposite hands", "same-hand-different-fingers": "same hand, different fingers" };
const fmt = n => n == null ? "—" : n.toFixed(2);
const ratio = s => s.overlapCount + "/" + s.eligibleCount +
    (s.eligibleCount ? " · " + fmt(s.overlapPercent) + "%" : " · —");

function table(id, headers, rows) {
    const node = document.createElement("table");
    for (const [i, values] of [headers, ...rows].entries()) {
        const tr = node.insertRow();
        for (const value of values) {
            const cell = document.createElement(i ? "td" : "th");
            cell.textContent = value;
            tr.append(cell);
        }
    }
    $(id).replaceChildren(rows.length ? node : "No eligible transitions.");
}

function diagnosticTable(id, entries, pair = false) {
    table(id, ["Movement", "Overlap", "Press mean", "Press median", "Positive mean",
        "Positive median", "Max overlap", ...(pair ? ["Distance", "Mapping"] : [])],
        Object.entries(entries).map(([name, s]) => [name, ratio(s), fmt(s.intervalMs.meanMs),
            fmt(s.intervalMs.medianMs), fmt(s.positiveOverlapMs.meanMs),
            fmt(s.positiveOverlapMs.medianMs), fmt(s.maxOverlapMs),
            ...(pair ? [fmt(s.distance), s.fromFinger + " → " + s.toFinger +
                " · " + movementNames[s.relationship]] : [])]));
}

function review({ metadata: m }) {
    const d = m.diagnostics;
    $("review").hidden = false;
    $("evidence").textContent = m.results.correctAttempts + "/" + m.results.totalAttempts +
        " correct attempts · " + m.features.keystrokeCount + " complete strokes · " +
        m.quality.unmatchedKeydowns + " missing releases · clean CV " + fmt(m.rhythm.cleanRhythm.cv) +
        ". Times in ms. Distance in key units. — means unavailable.";
    diagnosticTable("movements", {
        "All eligible": d.all, "Same finger · SFO": d.sfo, "Different fingers · DFO": d.dfo,
        "DFO · same hand": d.sameHandDifferent, "DFO · opposite hands": d.oppositeHands,
        "Repeated key": d.repeated
    });
    diagnosticTable("pairs", d.pairs, true);
    diagnosticTable("startingFinger", d.byFinger);
    diagnosticTable("fingerPairs", d.byFingerPair);
    $("features").textContent = JSON.stringify({ results: m.results, timing: m.timing,
        quality: m.quality, features: m.features, rhythm: m.rhythm, errors: m.errors }, null, 2);
}

function selectSessions() {
    const selected = history[$("runs").value];
    $("sessions").replaceChildren(...selected.sessions.map(({ metadata: m }, i) =>
        new Option(m.presentationOrder + " · " + m.exerciseId + " · repetition " +
            m.repetition + " · " + m.status, i)));
    $("sessions").selectedIndex = selected.sessions.length - 1;
    $("exportSession").disabled = !selected.sessions.length;
}

function updateHistory() {
    $("history").hidden = false;
    $("runs").replaceChildren(...history.map((r, i) => new Option(
        "Run " + (i + 1) + " · " + r.plan.technique + " · " + r.completed + "/" + r.plan.schedule.length, i)));
    $("runs").selectedIndex = history.length - 1;
    selectSessions();
    const conditions = compareConditions(history.flatMap(r => r.sessions));
    table("comparison", ["Exercise", "Technique", "Sessions", "SFO", "DFO", "Repeated"],
        conditions.map(c => [c.exerciseId, c.technique, c.sessions,
            ratio(c.diagnostics.sfo), ratio(c.diagnostics.dfo), ratio(c.diagnostics.repeated)]));
}

function refreshStats() {
    const e = trial.controller.engine;
    $("stats").textContent = e.position + "/" + trial.exercise.characterCount + " characters · " +
        (e.typingDurationMs === null ? "Waiting for first character" :
            fmt(e.wpm) + " WPM · " + fmt(e.accuracy) + "% accuracy · " + fmt(e.elapsedSeconds) + " s");
}

function render(error = false) {
    const position = trial.controller.engine.position;
    $("passage").replaceChildren(...[...trial.exercise.text].map((key, i) => {
        const span = document.createElement("span");
        span.textContent = key;
        if (i < position) span.className = "correct";
        if (i === position) span.className = error ? "current incorrect" : "current";
        return span;
    }));
    input.value = trial.exercise.text.slice(0, position);
    refreshStats();
}

function finishRun() {
    $("settings").disabled = false;
    $("end").hidden = $("next").hidden = true;
    input.readOnly = true;
    updateHistory();
}

function finalized(session) {
    clearInterval(timer);
    input.readOnly = true;
    refreshStats();
    review(session);
    const completed = session.metadata.status === "completed";
    $("status").textContent = (run.done ? "Run complete." : completed ? "Exercise complete. Review before advancing." :
        "Incomplete trial retained. Retry this exercise to advance.") +
        (session.metadata.quality.completeEventPairs ? "" : " Some releases were missing.");
    if (run.done) return finishRun();
    $("next").hidden = false;
    $("next").textContent = completed ? "Next exercise" : "Retry exercise";
    updateHistory();
}

function present() {
    trial = run.present(finalized, { onRecording: results.capture });
    const { exercise: e, metadata: m } = trial;
    $("trial").hidden = $("end").hidden = false;
    $("next").hidden = $("review").hidden = true;
    $("progress").textContent = "Trial " + (run.completed + 1) + " / " + run.plan.schedule.length +
        " · Repetition " + m.repetition + " / " + run.plan.repetitions;
    $("condition").textContent = m.technique + " · " + m.order + (m.seed === null ? "" : " · Seed " + m.seed);
    $("title").textContent = e.id + " · " + e.title;
    $("instructions").textContent = e.objective + " " + e.instructions + " Use the selected technique.";
    $("fingers").replaceChildren(...Object.entries(e.assignments).map(([key, finger]) => {
        const tag = document.createElement("span");
        tag.textContent = key.toUpperCase() + " · " + fingerNames[finger];
        return tag;
    }));
    $("model").textContent = "Conventional reference · " + Object.entries(e.movements)
        .map(([key, n]) => n + " " + movementNames[key]).join(" · ") +
        " · " + fmt(e.meanDistance) + " mean key units";
    $("status").textContent = "Type the sequence. Completion is automatic.";
    input.readOnly = false;
    render();
    input.focus();
}

input.addEventListener("keydown", event => {
    if (event.key === "Tab" || event.ctrlKey || event.metaKey || event.altKey || input.readOnly) return;
    event.preventDefault();
    const controller = trial.controller;
    const ready = controller.state === "ready";
    const correct = controller.keyDown(event, ready ? { ...trial.metadata, startedAt: new Date().toISOString() } : undefined);
    if (correct === undefined) return;
    if (ready) timer = setInterval(refreshStats, 100);
    render(correct === false);
    $("status").textContent = controller.state === "finishing" ? "Waiting for releases…" :
        correct === false ? "Incorrect key. Try again." : "Recording…";
});
input.addEventListener("keyup", event => trial?.controller.keyUp(event));
input.addEventListener("blur", () => trial?.controller.interrupt());
for (const type of ["paste", "drop", "beforeinput"]) input.addEventListener(type, e => e.preventDefault());
window.addEventListener("pagehide", () => trial?.controller.interrupt("page-hidden"));

$("end").onmousedown = e => e.preventDefault();
$("end").onclick = () => {
    trial.controller.cancel("end-run");
    finishRun();
    $("status").textContent = "Run ended. Recorded sessions are available below.";
};
$("next").onclick = present;
$("start").onclick = () => {
    try {
        run = new CalibrationRun(corpus, {
            group: $("group").value, exerciseId: $("exercise").value,
            technique: $("technique").value, repetitions: $("repetitions").valueAsNumber,
            order: $("order").value, seed: $("seed").value === "" ? null : $("seed").valueAsNumber
        });
    } catch (error) {
        $("status").textContent = error.message + ". Use 1–100 repetitions and an optional 32-bit unsigned seed.";
        return;
    }
    history.push(run);
    $("settings").disabled = true;
    present();
};

function download(value, name) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "flow-lab-" + name + "-" + Date.now() + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("runs").onchange = selectSessions;
$("exportRun").onclick = () => download(history[$("runs").value].snapshot(), "run");
$("exportSession").onclick = () => download(history[$("runs").value].sessions[$("sessions").value], "session");
$("order").onchange = () => { $("seed").disabled = $("order").value !== "randomized"; };
function populateExercises() {
    const group = $("group").value;
    const choices = corpus.exercises.filter(e => !group || e.group === group);
    $("exercise").replaceChildren(new Option("All selected (" + choices.length + ")", ""),
        ...choices.map(e => new Option(e.id + " · " + e.title, e.id)));
}
$("group").onchange = populateExercises;

try {
    const response = await fetch("./calibration.json");
    if (!response.ok) throw new Error("Could not load calibration.json");
    corpus = validateCorpus(await response.json());
    for (const [id, name] of Object.entries(groups)) $("group").add(new Option(id + " · " + name, id));
    for (const name of techniques) $("technique").add(new Option(name, name));
    populateExercises();
    $("summary").textContent = "Corpus " + corpus.corpusVersion + " · " + corpus.exercises.length +
        " exercises · US QWERTY · Local session";
    $("settings").disabled = false;
} catch (error) {
    $("summary").textContent = error.message;
}
