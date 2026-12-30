import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PtyBranch, PtyExit } from "@shared/types";
import { projectDirectory } from "./paths.ts";
import { PtyManager, sessionCommand } from "./pty.ts";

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

test("a branch resumes its parent into a new session id, with the plugin flags", () => {
  // Arrange
  const saved = process.env.HIVE_PTY_COMMAND;
  delete process.env.HIVE_PTY_COMMAND;
  try {
    // Act and assert
    assert.equal(
      sessionCommand("new", true, [], "old"),
      "claude --resume old --fork-session --session-id new",
    );
    assert.match(
      sessionCommand("new", true, ["/p"], "old"),
      /^claude --resume old --fork-session --session-id new --plugin-dir /,
    );
    // Without a parent the command does not change.
    assert.equal(sessionCommand("new", true), "claude --resume new");
    assert.equal(sessionCommand("new", false), "claude --session-id new");
  } finally {
    if (saved !== undefined) {
      process.env.HIVE_PTY_COMMAND = saved;
    }
  }
});

test("the test command can read the id and the parent of a branch", () => {
  // Arrange
  const saved = process.env.HIVE_PTY_COMMAND;
  process.env.HIVE_PTY_COMMAND = "fake id={id} parent={parent}";
  try {
    // Act and assert
    assert.equal(
      sessionCommand("new", true, [], "old"),
      "fake id=new parent=old",
    );
    assert.equal(sessionCommand("new", true), "fake id=new parent=");
  } finally {
    if (saved === undefined) {
      delete process.env.HIVE_PTY_COMMAND;
    } else {
      process.env.HIVE_PTY_COMMAND = saved;
    }
  }
});

test("a parent id with shell characters is refused before a process starts", () => {
  // Arrange
  const manager = new PtyManager(
    () => undefined,
    () => undefined,
  );

  // Act and assert
  assert.throws(
    () => manager.attach("fine", { ...options, forkOf: "x; touch pwned" }),
    /not valid/,
  );
  assert.deepEqual(manager.runningIds(), []);
});

/** Starts the fake command as a session with a transcript, or without one. Typing goes through `write`, key by key. */
async function startBranchable(
  id: string,
  withTranscript: boolean,
): Promise<Setup & { branches: PtyBranch[] }> {
  const root = mkdtempSync(join(tmpdir(), "hive-branch-"));
  const folder = join(root, "work");
  mkdirSync(folder);
  process.env.CLAUDE_CONFIG_DIR = join(root, "claude");
  if (withTranscript) {
    mkdirSync(projectDirectory(folder), { recursive: true });
    writeFileSync(join(projectDirectory(folder), `${id}.jsonl`), "{}\n");
  }
  const branches: PtyBranch[] = [];
  const base = setup(`${FAKE} raw id={id} parent={parent}`);
  const ptys = new PtyManager(
    (key, text) => base.data.set(key, (base.data.get(key) ?? "") + text),
    (exit) => base.exits.push(exit),
    (branch) => branches.push(branch),
  );
  ptys.attach(id, { ...options, folder });
  await until(() => has(base.data, id, READY), "the first output");
  return { ...base, ptys, folder, branches };
}

const typeKeys = (ptys: PtyManager, id: string, text: string): void => {
  for (const key of text) {
    ptys.write(id, key);
  }
};

test("the command /branch does not reach the process and asks for a branch", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const id = "11111111-1111-4111-8111-111111111111";
  const { ptys, data, branches } = await startBranchable(id, true);
  try {
    // Act
    typeKeys(ptys, id, "/branch try redis");
    ptys.write(id, "\r");
    await until(
      () => has(data, id, "\\u0015"),
      "the Ctrl+U that clears the line",
    );

    // Assert
    assert.equal(branches.length, 1);
    assert.equal(branches[0]?.parentId, id);
    assert.equal(branches[0]?.name, "try redis");
    assert.match(branches[0]?.id ?? "", /^[0-9a-f-]{36}$/);
    assert.notEqual(branches[0]?.id, id);
    assert.doesNotMatch(data.get(id) ?? "", /\\r"/);
  } finally {
    ptys.killAll();
  }
});

test("a session without a transcript passes /branch through to the process", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const id = "22222222-2222-4222-8222-222222222222";
  const { ptys, data, branches } = await startBranchable(id, false);
  try {
    // Act
    typeKeys(ptys, id, "/branch");
    ptys.write(id, "\r");
    await until(() => /\\r"/.test(data.get(id) ?? ""), "the Enter");

    // Assert
    assert.deepEqual(branches, []);
    assert.doesNotMatch(data.get(id) ?? "", /u0015/);
    assert.equal(ptys.branch(id), false);
    assert.equal(ptys.branch("not-running"), false);
  } finally {
    ptys.killAll();
  }
});

test("an uncertain line passes /branch through to the process", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const id = "33333333-3333-4333-8333-333333333333";
  const { ptys, data, branches } = await startBranchable(id, true);
  try {
    // Act: an arrow key before the text means that the keys do not tell the line
    ptys.write(id, "\x1b[A");
    typeKeys(ptys, id, "/branch");
    ptys.write(id, "\r");
    await until(() => /\\r"/.test(data.get(id) ?? ""), "the Enter");

    // Assert
    assert.deepEqual(branches, []);
  } finally {
    ptys.killAll();
  }
});

test("a branch process gets its id and its parent in the test command", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const { ptys, data, folder } = setup(`${FAKE} id={id} parent={parent}`);
  try {
    // Act
    ptys.attach("child", { ...options, folder, forkOf: "parent1" });
    await until(
      () => has(data, "child", "args:id=child parent=parent1"),
      "the arguments",
    );
  } finally {
    ptys.killAll();
  }
});

test("a command is typed only into a running session with an empty prompt", {
  timeout: 40_000,
}, async () => {
  // Arrange
  const { ptys, data, folder } = setup(FAKE);
  const open = { folder, resume: true, cols: 80, rows: 24 };
  for (const id of ["sent", "draft", "arrow", "panel"]) {
    ptys.attach(id, open);
    await until(() => has(data, id, READY), `${id} starts`);
  }

  // Act and assert
  assert.equal(ptys.command("none", "/context"), "stopped");
  assert.equal(ptys.command("sent", "/context"), "sent");
  ptys.write("draft", "a");
  assert.equal(ptys.command("draft", "/context"), "draft");
  ptys.write("arrow", "\x1b[A");
  assert.equal(ptys.command("arrow", "/context"), "draft");
  assert.equal(ptys.command("panel", "/model opus"), "sent");
  assert.equal(ptys.command("panel", "/context"), "draft");
  // An empty prompt on the screen settles the doubt.
  assert.equal(ptys.command("panel", "/context", true), "sent");
  assert.equal(ptys.command("arrow", "/context", true), "sent");

  for (const id of ["sent", "draft", "arrow", "panel"]) {
    ptys.kill(id);
  }
});
