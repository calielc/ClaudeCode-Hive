import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeDirectory, hiveDirectory, projectDirectory } from "./paths.ts";
import {
  workspaceDirectories,
  workspaceDirectory,
  writeFileAtomic,
} from "./workspaces.ts";

/**
 * A temporary session leaves nothing behind: Hive deletes what Claude Code saved about it when its process ends.
 * Hive deletes only a session that it marked before the session had a transcript, so an existing session is safe.
 * The mark is a file in the folder of the workspace, so a later start can finish the work after a crash.
 */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const markDirectory = (folder: string): string =>
  join(workspaceDirectory(folder), "temporary");
const markFile = (folder: string, id: string): string =>
  join(markDirectory(folder), `${id}.json`);
/** The folder where the former versions kept all marks. A mark there still counts. */
const legacyMarks = (): string => join(hiveDirectory(), "temporary");

interface Mark {
  folder: string;
  /** The Hive that runs the session. Another Hive must not delete it while this one lives. */
  pid: number;
}

function writeMark(folder: string, id: string): void {
  const mark: Mark = { folder, pid: process.pid };
  writeFileAtomic(markFile(folder, id), JSON.stringify(mark));
}

export function markTemporary(folder: string, id: string): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  if (existsSync(join(projectDirectory(folder), `${id}.jsonl`))) {
    return false;
  }
  writeMark(folder, id);
  return true;
}

/** Marks a session that already has a transcript, because the user asked for it. The caller must confirm first. */
export function markExisting(folder: string, id: string): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  writeMark(folder, id);
  return true;
}

interface Found {
  id: string;
  file: string;
  mark: Mark;
}

function readMarkFile(file: string): Mark | undefined {
  try {
    const mark = JSON.parse(readFileSync(file, "utf8")) as Mark;
    return typeof mark.folder === "string" && typeof mark.pid === "number"
      ? mark
      : undefined;
  } catch {
    return undefined;
  }
}

/** Every mark of every workspace, and the old ones. */
function allMarks(): Found[] {
  const found: Found[] = [];
  for (const directory of [
    ...workspaceDirectories().map((workspace) => join(workspace, "temporary")),
    legacyMarks(),
  ]) {
    let names: string[] = [];
    try {
      names = readdirSync(directory);
    } catch {
      continue;
    }
    for (const name of names) {
      const id = name.replace(/\.json$/, "");
      const file = join(directory, name);
      const mark = UUID.test(id) ? readMarkFile(file) : undefined;
      if (mark) {
        found.push({ id, file, mark });
      }
    }
  }
  return found;
}

const findMark = (id: string): Found | undefined =>
  UUID.test(id) ? allMarks().find((item) => item.id === id) : undefined;

/** Keeps a temporary session: Hive no longer deletes it. It gives false when the id is not valid. */
export function keepSession(id: string): boolean {
  if (!UUID.test(id)) {
    return false;
  }
  for (const item of allMarks()) {
    if (item.id === id) {
      remove(item.file);
    }
  }
  return true;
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
    writeFileAtomic(file, kept.join("\n"));
  }
}

/** The folders in the temporary folder of the system where Claude Code keeps the output of background commands. */
function removeScratch(id: string, temp: string): void {
  for (const root of readdirSync(temp, { withFileTypes: true })) {
    if (root.isDirectory() && /^claude(-\d+)?$/.test(root.name)) {
      let projects: string[];
      try {
        projects = readdirSync(join(temp, root.name));
      } catch {
        // On a shared system, the folder can belong to another user. It holds nothing of this session.
        continue;
      }
      for (const project of projects) {
        remove(join(temp, root.name, project, id));
      }
    }
  }
}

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
  const found = findMark(id);
  if (!found) {
    return;
  }
  eraseSession(found.mark.folder, id, temp);
  if (!keepMark) {
    remove(found.file);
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

/** At the start: finishes the sessions of a Hive that no longer runs. */
export function sweepTemporary(temp = tmpdir()): void {
  for (const item of allMarks()) {
    if (!alive(item.mark.pid)) {
      eraseSession(item.mark.folder, item.id, temp);
      remove(item.file);
    }
  }
}

/** At quit: deletes the sessions of this Hive, and leaves the marks for the sweep of the next start. */
export function forgetOwnTemporary(): void {
  for (const item of allMarks()) {
    if (item.mark.pid === process.pid) {
      eraseSession(item.mark.folder, item.id);
    }
  }
}
