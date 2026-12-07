import test from "node:test";
import assert from "node:assert/strict";
import { startFlowArc } from "../src/flowarc.js";

test("startFlowArc returns null without a canvas", () => {
  assert.equal(startFlowArc(null), null);
});
