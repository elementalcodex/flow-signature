import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CorpusAnalyzer } from "../corpus-analyzer.js";
import { CorpusOptimizer } from "../corpus-optimizer.js";
import { compareLetterFrequencies, calculateLetterDeviation } from "../english-reference.js";

// Baselines for the literary datasets at a5501d9. Review when editing the corpus.
const load = name => JSON.parse(readFileSync(new URL("../" + name, import.meta.url), "utf8"));
const passages = load("passages.json");
const candidates = load("candidates.json");

test("literary coverage excludes benchmark and preserves reveal metadata", () => {
    const r = new CorpusAnalyzer(passages).analyze();
    assert.equal(passages.length, 21);
    assert.equal(candidates.length, 100);
    for (const p of passages.filter(p => p.category !== "benchmark")) {
        for (const key of ["author", "work", "original", "context", "sourceUrl"]) {
            assert.ok(p[key]?.trim(), p.id + " " + key);
        }
        assert.match(p.text, /^[a-z ]+$/);
        assert.match(new URL(p.sourceUrl).protocol, /^https?:$/);
    }
    const expected = {
        passageCount: 20, authorCount: 11, totalCharacters: 1306, totalLetters: 1060,
        totalWords: 266, uniqueWords: 164, uniqueBigrams: 185, uniqueTrigrams: 335,
        averagePassageLength: 65.3, shortestPassage: 30, longestPassage: 99,
        totalTransitions: 794, vocabularyDiversity: 164 / 266
    };
    for (const [key, value] of Object.entries(expected)) assert.equal(r.summary[key], value, key);
    assert.deepEqual(r.missingLetters, ["q", "x", "z"]);
    assert.ok(Math.abs(r.summary.averageKeyboardDistance - 3.1353808036016035) < 1e-10);
    const deviation = calculateLetterDeviation(compareLetterFrequencies(r.letters));
    assert.ok(Math.abs(deviation - 5.105198113207547) < 1e-10);
});

for (const [strategy, ids, deviation, bigrams, trigrams] of [
    ["natural", ["083", "074", "063", "111", "092", "061"], 2.0437222222, 215, 434],
    ["balanced", ["083", "074", "063", "111", "092", "099"], 2.0810135135, 217, 445],
    ["diagnostic", ["102", "025", "063", "029", "051", "037"], 5.1723062678, 228, 471]
]) {
    test(strategy + " optimizer preserves six selections in order and projected coverage", () => {
        const result = new CorpusOptimizer(passages, candidates).optimize(6, strategy);
        assert.deepEqual(result.selected.map(p => p.id), ids.map(id => "lit-" + id));
        assert.equal(result.history.length, 7);
        assert.equal(result.remaining.length, 94);
        assert.ok(Math.abs(result.finalDeviation - deviation) < 1e-9);
        assert.equal(result.finalReport.summary.passageCount, 26);
        assert.equal(result.finalReport.summary.uniqueBigrams, bigrams);
        assert.equal(result.finalReport.summary.uniqueTrigrams, trigrams);
    });
}
