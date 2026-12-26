import test from "node:test";
import assert from "node:assert/strict";
import { KeystrokeAnalyzer } from "../keystroke-analyzer.js";
import { eventsFor } from "./helpers/event-fixtures.js";

test("paired strokes yield dwell, flight, interval and sample statistics in ms", () => {
    const analyzer = new KeystrokeAnalyzer(eventsFor([
        ["a", 0, 100], ["s", 150, 230], ["d", 300, 390]
    ]));
    assert.deepEqual(analyzer.getDwellTimes(), [100, 80, 90]);
    assert.deepEqual(analyzer.getFlightTimes(), [50, 70]);
    assert.deepEqual(analyzer.getPressIntervals(), [150, 150]);
    const f = analyzer.analyze();
    assert.equal(f.keystrokeCount, 3);
    assert.equal(f.meanDwell, 90);
    assert.equal(f.dwellSD, 10);
    assert.equal(f.meanFlight, 60);
    assert.equal(f.flightSD, Math.sqrt(200));
    assert.equal(f.meanInterval, 150);
    assert.equal(f.intervalSD, 0);
    assert.equal(f.rhythmCV, 0);
    assert.equal(f.flightDwellRatio, 2 / 3);
    assert.equal(f.overlapPercent, 0);
});

test("overlapping strokes retain press order even when releases reverse", () => {
    const analyzer = new KeystrokeAnalyzer(eventsFor([
        ["a", 0, 150], ["s", 100, 140], ["a", 300, 350]
    ]));
    assert.deepEqual(analyzer.getDwellTimes(), [150, 40, 50]);
    assert.deepEqual(analyzer.getFlightTimes(), [-50, 160]);
    const f = analyzer.analyze();
    assert.equal(f.overlapCount, 1);
    assert.equal(f.overlapPercent, 50);
    assert.equal(f.rhythmCV, Math.sqrt(5000) / 150);
});

test("unpaired events and auto-repeat do not create completed strokes", () => {
    const [down, up, missing] = eventsFor([["a", 0, 100], ["s", 200]]);
    const f = new KeystrokeAnalyzer([
        { ...up, code: "KeyX", timestamp: 0 }, down,
        { ...down, repeat: true, timestamp: 50 }, up, missing
    ]).analyze();
    assert.equal(f.keystrokeCount, 1);
    assert.equal(f.meanDwell, 100);
    for (const key of ["dwellSD", "meanFlight", "meanInterval", "rhythmCV", "overlapPercent",
        "sameFingerRatio", "handAlternationAdvantage", "distanceCorrelation"]) {
        assert.equal(f[key], null, key);
    }
});

test("empty samples and undefined Pearson coefficients return null", () => {
    const a = new KeystrokeAnalyzer([]);
    assert.equal(a.analyze().keystrokeCount, 0);
    assert.equal(a.analyze().meanDwell, null);
    assert.equal(a.correlation([1, 2], [2, 3]), null);
    assert.equal(a.correlation([1, 2, 3], [1, 1, 1]), null);
    assert.equal(a.correlation([1, 2, 3], [2, 4, 6]), 1);
    assert.equal(a.correlation([1, 2, 3], [3, 2, 1]), -1);
});

test("modeled hand and finger comparisons use distinct transition groups", () => {
    const f = new KeystrokeAnalyzer(eventsFor([
        ["a", 0, 50], ["s", 100, 150], ["f", 300, 350],
        ["g", 600, 650], ["j", 720, 770], ["j", 800, 850]
    ])).analyze();
    assert.equal(f.geometricTransitionCount, 5);
    assert.deepEqual([f.sameHandCount, f.sameFingerCount, f.oppositeHandCount, f.sameKeyCount],
        [2, 1, 1, 1]);
    assert.deepEqual([f.sameHandMean, f.sameFingerMean, f.oppositeHandMean, f.sameKeyMean],
        [150, 300, 120, 80]);
    assert.equal(f.handAlternationAdvantage, 30);
    assert.equal(f.handAlternationRatio, 0.8);
    assert.equal(f.sameFingerPenalty, 150);
    assert.equal(f.sameFingerRatio, 2);
    // Different-key distances [1,2,1,2], intervals [100,200,300,120].
    assert.ok(Math.abs(f.distanceCorrelation - (-40 / Math.sqrt(24800))) < 1e-12);
    assert.equal(f.sameHandDistanceCorrelation, 0);
});
