import test from "node:test";
import assert from "node:assert/strict";
import { classify, retryTime, softMissing } from "../src/health.js";

test("only spaced hard missing responses confirm removal", () => {
  const b = {status:"healthy", consecutiveFailures:20};
  const run = (code, time) => classify(b, {httpStatus:code, status:"healthy"}, false, time);
  run(403, 1);
  run(404, 2);
  run(410, 3);
  assert.equal(b.status, "suspected");
  run(410, 3600002);
  assert.equal(b.status, "broken");
  run(200, 3600003);
  run(0, 3600004);
  assert.equal(b.status, "healthy");
  assert.equal(b.checkOutcome, "unreachable");
  assert.equal(b.missingSince, null);
});

test("retry time respects delay in seconds", () => {
  assert.equal(retryTime("60",100),60100);
});

test("soft missing requires error signals in title and main heading", () => {
  assert.equal(softMissing("404 Not Found","<h1>Page not found</h1>"),true);
  assert.equal(softMissing("How to fix a 404 error","<h1>404 Not Found</h1>"),false);
});
