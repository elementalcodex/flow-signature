import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPracticePassage, exerciseSettings, matchesPracticeText } from "../practice-text.js";

test("beginner defaults are immutable and independent of caller settings", () => {
    assert.deepEqual(exerciseSettings(), {
        typingMode: "natural", capitalization: "ignored", punctuation: "omitted"
    });
    const options = { typingMode: "strict" };
    const practice = createPracticePassage({ text: "Hi!" }, options);
    options.typingMode = "natural";
    assert.equal(practice.settings.typingMode, "strict");
    assert.ok(Object.isFrozen(practice.settings));
    assert.ok(Object.isFrozen(practice));
});

test("invalid settings cannot silently change exercise conditions", () => {
    for (const options of [null, [], { mode: "strict" }, { typingMode: "free" },
        { capitalization: false }, { punctuation: "ignored" }]) {
        assert.throws(() => exerciseSettings(options));
    }
});

for (const typingMode of ["strict", "natural"]) {
    for (const [capitalization, punctuation, expected] of [
        ["ignored", "omitted", "its art"],
        ["required", "omitted", "Its Art"],
        ["ignored", "required", "it's art!"],
        ["required", "required", "It's Art!"]
    ]) {
        test(`${typingMode} with capitalization ${capitalization} and punctuation ${punctuation}`, () => {
            const settings = { typingMode, capitalization, punctuation };
            const practice = createPracticePassage({ original: " It’s\n  Art! " }, settings);
            assert.deepEqual(practice.settings, settings);
            assert.equal(practice.text, expected);
            assert.equal(practice.targetCharacterCount, expected.length);
            assert.ok(matchesPracticeText(expected, practice));
            assert.equal(matchesPracticeText(expected.toUpperCase(), practice), capitalization === "ignored");
            assert.equal(matchesPracticeText(expected + "!", practice), false);
            assert.equal(matchesPracticeText(expected + " ", practice), false);
        });
    }
}

test("all existing targets and reveal metadata survive regeneration from original text", () => {
    const passages = JSON.parse(readFileSync(new URL("../passages.json", import.meta.url), "utf8"));
    assert.ok(passages.length > 0);
    for (const passage of passages) {
        const source = Object.freeze({ ...passage, text: "unused cached text" });
        const practice = createPracticePassage(source);
        assert.match(practice.text, /^[a-z ]+$/);
        for (const [key, value] of Object.entries(passage)) {
            assert.deepEqual(practice[key], value, passage.id + " " + key);
        }
        const full = createPracticePassage(practice, { capitalization: "required", punctuation: "required" });
        assert.equal(full.original, passage.original);
        assert.equal(createPracticePassage(full).text, passage.text);
    }
});

test("typographic equivalents and whitespace normalize only in the target", () => {
    const original = "  “Yes…”\t—\n‘no’  ";
    const practice = createPracticePassage({ original }, { punctuation: "required" });
    assert.equal(practice.text, '"yes..." - \'no\'');
    assert.equal(practice.original, original);
    assert.equal(createPracticePassage({ original }).text, "yes no");
});

test("missing, empty and unsupported source text fail explicitly", () => {
    for (const original of [undefined, "", " \n", "!?", "café"]) {
        assert.throws(() => createPracticePassage({ original }));
    }
});

test("opening target preserves every word and space at its source offset", () => {
    const text = "art imitates life imitates art";
    const practice = createPracticePassage({ text });
    const words = text.split(" ");
    let offset = 0;
    for (const word of words) {
        assert.equal(practice.text.indexOf(word, offset), offset);
        offset += word.length;
        if (offset < text.length) {
            assert.equal(practice.text[offset++], " ");
        }
    }
    assert.equal(practice.targetCharacterCount, offset);
    assert.equal(practice.text, text);
});
