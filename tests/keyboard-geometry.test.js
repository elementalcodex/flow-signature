import test from "node:test";
import assert from "node:assert/strict";
import { KeyboardGeometry } from "../keyboard-geometry.js";

const geometry = new KeyboardGeometry();

test("all 26 letter coordinates and conventional QWERTY assignments", () => {
    const rows = [
        ["QWERTYUIOP", 0, "LP LR LM LI LI RI RI RM RR RP"],
        ["ASDFGHJKL", 0.25, "LP LR LM LI LI RI RI RM RR"],
        ["ZXCVBNM", 0.75, "LP LR LM LI LI RI RI"]
    ];
    rows.forEach(([letters, offset, fingers], y) => {
        [...letters].forEach((letter, i) => {
            const finger = fingers.split(" ")[i];
            const key = geometry.getKey("Key" + letter);
            assert.deepEqual([key.letter, key.x, key.y, key.finger, key.hand],
                [letter, i + offset, y, finger, finger[0]]);
        });
    });
});

test("relationships and Euclidean distance are symmetric", () => {
    for (const [a, b, relation, distance] of [
        ["KeyA", "KeyA", "same-key", 0],
        ["KeyF", "KeyG", "same-finger", 1],
        ["KeyA", "KeyS", "same-hand-different-fingers", 1],
        ["KeyG", "KeyH", "opposite-hands", 1],
        ["KeyQ", "KeyZ", "same-finger", Math.sqrt(4.5625)]
    ]) {
        for (const [from, to] of [[a, b], [b, a]]) {
            const transition = geometry.describeTransition(from, to);
            assert.equal(transition.relationship, relation);
            assert.ok(Math.abs(transition.distance - distance) < 1e-12);
        }
    }
    assert.equal(geometry.describeTransition("Unknown", "KeyA"), null);
});
