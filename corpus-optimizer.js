
import { PassageScorer } from "./passage-scorer.js";

import { CorpusAnalyzer } from "./corpus-analyzer.js";

import {
    compareLetterFrequencies,
    calculateLetterDeviation
} from "./english-reference.js";

export class CorpusOptimizer {

    constructor(passages, candidates) {

        this.originalCorpus = [...passages];

        const knownIds = new Set(
            passages.map(passage => passage.id)
        );

        this.candidates = candidates.filter(candidate => {

            if (candidate.category === "benchmark") {
                return false;
            }

            if (knownIds.has(candidate.id)) {
                return false;
            }

            knownIds.add(candidate.id);

            return true;
        });
    }

    getDeviation(report) {

        return calculateLetterDeviation(
            compareLetterFrequencies(report.letters)
        );
    }

    getDiversityBonus(candidate, corpus) {

        const literary = corpus.filter(
            passage => passage.category !== "benchmark"
        );

        const authorCount = literary.filter(
            passage => passage.author === candidate.author
        ).length;

        const categoryCount = literary.filter(
            passage => passage.category === candidate.category
        ).length;

        const authorBonus = 1 / (1 + authorCount);

        const categoryBonus = 1 / (1 + categoryCount);

        return (authorBonus + categoryBonus) / 2;
    }

    getLengthScore(length) {

        // Prefer passages between 60 and 100 characters.

        if (length >= 60 && length <= 100) {
            return 1;
        }

        if (length < 60) {
            return length / 60;
        }

        return 100 / length;
    }

    getDiagnosticScore(score) {

        const transitions = Math.max(
            1, score.transitions
        );

        const bigramNovelty =
            score.newBigramCount / transitions;

        const trigramNovelty =
            score.newTrigramCount / transitions;

        const sameFingerRate =
            score.sameFingerPercent / 100;

        const longDistanceRate =
            score.longDistancePercent / 100;

        return (

            0.30 * bigramNovelty +

            0.25 * trigramNovelty +

            0.20 * sameFingerRate +

            0.15 * longDistanceRate +

            0.10 * score.fingerContribution
        );
    }

    getObjective(score, candidate, corpus, strategy) {

        const diagnostic =
            this.getDiagnosticScore(score);

        const diversity =
            this.getDiversityBonus(candidate, corpus);

        const length =
            this.getLengthScore(score.length);

        // Scale letter improvement to a bounded range.

        const natural =
            Math.tanh(score.letterImprovement);

        const missingLetterBonus =
            score.newLetterCount / 26;

        switch (strategy) {

            case "natural":

                return score.letterImprovement;

            case "diagnostic":

                return (

                    0.75 * diagnostic +

                    0.15 * length +

                    0.10 * missingLetterBonus
                );

            case "balanced":

                return (

                    0.35 * natural +

                    0.30 * diagnostic +

                    0.20 * diversity +

                    0.10 * length +

                    0.05 * missingLetterBonus
                );

            default:

                throw new Error(
                    `Unknown strategy: ${strategy}`
                );
        }
    }

    optimize(count, strategy = "balanced") {

        if (!Number.isInteger(count) || count < 0) {

            throw new Error(
                "Selection count must be a nonnegative integer."
            );
        }

        if (!["natural", "diagnostic", "balanced"]
            .includes(strategy)) {

            throw new Error(
                `Unknown strategy: ${strategy}`
            );
        }

        const corpus = [...this.originalCorpus];

        const remaining = [...this.candidates];

        const selected = [];

        const history = [];

        const initialReport =
            new CorpusAnalyzer(corpus).analyze();

        const initialDeviation =
            this.getDeviation(initialReport);

        history.push({

            step: 0,

            passageCount:
                initialReport.summary.passageCount,

            deviation: initialDeviation,

            uniqueBigrams:
                initialReport.summary.uniqueBigrams,

            uniqueTrigrams:
                initialReport.summary.uniqueTrigrams,

            missingLetters:
                initialReport.missingLetters
        });

        const target = Math.min(
            count,
            remaining.length
        );

        for (let step = 1; step <= target; step++) {

            const scorer = new PassageScorer(corpus);

            let bestIndex = -1;

            let bestScore = null;

            let bestObjective = -Infinity;

            // Evaluate every remaining candidate.

            for (let i = 0; i < remaining.length; i++) {

                const candidate = remaining[i];

                const score = scorer.score(candidate);

                const objective = this.getObjective(

                    score,

                    candidate,

                    corpus,

                    strategy
                );

                if (objective > bestObjective) {

                    bestIndex = i;

                    bestScore = score;

                    bestObjective = objective;
                }
            }

            if (bestIndex === -1) break;

            // Admit the highest-scoring candidate.

            const winner =
                remaining.splice(bestIndex, 1)[0];

            corpus.push(winner);

            selected.push(winner);

            // Recalculate the expanded corpus.

            const report =
                new CorpusAnalyzer(corpus).analyze();

            history.push({

                step,

                id: winner.id,

                author: winner.author,

                work: winner.work,

                objective: bestObjective,

                letterImprovement:
                    bestScore.letterImprovement,

                newLetters:
                    bestScore.newLetters,

                newBigramCount:
                    bestScore.newBigramCount,

                newTrigramCount:
                    bestScore.newTrigramCount,

                passageCount:
                    report.summary.passageCount,

                deviation:
                    this.getDeviation(report),

                uniqueBigrams:
                    report.summary.uniqueBigrams,

                uniqueTrigrams:
                    report.summary.uniqueTrigrams,

                missingLetters:
                    report.missingLetters
            });
        }

        const finalReport =
            new CorpusAnalyzer(corpus).analyze();

        const finalDeviation =
            this.getDeviation(finalReport);

        return {

            strategy,

            requestedCount: count,

            selectedCount: selected.length,

            initialDeviation,

            finalDeviation,

            totalImprovement:
                initialDeviation - finalDeviation,

            selected,

            remaining,

            expandedCorpus: corpus,

            initialReport,

            finalReport,

            history
        };
    }
}
