import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abbreviatePath,
  branchTitle,
  compactCount,
  countdown,
  modelFamily,
  relativeAge,
  shortModelName,
  subfolderLabel,
} from "./format.ts";

test("model names are short", () => {
  assert.equal(shortModelName("claude-sonnet-5-5"), "Sonnet 5.5");
  assert.equal(shortModelName("claude-opus-4-1-20250805"), "Opus 4.1");
});

test("ages and countdowns", () => {
  const now = 1_000_000_000_000;
  assert.equal(relativeAge(now - 30_000, now), "now");
  assert.equal(relativeAge(now - 5 * 60_000, now), "5m");
  assert.equal(relativeAge(now - 3 * 3_600_000, now), "3h");
  assert.equal(relativeAge(now - 2 * 86_400_000, now), "2d");
  assert.equal(countdown(now + 90 * 60_000, now), "1h 30m");
  assert.equal(countdown(now + 50 * 3_600_000, now), "2d 2h");
});

test("paths show the home folder as a tilde", () => {
  assert.equal(abbreviatePath("/Users/me/code", "/Users/me"), "~/code");
});

test("token counts are short", () => {
  assert.equal(compactCount(950), "950");
  assert.equal(compactCount(1234), "1.2k");
  assert.equal(compactCount(38_400), "38k");
  assert.equal(compactCount(1_234_567), "1.2M");
});

test("a model id has a family for its badge", () => {
  assert.equal(modelFamily("claude-fable-5-2"), "fable");
  assert.equal(modelFamily("claude-opus-4-1-20250805"), "opus");
  assert.equal(modelFamily("claude-sonnet-5-5"), "sonnet");
  assert.equal(modelFamily("claude-haiku-5-5"), "haiku");
  assert.equal(modelFamily("gpt-5"), "other");
});

test("a branch has the name that the user gave, or a title from its parent", () => {
  assert.equal(branchTitle("try redis", "Fix login"), "try redis");
  assert.equal(branchTitle("  spaced  ", "Fix login"), "spaced");
  assert.equal(branchTitle("", "Fix login"), "Branch of Fix login");
  assert.equal(branchTitle("   ", "Fix login"), "Branch of Fix login");
});

test("a session below its workspace shows its path from there", () => {
  assert.equal(subfolderLabel("/a/code", "/a/code/shop/api"), "shop/api");
  assert.equal(subfolderLabel("/", "/a"), "a");
  assert.equal(subfolderLabel("D:\\Code", "d:\\code\\shop"), "shop");
  assert.equal(subfolderLabel("/a/code", "/a/code"), undefined);
  assert.equal(subfolderLabel("/a/code", "/a/code-diff"), undefined);
  assert.equal(subfolderLabel("/a/code", "/a/Code/shop"), undefined);
  assert.equal(subfolderLabel("/a/code", undefined), undefined);
});
