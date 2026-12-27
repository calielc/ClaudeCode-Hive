import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { readTail } from "./tail.ts";

const directory = mkdtempSync(join(tmpdir(), "hive-tail-"));
after(() => rmSync(directory, { recursive: true, force: true }));

function file(text: string): string {
  const path = join(directory, "file.txt");
  writeFileSync(path, text);
  return path;
}

test("a file within the limit comes back whole", async () => {
  assert.deepEqual(await readTail(file("one\ntwo\n"), 8), {
    text: "one\ntwo\n",
    complete: true,
  });
});

test("a cut in the middle of a line drops that line", async () => {
  assert.deepEqual(await readTail(file("first\nsecond\nthird\n"), 9), {
    text: "third\n",
    complete: false,
  });
});

test("a cut on a line start keeps that line", async () => {
  assert.deepEqual(await readTail(file("first\nsecond\nthird\n"), 13), {
    text: "second\nthird\n",
    complete: false,
  });
});

test("a line longer than the limit gives an empty text", async () => {
  assert.deepEqual(await readTail(file("a".repeat(100)), 10), {
    text: "",
    complete: false,
  });
});
