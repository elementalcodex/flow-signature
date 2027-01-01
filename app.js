import { SessionController } from "./session-controller.js";
import { createPageResults } from "./page-results.js";
import { PassageSelector } from "./passage-selector.js";
import { openingBenchmark } from "./opening-benchmark.js";
import { beginnerSettings, createPracticePassage } from "./practice-text.js";

const byId = id => document.getElementById(id);
const mode = byId("mode");
const capitalization = byId("capitalization");
const punctuation = byId("punctuation");
const retry = byId("retry");
const settings = [mode, capitalization, punctuation];
const research = new URLSearchParams(globalThis.location?.search).get("research") === "1";
const reveal = byId("reveal-source");
const previous = byId("previous-performance");
const recordings = [];
const results = createPageResults();
export const { getActivityResults, getResultFailures, retryActivityResult } = results;
let continuous = false;

// Tab-local snapshots only. Return copies so inspection cannot change evidence.
export function getClassroomRecording(index = -1) {
    return structuredClone(recordings.at(index) ?? null);
}
let practice;
let natural;

// HTML elements

const passageElement = document.getElementById("passage");
const inputElement = document.getElementById("typing-input");
const techniqueElement = document.getElementById("technique");

const wpmElement = document.getElementById("wpm");
const accuracyElement = document.getElementById("accuracy");
const timeElement = document.getElementById("time");

const restartButton = document.getElementById("restart");
const exportButton = document.getElementById("export");
const statusElement = document.getElementById("status");
function feedback(message) {
    if (statusElement.textContent !== message) statusElement.textContent = message;
}

// Literary reveal elements

const literaryReveal = document.getElementById("literary-reveal");
const stage = byId("stage");
const typingPanel = byId("typing-panel");
const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
let transition = null;

// Only presentation waits. The incoming panel and its session are ready immediately.
function settle() {
    if (!transition) return;
    clearTimeout(transition.timer);
    transition = null;
    stage.className = "";
    restartButton.disabled = retry.disabled = false;
}

function showPanel(discovery, animate) {
    settle();
    typingPanel.inert = typingPanel.hidden = discovery;
    literaryReveal.inert = literaryReveal.hidden = !discovery;
    if (!animate || !reducedMotion || reducedMotion.matches) return;
    stage.className = discovery ? "discover" : "returning";
    restartButton.disabled = retry.disabled = true;
    const current = {};
    transition = current;
    current.timer = setTimeout(() => {
        if (transition === current) settle();
    }, discovery ? 1000 : 500);
}

const literaryHeading = document.getElementById("literary-heading");
const literaryAuthor = document.getElementById("literary-author");
const literaryOriginal = document.getElementById("literary-original");

const literaryContextSection =
    document.getElementById("literary-context-section");

const literaryContext =
    document.getElementById("literary-context");

const literarySource =
    document.getElementById("literary-source");

// Application objects

const selector = new PassageSelector();
const listeners = new AbortController();
const options = { signal: listeners.signal };
reducedMotion?.addEventListener("change", settle, options);
// A keyboard user can tab past the heading before the staggered fade finishes.
for (const control of [literarySource, byId("details"), exportButton, reveal]) {
    control.addEventListener("focusin", settle, options);
}
let session;
let refreshTimer;

let currentPassage = null;
let passage = "";
let engine = null;

let errorTimeout = null;

// Initialize application

async function initialize() {

    byId("research-controls").hidden = !research;
    byId("details").hidden = !research;
    exportButton.hidden = !research;
    byId("reveal-option").hidden = research;
    reveal.checked = true;
    previous.hidden = true;
    inputElement.readOnly = true;
    restartButton.disabled = true;
    retry.disabled = true;
    exportButton.disabled = true;

    statusElement.textContent =
        "Loading literary corpus...";

    try {

        await selector.load();
        if (listeners.signal.aborted) return;

        console.log(
            `${selector.total} literary passages loaded.`
        );

        restartButton.disabled = false;

        restartSession(openingBenchmark);
        retry.disabled = false;

    } catch (error) {

        console.error(error);

        statusElement.textContent =
            "Unable to initialize literary corpus.";
    }
}

// Display passage

function renderPassage() {

    passageElement.replaceChildren();
    const comparison = natural && practice.settings.capitalization === "ignored"
        ? engine.buffer.toLowerCase() : engine.buffer;
    let mismatch = false;

    for (let i = 0; i < passage.length; i++) {

        const span = document.createElement("span");

        span.textContent = passage[i];

        if (i < engine.position) {

            const differs = natural && comparison[i] !== passage[i];
            span.className = differs ? "different" : "correct";
            mismatch ||= differs;

        } else if (i === engine.position) {

            span.className = "current";
        }

        passageElement.appendChild(span);
    }
    return mismatch;
}

// Flash incorrect character

function showError() {

    clearTimeout(errorTimeout);

    const current =
        passageElement.querySelector(".current");

    if (!current) {
        return;
    }

    current.classList.add("incorrect");

    errorTimeout = setTimeout(() => {

        current.classList.remove("incorrect");

    }, 250);
}

// Reveal literary information

function revealLiterature() {

    const original = currentPassage.original || currentPassage.text;
    literaryHeading.textContent = currentPassage.work || "Literary passage";

    literaryAuthor.textContent =
        currentPassage.author || "Unknown author";

    literaryOriginal.textContent = original;

    // Optional literary context

    literaryContext.textContent =
        currentPassage.context || "";

    literaryContextSection.hidden =
        !currentPassage.context;

    // Optional source link

    literarySource.hidden = true;
    literarySource.removeAttribute("href");

    if (currentPassage.sourceUrl) {

        try {

            const url = new URL(currentPassage.sourceUrl);

            if (
                url.protocol === "https:" ||
                url.protocol === "http:"
            ) {

                literarySource.href = url.href;
                literarySource.hidden = false;
            }

        } catch (error) {

            console.warn("Invalid literary source URL.");
        }
    }

    const typingFocused = document.activeElement === inputElement;
    showPanel(true, true);
    if (typingFocused) literaryHeading.focus();
}

// Update statistics

function updateStats() {

    if (!engine || natural) {
        return;
    }

    if (session.finalized && engine.typingDurationMs === null) {
        wpmElement.textContent = accuracyElement.textContent = timeElement.textContent = "—";
        return;
    }

    wpmElement.textContent =
        engine.elapsedSeconds < 1
            ? "0"
            : Math.round(engine.wpm);

    accuracyElement.textContent =
        Math.round(engine.accuracy) + "%";

    timeElement.textContent =
        engine.elapsedSeconds.toFixed(1);
}

function recordingMetadata() {
    return {
        passageId: currentPassage.id,
        passage,
        author: currentPassage.author,
        work: currentPassage.work,
        category: currentPassage.category,
        technique: research ? techniqueElement.value : "unknown",
        ...practice.settings,
        exerciseId: currentPassage.id,
        exerciseType: currentPassage === openingBenchmark ? "opening-benchmark" : "literary",
        exerciseVersion: currentPassage.version ?? null,
        startedAt: new Date().toISOString()
    };
}

function displayResults({ natural: metrics, timing }) {
    const show = (id, value, suffix = "", decimals = 1) => {
        byId(id).textContent = Number.isFinite(value)
            ? value.toFixed(decimals) + suffix : "Unavailable";
    };
    show("net", metrics.netProductionWpm);
    show("efficiency", metrics.keystrokeEfficiencyPercent, "%");
    show("extra", metrics.extraKeyPresses, "", 0);
    show("backspaces", metrics.backspaceCount, "", 0);
    show("gross", metrics.grossProductionWpm);
    show("completion-speed", metrics.completionWpm);
    for (const name of ["production", "review", "completion"]) {
        const ms = timing[name + "DurationMs"];
        show(name, ms == null ? null : ms / 1000, " s", 2);
    }
    byId("natural-results").hidden = false;
}

function onRecording(recording, attempt, endedAt) {
    if (!research) recordings.push(recording);
    results.capture(recording, attempt, endedAt);
}

function onFinalize(result) {
    const { metadata } = result;
    clearInterval(refreshTimer);
    if (!research) {
        reveal.disabled = false;
        if (continuous && metadata.status === "completed") {
            const { netProductionWpm, keystrokeEfficiencyPercent } = metadata.natural;
            byId("previous-speed").textContent = netProductionWpm === null
                ? "WPM unavailable" : netProductionWpm.toFixed(1) + " WPM";
            byId("previous-efficiency").textContent = keystrokeEfficiencyPercent.toFixed(1) + "% efficiency";
            previous.hidden = false;
            restartButton.disabled = retry.disabled = false;
            restartSession(selector.next());
            byId("advance-announcement").textContent =
                `Previous passage. ${byId("previous-speed").textContent}. ` +
                `${byId("previous-efficiency").textContent}. Next passage. ${passage}`;
            return;
        }
        previous.hidden = true;
    }
    updateStats();
    if (natural && metadata.status !== "cancelled") displayResults(metadata);
    inputElement.readOnly = true;
    byId("instructions").textContent = metadata.status === "completed"
        ? "Try this exercise again or continue to a literary passage."
        : "Try again to start a fresh recording.";
    exportButton.disabled = false;
    exportButton.textContent = "Export session";
    if (metadata.status === "completed") {
        byId("navigation-hint").hidden = false;
        statusElement.textContent = metadata.quality.completeEventPairs
            ? "Session complete."
            : "Session complete. Some key releases were missing.";
        if (currentPassage !== openingBenchmark) revealLiterature();
    } else {
        statusElement.textContent = metadata.status === "cancelled"
            ? "Session cancelled."
            : research ? "Session interrupted. Export or continue to next passage."
                : "Session interrupted. Try again or continue to the next passage.";
    }
}

function syncBuffer() {
    if (!engine) return;
    const text = natural ? engine.buffer : engine.characters.map(character => character.typed).join("");
    if (inputElement.value !== text) inputElement.value = text;
    if (inputElement.selectionStart !== text.length || inputElement.selectionEnd !== text.length) {
        inputElement.setSelectionRange?.(text.length, text.length);
    }
    inputElement.scrollTop = inputElement.scrollHeight;
}

inputElement.addEventListener("keydown", event => {
    if (!session || inputElement.readOnly) return;
    if (event.key === "Tab") {
        // Shift starts physical recording before the browser reports reverse Tab.
        // Keep that partial evidence and unlock a fresh exercise on the same source.
        if (event.shiftKey && session.state === "recording") {
            event.preventDefault();
            session.interrupt("settings-navigation");
            restartSession(currentPassage, false);
            (research ? techniqueElement : reveal).focus();
        }
        return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) {
        if (/^(Arrow|Home|End|Page)/.test(event.key)) event.preventDefault();
        return;
    }
    event.preventDefault();
    if (event.isComposing) return;
    const starting = session.state === "ready";
    const correct = session.keyDown(event, starting ? recordingMetadata() : undefined);
    if (correct === undefined) return;

    if (starting) {
        settle();
        continuous = !research && !reveal.checked;
        reveal.disabled = true;
        for (const control of [...settings, techniqueElement]) control.disabled = true;
        exportButton.disabled = true;
        if (!natural) refreshTimer = setInterval(updateStats, 100);
    }
    syncBuffer();
    const mismatch = renderPassage();
    updateStats();
    if (session.state === "finishing") {
        if (continuous) restartButton.disabled = retry.disabled = true;
        statusElement.textContent = "Waiting for final key release...";
    } else if (natural) {
        if (event.key === "Enter") {
            feedback("The passage doesn't match yet. Check your text and try again.");
        } else if (engine.position > passage.length) {
            feedback("Your text extends past the target. Use Backspace to shorten it.");
        } else if (mismatch) {
            feedback("Underlined positions differ from your text.");
        } else {
            feedback(engine.matchesTarget ? "Text matches. Press Enter to finish." : "Keep typing.");
        }
    } else if (correct === false) {
        showError();
        statusElement.textContent = "Incorrect key. Try again.";
    } else if (correct === true || starting) {
        feedback("Session in progress...");
    }
}, options);

inputElement.addEventListener("keyup", event => session?.keyUp(event), options);
inputElement.addEventListener("blur", () => {
    if (continuous && session?.state === "finishing") return;
    session?.interrupt();
}, options);
for (const type of ["paste", "drop", "cut", "beforeinput", "dragover"]) {
    inputElement.addEventListener(type, event => event.preventDefault(), options);
}
inputElement.addEventListener("input", syncBuffer, options);
for (const type of ["select", "click"]) {
    inputElement.addEventListener(type, () => {
        if (!inputElement.readOnly) syncBuffer();
    }, options);
}

function restartSession(source, focus = true) {
    clearTimeout(errorTimeout);
    byId("advance-announcement").textContent = "";
    if (session) session.cancel("next-exercise");
    showPanel(false, literaryReveal.hidden === false);
    byId("details").open = false;
    byId("navigation-hint").hidden = true;
    currentPassage = source;
    practice = createPracticePassage(source, research ? {
        typingMode: mode.value, capitalization: capitalization.value, punctuation: punctuation.value
    } : beginnerSettings);
    natural = practice.settings.typingMode === "natural";
    passage = practice.text;
    if (session) session.reset(practice);
    else session = new SessionController(practice, { onRecording, onFinalize });
    engine = session.engine;

    inputElement.value = "";
    inputElement.readOnly = false;
    continuous = false;
    reveal.disabled = false;
    techniqueElement.disabled = false;
    for (const control of settings) control.disabled = false;
    byId("strict-stats").hidden = natural;
    byId("natural-results").hidden = true;
    byId("exercise-title").textContent = source === openingBenchmark ? "Opening ritual" : "Literary practice";
    byId("instructions").textContent = natural
        ? "Type the passage. Use Backspace to edit and Enter to finish."
        : "Type each character in order. The last correct key finishes the passage.";
    exportButton.disabled = !session.hasResult;
    exportButton.textContent = session.hasResult ? "Export previous session" : "Export session";
    statusElement.textContent = "Ready to begin.";
    renderPassage();
    updateStats();
    if (focus) inputElement.focus();
}

reveal.addEventListener("change", () => {
    if (!research && session?.state === "ready") inputElement.focus();
}, options);
for (const control of research ? settings : []) {
    control.addEventListener("change", () => {
        if (session?.state === "ready") restartSession(currentPassage, false);
    }, options);
}
retry.addEventListener("mousedown", event => event.preventDefault(), options);
function navigate(event, repeat) {
    if (transition || event?.detail > 1 || !session || session.state === "finishing") return;
    restartSession(repeat ? currentPassage : selector.next());
}
retry.addEventListener("click", event => navigate(event, true), options);
// Keep focus until click so Next passage cancels instead of triggering blur first.
restartButton.addEventListener("mousedown", event => event.preventDefault(), options);
restartButton.addEventListener("click", event => navigate(event, false), options);
exportButton.addEventListener("click", () => {
    try {
        session.exportLatest();
    } catch (error) {
        console.error(error);
        feedback("Session export failed. The recording is still available in this tab.");
    }
}, options);

globalThis.addEventListener?.("pagehide", event => {
    if (!continuous || session?.state !== "finishing") session?.interrupt("page-hidden");
    settle();
    if (event.persisted) return; // Cached pages resume with the same listeners.
    listeners.abort();
    clearTimeout(errorTimeout);
    clearInterval(refreshTimer);
    session?.dispose();
}, options);

initialize();
