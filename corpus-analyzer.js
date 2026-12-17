
import { KeyboardGeometry } from "./keyboard-geometry.js";

export class CorpusAnalyzer {

    constructor(passages) {
        this.passages = passages.filter(
            passage => passage.category !== "benchmark"
        );

        this.geometry = new KeyboardGeometry();
    }

    count(frequencies, key) {
        frequencies[key] = (frequencies[key] || 0) + 1;
    }

    mean(values) {
        if (values.length === 0) return 0;

        return values.reduce((sum, value) => sum + value, 0)
            / values.length;
    }

    sortFrequencies(frequencies) {
        return Object.entries(frequencies)
            .sort((a, b) => b[1] - a[1])
            .map(([item, count]) => ({ item, count }));
    }

    analyze() {

        const letters = {};
        const words = {};
        const bigrams = {};
        const trigrams = {};
        const authors = {};
        const categories = {};
        const fingers = {};
        const relationships = {};
        const distances = [];
        const passageLengths = [];
        const wordLengths = [];

        let totalCharacters = 0;
        let totalLetters = 0;
        let totalWords = 0;
        let totalTransitions = 0;

        for (const passage of this.passages) {

            const text = passage.text.toLowerCase();

            totalCharacters += text.length;
            passageLengths.push(text.length);

            this.count(
                authors,
                passage.author || "Unknown"
            );

            this.count(
                categories,
                passage.category || "Unknown"
            );

            // Word analysis

            const passageWords = text.match(/[a-z]+/g) || [];

            for (const word of passageWords) {

                this.count(words, word);
                totalWords++;
                wordLengths.push(word.length);

                // Bigrams within words

                for (let i = 0; i < word.length - 1; i++) {
                    this.count(
                        bigrams,
                        word.slice(i, i + 2)
                    );
                }

                // Trigrams within words

                for (let i = 0; i < word.length - 2; i++) {
                    this.count(
                        trigrams,
                        word.slice(i, i + 3)
                    );
                }
            }

            // Letter and finger analysis

            for (const character of text) {

                if (!/[a-z]/.test(character)) continue;

                this.count(letters, character);
                totalLetters++;

                const code = "Key" + character.toUpperCase();
                const key = this.geometry.getKey(code);

                if (key) {
                    this.count(fingers, key.finger);
                }
            }

            // Keyboard transition analysis

            for (let i = 1; i < text.length; i++) {

                const previous = text[i - 1];
                const current = text[i];

                if (!/[a-z]/.test(previous)) continue;
                if (!/[a-z]/.test(current)) continue;

                const from = "Key" + previous.toUpperCase();
                const to = "Key" + current.toUpperCase();

                const transition =
                    this.geometry.describeTransition(from, to);

                if (!transition) continue;

                this.count(
                    relationships,
                    transition.relationship
                );

                distances.push(transition.distance);
                totalTransitions++;
            }
        }

        // Include letters and fingers that never appeared

        for (const letter of "abcdefghijklmnopqrstuvwxyz") {
            letters[letter] ??= 0;
        }

        for (const finger of [
            "LP", "LR", "LM", "LI",
            "RI", "RM", "RR", "RP"
        ]) {
            fingers[finger] ??= 0;
        }

        for (const relationship of [
            "same-key",
            "same-finger",
            "opposite-hands",
            "same-hand-different-fingers"
        ]) {
            relationships[relationship] ??= 0;
        }

        const uniqueWords = Object.keys(words).length;

        return {

            summary: {
                passageCount: this.passages.length,
                authorCount: Object.keys(authors).length,
                totalCharacters,
                totalLetters,
                totalWords,
                uniqueWords,
                uniqueBigrams: Object.keys(bigrams).length,
                uniqueTrigrams: Object.keys(trigrams).length,

                averagePassageLength:
                    this.mean(passageLengths),

                shortestPassage:
                    passageLengths.length
                        ? Math.min(...passageLengths) : 0,

                longestPassage:
                    passageLengths.length
                        ? Math.max(...passageLengths) : 0,

                averageWordLength:
                    this.mean(wordLengths),

                vocabularyDiversity:
                    totalWords > 0
                        ? uniqueWords / totalWords : 0,

                totalTransitions,

                averageKeyboardDistance:
                    this.mean(distances)
            },

            letters: this.sortFrequencies(letters),
            words: this.sortFrequencies(words),
            bigrams: this.sortFrequencies(bigrams),
            trigrams: this.sortFrequencies(trigrams),
            authors: this.sortFrequencies(authors),
            categories: this.sortFrequencies(categories),
            fingers: this.sortFrequencies(fingers),

            relationships:
                this.sortFrequencies(relationships),

            distances,

            passageLengths,

            missingLetters: Object.keys(letters)
                .filter(letter => letters[letter] === 0)
        };
    }
}
