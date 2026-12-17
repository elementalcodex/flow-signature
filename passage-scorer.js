
import { CorpusAnalyzer } from "./corpus-analyzer.js";

import {
    compareLetterFrequencies,
    calculateLetterDeviation
} from "./english-reference.js";

export class PassageScorer {

    constructor(passages) {

        this.passages = passages.filter(
            passage => passage.category !== "benchmark"
        );

        this.baseline =
            new CorpusAnalyzer(this.passages).analyze();

        this.baselineDeviation =
            this.getDeviation(this.baseline);
    }

    getDeviation(report) {

        const comparison =
            compareLetterFrequencies(report.letters);

        return calculateLetterDeviation(comparison);
    }

    getNewItems(existing, candidate) {

        const known = new Set(
            existing
                .filter(entry => entry.count > 0)
                .map(entry => entry.item)
        );

        return candidate
            .filter(entry =>
                entry.count > 0 && !known.has(entry.item)
            )
            .map(entry => entry.item);
    }

    getCount(entries, item) {

        return entries.find(
            entry => entry.item === item
        )?.count ?? 0;
    }

    getFingerContribution(report) {

        const total = this.baseline.summary.totalLetters;

        if (total === 0) return 0;

        let contribution = 0;

        for (const finger of report.fingers) {

            const existingCount = this.getCount(
                this.baseline.fingers,
                finger.item
            );

            const existingFrequency =
                existingCount / total;

            contribution += finger.count *
                (1 - existingFrequency);
        }

        return report.summary.totalLetters > 0
            ? contribution / report.summary.totalLetters
            : 0;
    }

    score(candidate) {

        const candidateReport =
            new CorpusAnalyzer([candidate]).analyze();

        const combinedReport =
            new CorpusAnalyzer([
                ...this.passages,
                candidate
            ]).analyze();

        const newDeviation =
            this.getDeviation(combinedReport);

        const letterImprovement =
            this.baselineDeviation - newDeviation;

        const newLetters = this.getNewItems(
            this.baseline.letters,
            candidateReport.letters
        );

        const newBigrams = this.getNewItems(
            this.baseline.bigrams,
            candidateReport.bigrams
        );

        const newTrigrams = this.getNewItems(
            this.baseline.trigrams,
            candidateReport.trigrams
        );

        const newWords = this.getNewItems(
            this.baseline.words,
            candidateReport.words
        );

        const transitions =
            candidateReport.summary.totalTransitions;

        const sameFinger = this.getCount(
            candidateReport.relationships,
            "same-finger"
        );

        const oppositeHands = this.getCount(
            candidateReport.relationships,
            "opposite-hands"
        );

        const sameHand = this.getCount(
            candidateReport.relationships,
            "same-hand-different-fingers"
        );

        const sameKey = this.getCount(
            candidateReport.relationships,
            "same-key"
        );

        const longDistance =
            candidateReport.distances.filter(
                distance => distance >= 5
            ).length;

        return {

            id: candidate.id,
            author: candidate.author,
            work: candidate.work,
            text: candidate.text,

            length: candidate.text.length,

            baselineDeviation:
                this.baselineDeviation,

            resultingDeviation:
                newDeviation,

            letterImprovement,

            newLetterCount: newLetters.length,
            newBigramCount: newBigrams.length,
            newTrigramCount: newTrigrams.length,
            newWordCount: newWords.length,

            newLetters,
            newBigrams,
            newTrigrams,
            newWords,

            fingerContribution:
                this.getFingerContribution(candidateReport),

            transitions,

            sameFinger,
            oppositeHands,
            sameHand,
            sameKey,
            longDistance,

            sameFingerPercent: transitions > 0
                ? sameFinger / transitions * 100
                : 0,

            handAlternationPercent: transitions > 0
                ? oppositeHands / transitions * 100
                : 0,

            longDistancePercent: transitions > 0
                ? longDistance / transitions * 100
                : 0,

            averageDistance:
                candidateReport.summary.averageKeyboardDistance

        };
    }

    scoreAll(candidates) {

        return candidates
            .filter(candidate =>
                candidate.category !== "benchmark"
            )
            .map(candidate => this.score(candidate));
    }
}
