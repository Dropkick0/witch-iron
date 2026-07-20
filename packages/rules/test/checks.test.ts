import assert from "node:assert/strict";
import test from "node:test";
import { resolveCheck, resolveQuarrel, reverseD100 } from "../src/index.ts";

test("successful checks use the tens digit as Hits", () => {
  const result = resolveCheck({ target: 56, roll: 42 });
  assert.equal(result.outcome, "success");
  assert.equal(result.hits, 4);
});

test("failed checks compare target and roll tens", () => {
  const result = resolveCheck({ target: 56, roll: 63 });
  assert.equal(result.outcome, "failure");
  assert.equal(result.hits, -1);
});

test("critical checks have at least six Hits", () => {
  assert.equal(resolveCheck({ target: 50, roll: 3 }).hits, 6);
  assert.equal(resolveCheck({ target: 50, roll: 44 }).hits, 6);
});

test("failed doubles and 96-100 fumble", () => {
  assert.equal(resolveCheck({ target: 20, roll: 66 }).outcome, "fumble");
  assert.equal(resolveCheck({ target: 95, roll: 96 }).outcome, "fumble");
  assert.equal(resolveCheck({ target: 99, roll: 96 }).outcome, "success");
});

test("Reverse swaps percentile digits", () => {
  assert.equal(reverseD100(63), 36);
  assert.equal(reverseD100(10), 1);
  assert.equal(reverseD100(100), 100);
});

test("Quarrels compare final Hits", () => {
  const result = resolveQuarrel({
    initiator: { target: 60, roll: 42 },
    opposition: { target: 50, roll: 31 },
  });
  assert.equal(result.netHits, 1);
  assert.equal(result.outcome, "victory");
});
