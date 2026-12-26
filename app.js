import { SessionController } from "./session-controller.js";
import { PassageSelector } from "./passage-selector.js";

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

// Literary reveal elements

const literaryReveal = document.getElementById("literary-reveal");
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
let session;
let refreshTimer;

let currentPassage = null;
let passage = "";
let engine = null;

let errorTimeout = null;

// Initialize application

async function initialize() {

    inputElement.readOnly = true;
    restartButton.disabled = true;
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

        restartSession();

    } catch (error) {

        console.error(error);

        statusElement.textContent =
            "Unable to initialize literary corpus.";
    }
}

// Display passage

function renderPassage() {

    passageElement.replaceChildren();

    for (let i = 0; i < passage.length; i++) {

        const span = document.createElement("span");

        span.textContent = passage[i];

        if (i < engine.position) {

            span.className = engine.characters[i].correct
                ? "correct"
                : "incorrect";

        } else if (i === engine.position) {

            span.className = "current";
        }

        passageElement.appendChild(span);
    }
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

    literaryHeading.textContent =
        currentPassage.work || "Literary passage";

    literaryAuthor.textContent =
        currentPassage.author || "Unknown author";

    literaryOriginal.textContent =
        currentPassage.original || currentPassage.text;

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

    literaryReveal.hidden = false;
}

// Hide literary information

function hideLiterature() {

    literaryReveal.hidden = true;

    literaryHeading.textContent = "";
    literaryAuthor.textContent = "";
    literaryOriginal.textContent = "";
    literaryContext.textContent = "";

    literaryContextSection.hidden = true;

    literarySource.hidden = true;
    literarySource.removeAttribute("href");
}

// Update statistics

function updateStats() {

    if (!engine) {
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
        technique: techniqueElement.value,
        typingMode: "strict",
        startedAt: new Date().toISOString()
    };
}

function onFinalize({ metadata }) {
    clearInterval(refreshTimer);
    updateStats();
    console.table(metadata.features);
    inputElement.readOnly = true;
    exportButton.disabled = false;
    exportButton.textContent = "Export session";
    if (metadata.status === "completed") {
        statusElement.textContent = metadata.quality.completeEventPairs
            ? "Session complete."
            : "Session complete. Some key releases were missing.";
        revealLiterature();
    } else {
        statusElement.textContent = metadata.status === "cancelled"
            ? "Session cancelled."
            : "Session interrupted. Export or continue to next passage.";
    }
}

inputElement.addEventListener("keydown", event => {
    if (!session || inputElement.readOnly || event.key === "Tab" ||
        event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    const starting = session.state === "ready";
    const correct = session.keyDown(event, starting ? recordingMetadata() : undefined);
    if (correct === undefined) return;

    if (starting) {
        techniqueElement.disabled = true;
        exportButton.disabled = true;
        statusElement.textContent = "Session in progress...";
        refreshTimer = setInterval(updateStats, 100);
    }
    inputElement.value = engine.characters.map(character => character.typed).join("");
    renderPassage();
    updateStats();
    if (session.state === "finishing") {
        statusElement.textContent = "Waiting for final key release...";
    } else if (correct === false) {
        showError();
        statusElement.textContent = "Incorrect key. Try again.";
    } else if (correct === true) {
        statusElement.textContent = "Session in progress...";
    }
}, options);

inputElement.addEventListener("keyup", event => session?.keyUp(event), options);
inputElement.addEventListener("blur", () => session?.interrupt(), options);
for (const type of ["paste", "drop"]) {
    inputElement.addEventListener(type, event => event.preventDefault(), options);
}

function restartSession() {
    clearTimeout(errorTimeout);
    if (session) session.cancel("next-exercise");
    hideLiterature();
    currentPassage = selector.next();
    passage = currentPassage.text;
    if (session) session.reset(passage);
    else session = new SessionController(passage, { onFinalize });
    engine = session.engine;

    inputElement.value = "";
    inputElement.readOnly = false;
    techniqueElement.disabled = false;
    exportButton.disabled = !session.hasResult;
    exportButton.textContent = session.hasResult ? "Export previous session" : "Export session";
    statusElement.textContent = "Ready to begin.";
    renderPassage();
    updateStats();
    inputElement.focus();
}

// Keep focus until click so Next passage cancels instead of triggering blur first.
restartButton.addEventListener("mousedown", event => event.preventDefault(), options);
restartButton.addEventListener("click", restartSession, options);
exportButton.addEventListener("click", () => session.exportLatest(), options);

globalThis.addEventListener?.("pagehide", event => {
    session?.interrupt("page-hidden");
    if (event.persisted) return; // Cached pages resume with the same listeners.
    listeners.abort();
    clearTimeout(errorTimeout);
    clearInterval(refreshTimer);
    session?.dispose();
}, options);

initialize();
