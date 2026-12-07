import test from "node:test";
import assert from "node:assert/strict";
import { SEQUENCE, BloubEngine } from "../src/bloub.js";

test("bloub sequence covers the full state catalogue", () => {
  assert.equal(SEQUENCE.length, 14);
  for (const id of ["idle", "thinking", "wink", "wide", "alert", "notify", "exclaim", "sleep", "egg", "hexagon", "play", "orbit", "burst", "comet"]) {
    assert.ok(SEQUENCE.includes(id), id);
  }
});

test("bloub engine renders a deterministic body and two eyes", () => {
  const engine = new BloubEngine(14, "idle");
  const a = engine.sample(0.5);
  const b = engine.sample(0.5);
  assert.equal(a.bodyPath, b.bodyPath);
  assert.match(a.bodyPath, /^M/);
  assert.ok(a.bodyPath.endsWith("Z"));
  assert.equal(a.eyes.length, 2);
  assert.match(a.eyes[0].matrix, /^matrix\(/);
});
