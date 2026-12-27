import test from "node:test";
import assert from "node:assert/strict";
import { KeystrokeRecorder } from "../keystroke-recorder.js";
import { fakeClock } from "./helpers/fake-clock.js";

const down = { type: "keydown", key: "A", code: "KeyA", shiftKey: true, repeat: false };

test("v1 recording starts at first event and retains supplied keyboard context", t => {
    const advance = fakeClock(t);
    const recorder = new KeystrokeRecorder();
    recorder.record(down, 0, "a");
    assert.equal(recorder.eventCount, 0);
    recorder.start({ passageId: "fixture" });
    advance(200);
    recorder.record(down, 0, "a");
    advance(72.5);
    recorder.record({ ...down, type: "keyup" }, 0, "a");
    recorder.stop();
    recorder.record(down, 0, "a");
    const session = recorder.getSession();
    assert.equal(session.schemaVersion, 1);
    assert.equal(session.metadata.passageId, "fixture");
    assert.equal(session.eventCount, 2);
    const fields = { key: "A", code: "KeyA", position: 0, expected: "a", shift: true, repeat: false };
    assert.deepEqual(session.events, [
        { ...fields, strokeId: 1, type: "keydown", timestamp: 0 },
        { ...fields, strokeId: 1, type: "keyup", timestamp: 72.5 }
    ]);
});

test("new recording resets time and metadata without erasing prior snapshot", t => {
    const advance = fakeClock(t);
    const recorder = new KeystrokeRecorder();
    recorder.start({ passageId: "first" });
    recorder.record(down, 0, "a");
    recorder.stop();
    const first = recorder.getSession();
    advance(500);
    recorder.start();
    recorder.record({ ...down, key: "Backspace", code: "Backspace", shiftKey: false }, 1);
    const second = recorder.getSession();
    assert.deepEqual(second.metadata, {});
    assert.equal(second.events[0].timestamp, 0);
    assert.equal(second.events[0].expected, null);
    assert.equal(second.events[0].code, "Backspace");
    recorder.reset();
    assert.equal(recorder.active, false);
    assert.equal(recorder.eventCount, 0);
    assert.equal(first.events[0].key, "A");
});
