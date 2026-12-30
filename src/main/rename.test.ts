import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanName, commandLine } from "../shared/session-commands.ts";
import { projectDirectory } from "./paths.ts";
import { renameTranscript } from "./rename.ts";
import { readTitle } from "./sessions.ts";

test("a name loses control characters, so it cannot press a key", () => {
  assert.equal(cleanName("  one\rtwo\x1b[A\n "), "one two [A");
  assert.equal(cleanName("a".repeat(300)).length, 100);
  assert.equal(commandLine("rename", " \r "), undefined);
  assert.equal(commandLine("rename", "new name"), "/rename new name");
  assert.equal(commandLine("compact"), "/compact");
  assert.equal(commandLine("exit"), undefined);
  assert.equal(commandLine("model:opus"), "/model opus");
  assert.equal(commandLine("effort:xhigh"), "/effort xhigh");
  assert.equal(commandLine("model:opus; rm"), undefined);
  assert.equal(commandLine("model"), undefined);
});

test("a closed session gets the name, and its file keeps its time", async () => {
  // Arrange
  const root = mkdtempSync(join(tmpdir(), "hive-rename-"));
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  const project = projectDirectory(root);
  mkdirSync(project, { recursive: true });
  const file = join(project, "abc.jsonl");
  writeFileSync(
    file,
    JSON.stringify({ type: "custom-title", customTitle: "Old" }),
  );
  const before = new Date("2026-01-01T00:00:00Z");
  utimesSync(file, before, before);

  // Act
  const renamed = renameTranscript(root, "abc", "New");

  // Assert
  assert.equal(renamed, true);
  assert.equal(await readTitle(file), "New");
  assert.equal(statSync(file).mtimeMs, before.getTime());
  assert.equal(readFileSync(file, "utf8").trim().split("\n").length, 3);
  assert.equal(renameTranscript(root, "missing", "New"), false);
  assert.equal(renameTranscript(root, "../abc", "New"), false);
});
