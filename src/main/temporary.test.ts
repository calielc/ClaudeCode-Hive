import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { claudeDirectory, hiveDirectory, projectDirectory } from "./paths.ts";
import {
  eraseSession,
  forgetTemporary,
  keepSession,
  markExisting,
  markTemporary,
  sweepTemporary,
} from "./temporary.ts";
import { workspaceDirectory } from "./workspaces.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const FOLDER = "/work/shop";

function setup(): { temp: string; files: (id: string) => string[] } {
  const root = mkdtempSync(join(tmpdir(), "hive-temporary-"));
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  process.env.CLAUDE_CONFIG_DIR = join(root, ".claude");
  const temp = join(root, "tmp");
  mkdirSync(temp);
  const files = (id: string): string[] => [
    join(projectDirectory(FOLDER), `${id}.jsonl`),
    join(projectDirectory(FOLDER), id, "subagents", "agent-a.jsonl"),
    join(claudeDirectory(), "file-history", id, "a"),
    join(claudeDirectory(), "session-env", id, "a"),
    join(hiveDirectory(), "status", `${id}.json`),
    join(temp, "claude", "project", id, "tasks", "a.output"),
  ];
  return { temp, files };
}

function write(paths: string[]): void {
  for (const path of paths) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "x");
  }
}

const history = (): string => join(claudeDirectory(), "history.jsonl");

test("a temporary session is deleted, and other sessions stay", () => {
  const { temp, files } = setup();
  assert.equal(markTemporary(FOLDER, ID), true);
  write([...files(ID), ...files(OTHER)]);
  writeFileSync(
    history(),
    `{"display":"a","sessionId":"${ID}"}\n{"display":"b","sessionId":"${OTHER}"}\nnot json\n`,
  );
  forgetTemporary(ID, { temp });
  assert.deepEqual(files(ID).filter(existsSync), []);
  assert.equal(files(OTHER).filter(existsSync).length, files(OTHER).length);
  assert.equal(
    readFileSync(history(), "utf8"),
    `{"display":"b","sessionId":"${OTHER}"}\nnot json\n`,
  );
});

test("a session that already has a transcript is never marked or deleted", () => {
  const { temp, files } = setup();
  write(files(ID));
  assert.equal(markTemporary(FOLDER, ID), false);
  forgetTemporary(ID, { temp });
  assert.equal(files(ID).filter(existsSync).length, files(ID).length);
});

test("an id that is not a UUID is refused", () => {
  setup();
  assert.equal(markTemporary(FOLDER, "../../x"), false);
  assert.equal(markTemporary(FOLDER, ""), false);
});

test("the sweep leaves the sessions of a Hive that runs", () => {
  const { temp, files } = setup();
  markTemporary(FOLDER, ID);
  write(files(ID));
  sweepTemporary(temp);
  assert.equal(files(ID).filter(existsSync).length, files(ID).length);
  writeFileSync(
    join(workspaceDirectory(FOLDER), "temporary", `${ID}.json`),
    JSON.stringify({ folder: FOLDER, pid: 2 ** 30 }),
  );
  sweepTemporary(temp);
  assert.deepEqual(files(ID).filter(existsSync), []);
});

test("a mark lives in the folder of its workspace, and the sweep also finds a mark of the old folder", () => {
  const { temp, files } = setup();
  markTemporary(FOLDER, ID);
  assert.equal(
    existsSync(join(workspaceDirectory(FOLDER), "temporary", `${ID}.json`)),
    true,
  );
  write(files(OTHER));
  mkdirSync(join(hiveDirectory(), "temporary"), { recursive: true });
  writeFileSync(
    join(hiveDirectory(), "temporary", `${OTHER}.json`),
    JSON.stringify({ folder: FOLDER, pid: 2 ** 30 }),
  );
  sweepTemporary(temp);
  assert.deepEqual(files(OTHER).filter(existsSync), []);
  assert.equal(
    existsSync(join(workspaceDirectory(FOLDER), "temporary", `${ID}.json`)),
    true,
  );
});

test("eraseSession deletes every file of one session and no other", () => {
  const { temp, files } = setup();
  write([...files(ID), ...files(OTHER)]);
  assert.equal(eraseSession(FOLDER, ID, temp), true);
  for (const path of files(ID)) {
    assert.equal(existsSync(path), false, path);
  }
  for (const path of files(OTHER)) {
    assert.equal(existsSync(path), true, path);
  }
  assert.equal(eraseSession(FOLDER, "../../etc", temp), false);
});

test("markExisting marks a session with history, and forgetTemporary then deletes it", () => {
  const { temp, files } = setup();
  write(files(ID));
  assert.equal(markTemporary(FOLDER, ID), false);
  assert.equal(markExisting(FOLDER, ID), true);
  forgetTemporary(ID, { temp });
  assert.deepEqual(files(ID).filter(existsSync), []);
  assert.equal(markExisting(FOLDER, "../../x"), false);
});

test("keepSession removes the mark, so the session is no longer deleted", () => {
  const { temp, files } = setup();
  assert.equal(markTemporary(FOLDER, ID), true);
  write(files(ID));
  assert.equal(keepSession(ID), true);
  forgetTemporary(ID, { temp });
  sweepTemporary(temp);
  assert.equal(files(ID).filter(existsSync).length, files(ID).length);
  assert.equal(keepSession("../../x"), false);
});
