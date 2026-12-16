import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { liveSessionId } from "./live-session.ts";

const TAB = "11111111-1111-4111-8111-111111111111";
const MIDDLE = "22222222-2222-4222-8222-222222222222";
const LIVE = "33333333-3333-4333-8333-333333333333";

function directory(files: Record<string, object>): string {
  const root = mkdtempSync(join(tmpdir(), "hive-live-"));
  for (const [name, json] of Object.entries(files)) {
    writeFileSync(join(root, name), JSON.stringify(json));
  }
  return root;
}

test("a tab whose process moved to a new session follows it", async () => {
  const dir = directory({
    "1.json": {
      pid: process.pid,
      sessionId: LIVE,
      formerNames: [{ sessionId: TAB }, { sessionId: MIDDLE }],
    },
  });
  assert.equal(await liveSessionId(TAB, dir), LIVE);
  assert.equal(await liveSessionId(MIDDLE, dir), LIVE);
});

test("a tab whose session did not change keeps its id", async () => {
  const dir = directory({ "1.json": { pid: process.pid, sessionId: TAB } });
  assert.equal(await liveSessionId(TAB, dir), TAB);
});

test("a process that ended, or no process file, keeps the tab id", async () => {
  const dead = directory({
    "1.json": {
      pid: 2 ** 22 + 12345,
      sessionId: LIVE,
      formerNames: [{ sessionId: TAB }],
    },
  });
  assert.equal(await liveSessionId(TAB, dead), TAB);
  assert.equal(await liveSessionId(TAB, join(dead, "missing")), TAB);
});

test("a broken file is skipped", async () => {
  const root = directory({});
  writeFileSync(join(root, "1.json"), "{not json");
  assert.equal(await liveSessionId(TAB, root), TAB);
});
