import test from "node:test";
import assert from "node:assert/strict";
import { TypingEngine } from "../typing-engine.js";
import { fakeClock } from "./helpers/fake-clock.js";

test("ready defaults and reset clear previous progress and timing", t => {
    const advance = fakeClock(t);
    const engine = new TypingEngine("ab");
    assert.equal(engine.state, "ready");
    assert.equal(engine.accuracy, 100);
    assert.equal(engine.wpm, 0);
    engine.type("x");
    advance(200);
    engine.type("a");
    engine.reset();
    assert.deepEqual(engine, new TypingEngine("ab"));
    assert.equal(engine.elapsedSeconds, 0);
});

test("first mistake starts timing, retries and Backspace preserve position", t => {
    const advance = fakeClock(t);
    const engine = new TypingEngine("a ;");
    assert.equal(engine.type("A"), false);
    assert.equal(engine.state, "running");
    advance(500);
    assert.equal(engine.type("x"), false);
    assert.equal(engine.position, 0);
    assert.equal(engine.type("a"), true);
    engine.backspace();
    assert.equal(engine.progress, 1 / 3);
    assert.equal(engine.totalAttempts, 3);
    assert.equal(engine.type(" "), true);
    assert.equal(engine.type(":"), false);
    assert.equal(engine.type(";"), true);
    assert.equal(engine.elapsedSeconds, 0.5);
    assert.equal(engine.accuracy, 50);
    assert.equal(engine.characters.map(c => c.typed).join(""), "a ;");
});

test("speed uses accepted characters and elapsed minutes, completion freezes results", t => {
    const advance = fakeClock(t);
    const engine = new TypingEngine("a".repeat(50));
    engine.type("a");
    assert.equal(engine.wpm, 0);
    for (let i = 0; i < 5; i++) engine.type("x");
    advance(30000);
    for (let i = 1; i < 50; i++) engine.type("a");
    assert.equal(engine.state, "complete");
    advance(5000);
    engine.type("x");
    assert.equal(engine.totalAttempts, 55);
    assert.equal(engine.correctAttempts, 50);
    assert.equal(engine.progress, 1);
    assert.equal(engine.elapsedSeconds, 30);
    assert.equal(engine.wpm, 20);
    assert.ok(Math.abs(engine.accuracy - 90.9090909091) < 1e-9);
});
