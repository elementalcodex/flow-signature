import test from "node:test";
import assert from "node:assert/strict";
import { NaturalTypingEngine } from "../natural-typing-engine.js";
import { createPracticePassage } from "../practice-text.js";

function insert(engine, text) {
    for (const character of text) assert.equal(engine.type(character), true);
}

test("mismatches advance the buffer and allow further insertions past the target", () => {
    const engine = new NaturalTypingEngine({ text: "water" });
    assert.equal(engine.position, 0);
    assert.equal(engine.expected, "w");
    insert(engine, "wxz");
    assert.equal(engine.expected, "e");
    insert(engine, "er");
    assert.equal(engine.matchesTarget, false);
    insert(engine, "!2");
    assert.equal(engine.buffer, "wxzer!2");
    assert.equal(engine.position, 7);
    assert.equal(engine.expected, null);
    assert.equal(engine.matchesTarget, false);
});

test("an exact match stays editable through overflow, deletion and retyping", () => {
    const engine = new NaturalTypingEngine({ text: "ab" });
    insert(engine, "ab");
    assert.equal(engine.matchesTarget, true);
    assert.equal(engine.expected, null);
    insert(engine, " ");
    assert.equal(engine.matchesTarget, false);
    assert.equal(engine.backspace(), " ");
    assert.equal(engine.matchesTarget, true);
    assert.equal(engine.backspace(), "b");
    assert.equal(engine.expected, "b");
    assert.equal(engine.matchesTarget, false);
    insert(engine, "b");
    assert.equal(engine.matchesTarget, true);
});

test("multiple Backspaces remove only the suffix, including correct characters", () => {
    const engine = new NaturalTypingEngine({ text: "water" });
    insert(engine, "waxe");
    assert.equal(engine.backspace(), "e");
    assert.equal(engine.backspace(), "x");
    assert.equal(engine.buffer, "wa");
    assert.equal(engine.expected, "t");
    insert(engine, "ter");
    assert.equal(engine.matchesTarget, true);
});

test("empty Backspaces are distinguishable from effective deletions", () => {
    const engine = new NaturalTypingEngine({ text: "a" });
    assert.equal(engine.backspace(), null);
    insert(engine, "A");
    assert.equal(engine.backspace(), "A");
    assert.equal(engine.backspace(), null);
    assert.equal(engine.buffer, "");
    assert.equal(engine.position, 0);
    assert.equal(engine.matchesTarget, false);
    insert(engine, "a");
    assert.equal(engine.matchesTarget, true);
});

test("beginner comparison preserves entered case, spaces, punctuation and digits", () => {
    const engine = new NaturalTypingEngine({ original: "Go, 2!" });
    insert(engine, "GO  2");
    assert.equal(engine.matchesTarget, false);
    engine.backspace();
    engine.backspace();
    insert(engine, "2!");
    assert.equal(engine.matchesTarget, false);
    engine.backspace();
    assert.equal(engine.matchesTarget, true);
    assert.equal(engine.buffer, "GO 2");
});

test("generated practice retains required capitalization and punctuation", () => {
    const practice = createPracticePassage({ original: "Hi!" },
        { capitalization: "required", punctuation: "required" });
    const engine = new NaturalTypingEngine(practice);
    insert(engine, "hi!");
    assert.equal(engine.matchesTarget, false);
    while (engine.position) engine.backspace();
    insert(engine, "Hi");
    assert.equal(engine.matchesTarget, false);
    insert(engine, "!");
    assert.equal(engine.matchesTarget, true);
});

test("punctuation can be required independently of case", () => {
    const engine = new NaturalTypingEngine({ text: "Yes?" }, { punctuation: "required" });
    insert(engine, "YES!");
    assert.equal(engine.matchesTarget, false);
    engine.backspace();
    insert(engine, "?");
    assert.equal(engine.matchesTarget, true);
});

test("case can be required independently of punctuation", () => {
    const engine = new NaturalTypingEngine({ text: "A!" }, { capitalization: "required" });
    insert(engine, "a");
    assert.equal(engine.matchesTarget, false);
    engine.backspace();
    insert(engine, "A");
    assert.equal(engine.matchesTarget, true);
});

test("controls, multi-character input and unsupported values never insert text", () => {
    const engine = new NaturalTypingEngine({ text: "a" });
    insert(engine, "a");
    for (const value of ["", "Enter", "Shift", "Backspace", "ab", "\n", "\t", "é", null, 2]) {
        assert.equal(engine.type(value), false);
        assert.equal(engine.buffer, "a");
        assert.equal(engine.matchesTarget, true);
    }
});

test("engines isolate their buffers and snapshot source and settings", () => {
    const source = { text: "A" };
    const options = { capitalization: "required" };
    const first = new NaturalTypingEngine(source, options);
    const second = new NaturalTypingEngine(source);
    source.text = "b";
    options.capitalization = "ignored";
    insert(first, "a");
    assert.equal(first.passage.text, "A");
    assert.equal(first.matchesTarget, false);
    assert.equal(second.buffer, "");
    insert(second, "a");
    assert.equal(second.matchesTarget, true);
});

test("strict exercises and empty targets cannot silently start in natural mode", () => {
    const strict = createPracticePassage({ text: "abc" }, { typingMode: "strict" });
    assert.throws(() => new NaturalTypingEngine(strict), RangeError);
    assert.throws(() => new NaturalTypingEngine({ text: "!" }), RangeError);
});
