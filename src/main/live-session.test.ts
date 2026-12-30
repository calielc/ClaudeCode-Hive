import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  branchMove,
  forkParent,
  isSessionRunning,
  liveSessionId,
  movedSessionIds,
} from "./live-session.ts";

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

test("the session that a process moved to from a tab is found, and not that of an ended process", () => {
  const files = (pid: number) => ({
    "1.json": { pid, sessionId: LIVE, formerNames: [{ sessionId: TAB }] },
    "2.json": { pid: process.pid, sessionId: MIDDLE },
  });
  const dir = directory(files(process.pid));
  writeFileSync(join(dir, "3.json"), "{not json");
  assert.deepEqual(movedSessionIds(new Set([TAB]), dir), [LIVE]);
  assert.deepEqual(movedSessionIds(new Set([MIDDLE]), dir), []);
  const dead = directory(files(2 ** 22 + 12345));
  assert.deepEqual(movedSessionIds(new Set([TAB]), dead), []);
  assert.deepEqual(movedSessionIds(new Set([TAB]), join(dir, "no")), []);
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

const PARENT = "44444444-4444-4444-8444-444444444444";

function transcripts(files: Record<string, string[]>): string {
  const root = mkdtempSync(join(tmpdir(), "hive-transcripts-"));
  for (const [name, lines] of Object.entries(files)) {
    writeFileSync(join(root, `${name}.jsonl`), `${lines.join("\n")}\n`);
  }
  return root;
}

const forked = (from: string) =>
  JSON.stringify({ type: "user", forkedFrom: { sessionId: from } });

test("an exact session id wins over a process that only had it before", async () => {
  const dir = directory({
    "1.json": {
      pid: process.pid,
      sessionId: LIVE,
      formerNames: [{ sessionId: TAB }],
      updatedAt: 9,
    },
    "2.json": { pid: process.pid, sessionId: TAB, updatedAt: 1 },
  });
  assert.equal(await liveSessionId(TAB, dir), TAB);
});

test("the process of the tab matches by pid, also without former ids", async () => {
  const dir = directory({
    "1.json": { pid: process.pid, sessionId: LIVE },
  });
  assert.equal(await liveSessionId(TAB, dir), TAB);
  assert.equal(await liveSessionId(TAB, dir, process.pid), LIVE);
});

test("the process of the tab wins over a file that holds the tab id", async () => {
  const dir = directory({
    "1.json": { pid: process.pid, sessionId: LIVE },
    "2.json": { pid: process.pid, sessionId: TAB },
  });
  assert.equal(await liveSessionId(TAB, dir, process.pid), LIVE);
});

test("forkParent reads the session that a transcript was copied from", async () => {
  const dir = transcripts({
    a: [JSON.stringify({ type: "user" }), forked(PARENT)],
    b: [JSON.stringify({ type: "user" })],
  });
  assert.equal(await forkParent(join(dir, "a.jsonl")), PARENT);
  assert.equal(await forkParent(join(dir, "b.jsonl")), undefined);
  assert.equal(await forkParent(join(dir, "missing.jsonl")), undefined);
});

test("a process moved to a copy of another session is a branch", async () => {
  const sessions = directory({
    "1.json": {
      pid: process.pid,
      sessionId: LIVE,
      formerNames: [{ sessionId: TAB }],
    },
  });
  const dir = transcripts({ [LIVE]: [forked(TAB)] });
  const move = await branchMove(TAB, {
    openIds: new Set([TAB]),
    transcripts: dir,
    sessions,
  });
  assert.deepEqual(move, { id: LIVE, parentId: TAB });
});

test("after a /clear and a /branch, the original is the middle session", async () => {
  const sessions = directory({
    "1.json": {
      pid: process.pid,
      sessionId: LIVE,
      formerNames: [{ sessionId: TAB }, { sessionId: MIDDLE }],
    },
  });
  const dir = transcripts({ [LIVE]: [forked(MIDDLE)] });
  const move = await branchMove(TAB, {
    openIds: new Set([TAB]),
    transcripts: dir,
    sessions,
  });
  assert.deepEqual(move, { id: LIVE, parentId: MIDDLE });
});

test("a /clear, an open id and a missing transcript are not branches", async () => {
  const sessions = directory({
    "1.json": {
      pid: process.pid,
      sessionId: LIVE,
      formerNames: [{ sessionId: TAB }],
    },
  });
  const options = { openIds: new Set([TAB]), sessions };
  const cleared = transcripts({ [LIVE]: [JSON.stringify({ type: "user" })] });
  assert.equal(
    await branchMove(TAB, { ...options, transcripts: cleared }),
    undefined,
  );
  const copied = transcripts({ [LIVE]: [forked(TAB)] });
  assert.equal(
    await branchMove(TAB, {
      ...options,
      openIds: new Set([TAB, LIVE]),
      transcripts: copied,
    }),
    undefined,
  );
  assert.equal(
    await branchMove(TAB, { ...options, transcripts: transcripts({}) }),
    undefined,
  );
});

test("a former id of a running process does not count as running", async () => {
  const root = mkdtempSync(join(tmpdir(), "hive-live-"));
  writeFileSync(
    join(root, "1.json"),
    JSON.stringify({
      pid: process.pid,
      sessionId: "branch",
      formerNames: [{ sessionId: "original" }],
    }),
  );
  assert.equal(await isSessionRunning("branch", root), true);
  assert.equal(await isSessionRunning("original", root), false);
});
