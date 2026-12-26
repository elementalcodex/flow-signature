import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PassageSelector } from "../passage-selector.js";

test("literary draw exhausts each cycle without repeats and keeps benchmark separate", async t => {
    const data = readFileSync(new URL("../passages.json", import.meta.url), "utf8");
    t.mock.method(globalThis, "fetch", async path => {
        assert.equal(path, "./passages.json");
        return new Response(data);
    });
    t.mock.method(Math, "random", () => 0.5);
    const selector = new PassageSelector();
    await selector.load();
    assert.equal(selector.total, 20);
    const ids = new Set(Array.from({ length: 20 }, () => selector.next().id));
    assert.equal(ids.size, 20);
    assert.equal(ids.has("ocean-001"), false);
    assert.equal(selector.remaining, 0);
    assert.ok(ids.has(selector.next().id));
    assert.equal(selector.remaining, 19);
    assert.equal(selector.getBenchmark().id, "ocean-001");
    assert.equal(selector.remaining, 19);
});
