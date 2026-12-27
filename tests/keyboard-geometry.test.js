import test from "node:test";
import assert from "node:assert/strict";
import { KeyboardGeometry } from "../keyboard-geometry.js";
import { SessionController } from "../session-controller.js";

const geometry = new KeyboardGeometry();

test("Semicolon uses the US physical position and Space remains unmapped", () => {
    assert.deepEqual(geometry.getKey("Semicolon"), {
        letter: ";", x: 9.25, y: 1, finger: "RP", hand: "R"
    });
    for (const code of [";", ":", "Key;", "Space"]) {
        assert.equal(geometry.getKey(code), null);
        assert.equal(geometry.describeTransition(code, "Semicolon"), null);
    }
});

for (const [code, relationship, distance] of [
    ["KeyL", "same-hand-different-fingers", 1],
    ["KeyP", "same-finger", Math.sqrt(1.0625)],
    ["KeyA", "opposite-hands", 9],
    ["Semicolon", "same-key", 0]
]) {
    test(code + " to Semicolon has symmetric modeled relationship and distance", () => {
        const forward = geometry.describeTransition(code, "Semicolon");
        const reverse = geometry.describeTransition("Semicolon", code);
        assert.equal(forward.to, ";");
        assert.equal(forward.toFinger, "RP");
        for (const transition of [forward, reverse]) {
            assert.equal(transition.relationship, relationship);
            assert.ok(Math.abs(transition.distance - distance) < 1e-12);
        }
    });
}

test("colon fails a semicolon target and the correct retry finalizes automatically", t => {
    let now = 0;
    const session = new SessionController(";", { clock: () => now });
    t.after(() => session.dispose());
    const colon = { type: "keydown", code: "Semicolon", key: ":", shiftKey: true };
    const semicolon = { ...colon, key: ";", shiftKey: false };
    assert.equal(session.keyDown(colon), false);
    assert.equal(session.engine.position, 0);
    now = 60;
    session.keyUp({ ...colon, type: "keyup" });
    now = 200;
    assert.equal(session.keyDown(semicolon), true);
    assert.equal(session.state, "finishing");
    now = 280;
    session.keyUp({ ...semicolon, type: "keyup" });
    assert.equal(session.state, "completed");
    const { attempts, metadata } = session.latest;
    assert.deepEqual(attempts.map(a => [a.code, a.expected, a.typed, a.correct]), [
        ["Semicolon", ";", ":", false], ["Semicolon", ";", ";", true]
    ]);
    assert.equal(metadata.results.accuracy, 50);
    assert.equal(metadata.features.sameKeyCount, 1);
    assert.equal(metadata.features.sameKeyMean, 200);
});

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
