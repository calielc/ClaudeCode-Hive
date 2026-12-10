import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeDirectory, hiveDirectory, projectDirectory } from "./paths.ts";

/**
 * A temporary session leaves nothing behind: Hive deletes what Claude Code saved about it when its process ends.
 * Hive deletes only a session that it marked before the session had a transcript, so an existing session is safe.
 * The mark is a file, so a later start can finish the work after a crash.
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const marks = (): string => join(hiveDirectory(), "temporary");
const markFile = (id: string): string => join(marks(), `${id}.json`);

interface Mark {
  folder: string;
  /** The Hive that runs the session. Another Hive must not delete it while this one lives. */
  pid: number;
}

export function markTemporary(folder: string, id: string): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  if (existsSync(join(projectDirectory(folder), `${id}.jsonl`))) {
    return false;
  }
  mkdirSync(marks(), { recursive: true });
  const mark: Mark = { folder, pid: process.pid };
  writeFileSync(markFile(id), JSON.stringify(mark));
  return true;
}

/** Marks a session that already has a transcript, because the user asked for it. The caller must confirm first. */
export function markExisting(folder: string, id: string): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  mkdirSync(marks(), { recursive: true });
  const mark: Mark = { folder, pid: process.pid };
  writeFileSync(markFile(id), JSON.stringify(mark));
  return true;
}

/** Keeps a temporary session: Hive no longer deletes it. It gives false when the id is not valid. */
export function keepSession(id: string): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  remove(markFile(id));
  return true;
}

function readMark(id: string): Mark | undefined {
  if (!UUID.test(id)) {
    return undefined;
  }
  try {
    const mark = JSON.parse(readFileSync(markFile(id), "utf8")) as Mark;
    return typeof mark.folder === "string" ? mark : undefined;
  } catch {
    return undefined;
  }
}

function remove(path: string): void {
  rmSync(path, { recursive: true, force: true, maxRetries: 5 });
}

/** Removes the prompts of one session from the prompt history that all sessions share. */
function removeFromHistory(id: string): void {
  const file = join(claudeDirectory(), "history.jsonl");
  if (!existsSync(file)) {
    return;
  }
  const lines = readFileSync(file, "utf8").split("\n");
  const kept = lines.filter((line) => {
    try {
      return (JSON.parse(line) as { sessionId?: string }).sessionId !== id;
    } catch {
      return true;
    }
  });
  if (kept.length !== lines.length) {
    // A rename replaces the file in one step, so a reader never sees half a file.
    writeFileSync(`${file}.hive-tmp`, kept.join("\n"));
    renameSync(`${file}.hive-tmp`, file);
  }
}

/** The folders in the temporary folder of the system where Claude Code keeps the output of background commands. */
function removeScratch(id: string, temp: string): void {
  for (const root of readdirSync(temp, { withFileTypes: true })) {
    if (root.isDirectory() && /^claude(-\d+)?$/.test(root.name)) {
      for (const project of readdirSync(join(temp, root.name))) {
        remove(join(temp, root.name, project, id));
      }
    }
  }
}

/**
 * Deletes everything about a marked session. With `keepMark`, a later sweep does it once more, for a process that can
 * still write while Hive quits.
 */
/** Deletes the transcript and everything else that Claude Code and Hive saved about one session. */
export function eraseSession(
  folder: string,
  id: string,
  temp = tmpdir(),
): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  const project = projectDirectory(folder);
  remove(join(project, `${id}.jsonl`));
  remove(join(project, id));
  remove(join(claudeDirectory(), "file-history", id));
  remove(join(claudeDirectory(), "session-env", id));
  remove(join(hiveDirectory(), "status", `${id}.json`));
  removeFromHistory(id);
  removeScratch(id, temp);
  return true;
}

/**
 * Deletes everything about a marked session. With `keepMark`, a later sweep does it once more, for a process that can
 * still write while Hive quits.
 */
export function forgetTemporary(
  id: string,
  { keepMark = false, temp = tmpdir() } = {},
): void {
  const mark = readMark(id);
  if (!mark) {
    return;
  }
  eraseSession(mark.folder, id, temp);
  if (!keepMark) {
    remove(markFile(id));
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function markedIds(): string[] {
  try {
    return readdirSync(marks()).map((name) => name.replace(/\.json$/, ""));
  } catch {
    return [];
  }
}

/** At the start: finishes the sessions of a Hive that no longer runs. */
export function sweepTemporary(temp = tmpdir()): void {
  for (const id of markedIds()) {
    const mark = readMark(id);
    if (mark && !alive(mark.pid)) {
      forgetTemporary(id, { temp });
    }
  }
}

/** At quit: deletes the sessions of this Hive, and leaves the marks for the sweep of the next start. */
export function forgetOwnTemporary(): void {
  for (const id of markedIds()) {
    if (readMark(id)?.pid === process.pid) {
      forgetTemporary(id, { keepMark: true });
    }
  }
}
