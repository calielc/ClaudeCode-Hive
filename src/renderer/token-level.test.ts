import assert from "node:assert/strict";
import { test } from "node:test";
import type { TokenUse } from "@shared/types";
import { readTokenLevel } from "./token-level.ts";

const base: TokenUse = {
  input: 5000,
  cached: 100_000,
  output: 2000,
  context: 40_000,
  steps: 3,
  partial: false,
};

test("a small prompt in a small context is ok", () => {
  const reading = readTokenLevel(base);
  assert.equal(reading.level, "ok");
  assert.equal(reading.reason, "");
});

test("a full context makes the prompt warn, then high", () => {
  assert.equal(readTokenLevel({ ...base, context: 130_000 }).level, "warn");
  const high = readTokenLevel({ ...base, context: 160_000 });
  assert.equal(high.level, "high");
  assert.match(high.reason, /80% full/);
});

test("a context above 200k is read against a window of 1M", () => {
  const reading = readTokenLevel({ ...base, context: 400_000 });
  assert.equal(reading.contextPercent, 40);
  assert.equal(reading.level, "ok");
});

test("an expensive prompt is flagged by its price, and cached tokens count a tenth", () => {
  const cachedOnly = readTokenLevel({ ...base, cached: 3_000_000 });
  assert.equal(cachedOnly.level, "ok");
  const dear = readTokenLevel({ ...base, input: 600_000 });
  assert.equal(dear.level, "warn");
  assert.match(dear.reason, /expensive/);
  assert.equal(readTokenLevel({ ...base, output: 400_000 }).level, "high");
});

test("the context and the price have their own levels", () => {
  const full = readTokenLevel({ ...base, context: 160_000 });
  assert.equal(full.contextLevel, "high");
  assert.equal(full.costLevel, "ok");
  const dear = readTokenLevel({ ...base, input: 600_000 });
  assert.equal(dear.contextLevel, "ok");
  assert.equal(dear.costLevel, "warn");
  assert.equal(dear.level, "warn");
});
