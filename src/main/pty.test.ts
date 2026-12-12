import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PtyExit } from "@shared/types";
import { PtyManager } from "./pty.ts";

const options = { folder: "/", resume: true, cols: 80, rows: 24 };

test("a session id with shell characters is refused before a process starts", () => {
  // Arrange
  const manager = new PtyManager(
    () => undefined,
    () => undefined,
  );

  // Act and assert
  for (const id of ["x; touch pwned", "a b", "$(whoami)", "a&b", "", "../x"]) {
    assert.throws(() => manager.attach(id, options), /not valid/, id);
  }
  assert.deepEqual(manager.runningIds(), []);
});

// The tests below start real processes through the same seam that the end-to-end tests use.
// The fake command of the end-to-end tests prints READY, echoes its input and ends with its terminal.
const FAKE = `node ${join(process.cwd(), "e2e", "fake-claude.cjs").replace(/\\/g, "/")}`;
const READY = "HIVE-E2E-READY";

interface Setup {
  ptys: PtyManager;
  data: Map<string, string>;
  exits: PtyExit[];
  folder: string;
}

function setup(command: string): Setup {
  const root = mkdtempSync(join(tmpdir(), "hive-pty-"));
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  process.env.HIVE_PTY_COMMAND = command;
  // A runner can have no SHELL value, and the terminal then looks for zsh.
  if (process.platform !== "win32" && !process.env.SHELL) {
    process.env.SHELL = "/bin/bash";
  }
  const data = new Map<string, string>();
  const exits: PtyExit[] = [];
  return {
    data,
    exits,
    folder: root,
    ptys: new PtyManager(
      (id, text) => data.set(id, (data.get(id) ?? "") + text),
      (exit) => exits.push(exit),
    ),
  };
}

async function until(check: () => boolean, what: string): Promise<void> {
  const end = Date.now() + 20_000;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error(`Timed out: ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const has = (data: Map<string, string>, id: string, text: string): boolean =>
  (data.get(id) ?? "").includes(text);

// On Windows, a terminal process that ends by itself leaves a handle open in node-pty, and the test run would not end.
// The other tests end their processes with kill, which works on every system.
test("a process prints, ends, and gives its exit code and run time", {
  timeout: 40_000,
  skip:
    process.platform === "win32" &&
    "a process that ends by itself keeps node-pty open on Windows",
}, async () => {
  // Arrange: a process that prints and lingers a moment, because a terminal can lose the output of a process that ends at once
  const root = mkdtempSync(join(tmpdir(), "hive-pty-script-"));
  const script = join(root, "short.cjs").replace(/\\/g, "/");
  writeFileSync(
    script,
    "process.stdout.write('HIVE-PTY-OK'); setTimeout(function () {}, 500);",
  );
  const { ptys, data, exits, folder } = setup(`node ${script}`);

  // Act
  const result = ptys.attach("one", { ...options, folder });
  await until(() => exits.length > 0, "the exit");

  // Assert
  assert.deepEqual(result, { buffer: "", created: true });
  assert.match(data.get("one") ?? "", /HIVE-PTY-OK/);
  assert.equal(exits[0]?.id, "one");
  assert.equal(exits[0]?.exitCode, 0);
  assert.ok((exits[0]?.ranMs ?? -1) >= 0);
  assert.deepEqual(ptys.runningIds(), []);
});

test("a second attach to a running process gives its output and starts nothing", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const { ptys, data, folder } = setup(FAKE);
  try {
    ptys.attach("two", { ...options, folder });
    await until(() => has(data, "two", READY), "the first output");

    // Act
    const again = ptys.attach("two", { ...options, folder });
    ptys.write("two", "hello\r");
    await until(() => has(data, "two", "hello"), "the echo");
    ptys.resize("two", 100, 30);
    ptys.resize("two", 0, 0);

    // Assert
    assert.equal(again.created, false);
    assert.match(again.buffer, new RegExp(READY));
    assert.deepEqual(ptys.runningIds(), ["two"]);
  } finally {
    ptys.killAll();
  }
  assert.deepEqual(ptys.runningIds(), []);
});

test("a process that ends after its id was used again does not touch the new process", {
  timeout: 60_000,
}, async () => {
  // Arrange: the first process must run before it is killed, because a terminal on Windows cannot end a process at the very start
  const { ptys, data, exits, folder } = setup(FAKE);
  try {
    ptys.attach("three", { ...options, folder });
    await until(() => has(data, "three", READY), "the first process");
    ptys.kill("three");

    // Act: the id belongs to a new process before the old one has ended
    const second = ptys.attach("three", { ...options, folder });
    await new Promise((resolve) => setTimeout(resolve, 2500));

    // Assert
    assert.equal(second.created, true);
    assert.deepEqual(ptys.runningIds(), ["three"]);
    assert.deepEqual(exits, [], "the late exit of the old process is ignored");
  } finally {
    ptys.killAll();
  }
  await until(() => exits.length > 0, "the exit of the new process");
  assert.equal(exits.length, 1);
});

test("a killed process gives its exit and leaves the list", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const { ptys, data, exits, folder } = setup(FAKE);
  try {
    ptys.attach("four", { ...options, folder });
    await until(() => has(data, "four", READY), "the first output");

    // Act
    ptys.kill("four");
    await until(() => exits.length > 0, "the exit");

    // Assert
    assert.equal(exits[0]?.id, "four");
    assert.ok((exits[0]?.ranMs ?? -1) >= 0);
    assert.deepEqual(ptys.runningIds(), []);
    ptys.kill("four");
    ptys.write("four", "ignored");
    ptys.resize("four", 80, 24);
  } finally {
    ptys.killAll();
  }
});
