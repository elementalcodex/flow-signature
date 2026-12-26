
import { TypingEngine } from "./typing-engine.js";
import { KeystrokeRecorder } from "./keystroke-recorder.js";
import { KeystrokeAnalyzer } from "./keystroke-analyzer.js";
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
const recorder = new KeystrokeRecorder();

let currentPassage = null;
let passage = "";
let engine = null;

const pressedKeys = new Set();

let finishing = false;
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

    if (engine.state === "interrupted" && engine.typingDurationMs === null) {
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

// Start recording

function startSession() {

    recorder.start({

        passageId: currentPassage.id,
        passage: passage,

        author: currentPassage.author,
        work: currentPassage.work,
        category: currentPassage.category,

        technique: techniqueElement.value,
        typingMode: "strict",

        startedAt: new Date().toISOString()
    });

    techniqueElement.disabled = true;

    statusElement.textContent =
        "Session in progress...";
}

// Finish recording

function finishSession(interrupted = false, timestamp) {

    if (!recorder.active) return;
    recorder.stop(timestamp);
    if (interrupted) engine.interrupt(recorder.endTime);
    updateStats();

    const typingDurationMs = engine.typingDurationMs;
    recorder.metadata.timing = {
        recordingDurationMs: recorder.recordingDurationMs,
        typingDurationMs,
        preTypingDurationMs: typingDurationMs === null ? null : engine.startTime - recorder.startTime,
        postTypingDurationMs: typingDurationMs === null ? null : recorder.endTime - engine.endTime
    };

    const analyzer = new KeystrokeAnalyzer(
        recorder.getSession().events
    );

    const features = analyzer.analyze();

    console.table(features);

    recorder.metadata.results = {

        wpm: typingDurationMs === null ? null : engine.wpm,
        accuracy: typingDurationMs === null ? null : engine.accuracy,
        elapsedSeconds: typingDurationMs === null ? null : engine.elapsedSeconds,
        totalAttempts: engine.totalAttempts,
        correctAttempts: engine.correctAttempts
    };

    recorder.metadata.features = features;

    recorder.metadata.interrupted = interrupted;

    finishing = false;

    inputElement.readOnly = true;
    exportButton.disabled = false;

    if (interrupted) {

        statusElement.textContent =
            "Session interrupted. Export or continue to next passage.";

    } else {

        statusElement.textContent =
            "Session complete.";

        revealLiterature();

        console.log(
            `${recorder.eventCount} events recorded.`
        );
    }
}

// Handle key presses

inputElement.addEventListener("keydown", event => {

    if (
        !engine ||
        engine.state === "complete" ||
        inputElement.readOnly
    ) {
        return;
    }

    if (event.key === "Tab") {
        return;
    }

    if (event.ctrlKey || event.altKey || event.metaKey) {
        return;
    }

    event.preventDefault();

    if (event.repeat) {
        return;
    }

    const isCharacter = event.key.length === 1;
    const isBackspace = event.key === "Backspace";
    const isShift = event.key === "Shift";

    if (!isCharacter && !isBackspace && !isShift) {
        return;
    }

    if (!recorder.active) {

        if (!isCharacter && !isShift) {
            return;
        }

        startSession();
    }

    pressedKeys.add(event.code);

    const timestamp = recorder.record(
        event,
        engine.position,
        passage[engine.position]
    );

    let correct = null;

    if (isBackspace) {

        engine.backspace();

    } else if (isCharacter) {

        correct = engine.type(event.key, timestamp);
    }

    inputElement.value = engine.characters
        .map(character => character.typed)
        .join("");

    renderPassage();
    updateStats();

    if (correct === false) {

        showError();

        statusElement.textContent =
            "Incorrect key. Try again.";

    } else if (correct === true) {

        statusElement.textContent =
            "Session in progress...";
    }

    if (engine.state === "complete") {

        finishing = true;

        statusElement.textContent =
            "Waiting for final key release...";
    }
});

// Handle key releases

inputElement.addEventListener("keyup", event => {

    if (!recorder.active) {
        return;
    }

    if (!pressedKeys.has(event.code)) {
        return;
    }

    const timestamp = recorder.record(
        event,
        engine.position,
        passage[engine.position]
    );

    pressedKeys.delete(event.code);

    if (finishing && pressedKeys.size === 0) {

        finishSession(false, timestamp);
    }
});

// Handle loss of focus

inputElement.addEventListener("blur", () => {

    if (recorder.active) {

        finishSession(engine.state !== "complete");

        pressedKeys.clear();
    }
});

// Prevent pasted text

inputElement.addEventListener("paste", event => {

    event.preventDefault();
});

// Prevent dropped text

inputElement.addEventListener("drop", event => {

    event.preventDefault();
});

// Restart with a new literary passage

function restartSession() {

    clearTimeout(errorTimeout);

    hideLiterature();

    recorder.reset();

    currentPassage = selector.next();

    passage = currentPassage.text;

    engine = new TypingEngine(passage);

    pressedKeys.clear();

    finishing = false;

    inputElement.value = "";
    inputElement.readOnly = false;

    techniqueElement.disabled = false;
    exportButton.disabled = true;

    statusElement.textContent = "Ready to begin.";

    renderPassage();
    updateStats();

    inputElement.focus();
}

restartButton.addEventListener(
    "click",
    restartSession
);

// Export experimental data

exportButton.addEventListener("click", () => {

    recorder.exportJSON();
});

// Refresh statistics

setInterval(() => {

    if (
        engine &&
        engine.state === "running" &&
        recorder.active
    ) {

        updateStats();
    }

}, 100);

// Start application

initialize();
