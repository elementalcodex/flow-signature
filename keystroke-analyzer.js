
import { KeyboardGeometry } from "./keyboard-geometry.js";

export class KeystrokeAnalyzer {

    constructor(events) {
        this.events = events;
        this.keystrokes = this.pairKeystrokes();
        this.geometry = new KeyboardGeometry();
    }

    pairKeystrokes() {
        const pending = new Map();
        const keystrokes = [];

        for (const event of this.events) {
            // Legacy v1 recordings have no stroke identifiers.
            const id = event.strokeId ?? event.code;

            if (event.type === "keydown" && !event.repeat) {

                const stroke = {
                    key: event.key,
                    code: event.code,
                    down: event.timestamp,
                    up: null
                };

                pending.set(id, stroke);
                keystrokes.push(stroke);

            } else if (event.type === "keyup") {

                const stroke = pending.get(id);

                if (stroke && stroke.code === event.code) {
                    stroke.up = event.timestamp;
                    pending.delete(id);
                }
            }
        }

        return keystrokes.filter(stroke => stroke.up !== null);
    }

    mean(values) {
        if (values.length === 0) return null;

        return values.reduce((sum, value) => sum + value, 0)
            / values.length;
    }

    standardDeviation(values) {
        if (values.length < 2) return null;

        const average = this.mean(values);

        const variance = values.reduce(
            (sum, value) => sum + (value - average) ** 2,
            0
        ) / (values.length - 1);

        return Math.sqrt(variance);
    }

    correlation(x, y) {
        if (x.length !== y.length || x.length < 3) {
            return null;
        }

        const meanX = this.mean(x);
        const meanY = this.mean(y);

        let numerator = 0;
        let sumX = 0;
        let sumY = 0;

        for (let i = 0; i < x.length; i++) {

            const dx = x[i] - meanX;
            const dy = y[i] - meanY;

            numerator += dx * dy;
            sumX += dx ** 2;
            sumY += dy ** 2;
        }

        const denominator = Math.sqrt(sumX * sumY);

        return denominator > 0
            ? numerator / denominator
            : null;
    }

    getDwellTimes() {
        return this.keystrokes.map(
            stroke => stroke.up - stroke.down
        );
    }

    getFlightTimes() {
        const times = [];

        for (let i = 1; i < this.keystrokes.length; i++) {
            times.push(
                this.keystrokes[i].down
                - this.keystrokes[i - 1].up
            );
        }

        return times;
    }

    getPressIntervals() {
        const intervals = [];

        for (let i = 1; i < this.keystrokes.length; i++) {
            intervals.push(
                this.keystrokes[i].down
                - this.keystrokes[i - 1].down
            );
        }

        return intervals;
    }

    getGeometricTransitions() {
        const transitions = [];

        for (let i = 1; i < this.keystrokes.length; i++) {

            const previous = this.keystrokes[i - 1];
            const current = this.keystrokes[i];

            const geometry = this.geometry.describeTransition(
                previous.code,
                current.code
            );

            if (!geometry) continue;

            transitions.push({
                ...geometry,
                interval: current.down - previous.down,
                flight: current.down - previous.up
            });
        }

        return transitions;
    }

    analyzeGeometry() {

        const transitions = this.getGeometricTransitions();

        const oppositeHands = transitions.filter(
            t => t.relationship === "opposite-hands"
        );

        const sameHand = transitions.filter(
            t => t.relationship === "same-hand-different-fingers"
        );

        const sameFinger = transitions.filter(
            t => t.relationship === "same-finger"
        );

        const sameKey = transitions.filter(
            t => t.relationship === "same-key"
        );

        const oppositeMean = this.mean(
            oppositeHands.map(t => t.interval)
        );

        const sameHandMean = this.mean(
            sameHand.map(t => t.interval)
        );

        const sameFingerMean = this.mean(
            sameFinger.map(t => t.interval)
        );

        const sameKeyMean = this.mean(
            sameKey.map(t => t.interval)
        );

        const differentKeys = transitions.filter(
            t => t.relationship !== "same-key"
        );

        const sameHandTransitions = differentKeys.filter(
            t => t.relationship !== "opposite-hands"
        );

        return {
            geometricTransitionCount: transitions.length,

            oppositeHandCount: oppositeHands.length,
            sameHandCount: sameHand.length,
            sameFingerCount: sameFinger.length,
            sameKeyCount: sameKey.length,

            oppositeHandMean: oppositeMean,
            sameHandMean: sameHandMean,
            sameFingerMean: sameFingerMean,
            sameKeyMean: sameKeyMean,

            handAlternationAdvantage:
                sameHandMean !== null && oppositeMean !== null
                    ? sameHandMean - oppositeMean
                    : null,

            handAlternationRatio:
                sameHandMean > 0 && oppositeMean !== null
                    ? oppositeMean / sameHandMean
                    : null,

            sameFingerPenalty:
                sameFingerMean !== null && sameHandMean !== null
                    ? sameFingerMean - sameHandMean
                    : null,

            sameFingerRatio:
                sameHandMean > 0 && sameFingerMean !== null
                    ? sameFingerMean / sameHandMean
                    : null,

            distanceCorrelation: this.correlation(
                differentKeys.map(t => t.distance),
                differentKeys.map(t => t.interval)
            ),

            sameHandDistanceCorrelation: this.correlation(
                sameHandTransitions.map(t => t.distance),
                sameHandTransitions.map(t => t.interval)
            )
        };
    }

    analyze() {
        const dwell = this.getDwellTimes();
        const flight = this.getFlightTimes();
        const intervals = this.getPressIntervals();

        const meanDwell = this.mean(dwell);
        const meanFlight = this.mean(flight);
        const meanInterval = this.mean(intervals);
        const intervalSD = this.standardDeviation(intervals);

        const overlaps = flight.filter(time => time < 0).length;

        return {
            keystrokeCount: this.keystrokes.length,

            meanDwell: meanDwell,
            dwellSD: this.standardDeviation(dwell),

            meanFlight: meanFlight,
            flightSD: this.standardDeviation(flight),

            meanInterval: meanInterval,
            intervalSD: intervalSD,

            overlapCount: overlaps,

            overlapPercent: flight.length > 0
                ? overlaps / flight.length * 100
                : null,

            rhythmCV: meanInterval > 0 && intervalSD !== null
                ? intervalSD / meanInterval
                : null,

            flightDwellRatio:
                meanDwell > 0 && meanFlight !== null
                    ? meanFlight / meanDwell
                    : null,

            ...this.analyzeGeometry()
        };
    }
}
