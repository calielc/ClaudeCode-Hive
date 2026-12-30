import { readdirSync, readFileSync } from "node:fs";
import { open, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { SAFE_ID } from "./agents";
import { claudeDirectory } from "./paths";

type Json = Record<string, unknown>;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * The session a tab shows now. A tab is named after the id its process started with, but Claude Code moves a running
 * process to a new session id on /clear, /branch and similar commands, and then writes to another transcript. Claude
 * Code keeps `sessions/<pid>.json` for each running process, with the current `sessionId` and the ids it had before.
 * `pid` is the process of the tab, when the caller knows it. A file of that process counts as a match, also when the
 * list of former ids is missing. A process that holds the tab id itself wins over one that only had it before, because a
 * branch leaves the original id free, and the original can run again in another tab. Gives back the tab id itself when
 * no running process knows it.
 */
export async function liveSessionId(
  tabId: string,
  directory = join(claudeDirectory(), "sessions"),
  pid?: number,
): Promise<string> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return tabId;
  }
  let best: { id: string; rank: number; since: number } | undefined;
  for (const name of names) {
    if (!name.endsWith(".json")) {
      continue;
    }
    try {
      const json = JSON.parse(
        await readFile(join(directory, name), "utf8"),
      ) as Json;
      const id = json.sessionId;
      const owner = json.pid;
      if (
        typeof id !== "string" ||
        !SAFE_ID.test(id) ||
        typeof owner !== "number" ||
        !alive(owner)
      ) {
        continue;
      }
      const former = Array.isArray(json.formerNames)
        ? (json.formerNames as Json[]).map((entry) => entry?.sessionId)
        : [];
      // 3: the process of the tab. 2: a process that runs the tab id now. 1: a process that had the tab id before.
      let rank = 0;
      if (pid !== undefined && owner === pid) {
        rank = 3;
      } else if (id === tabId) {
        rank = 2;
      } else if (former.includes(tabId)) {
        rank = 1;
      }
      if (rank === 0) {
        continue;
      }
      const since = typeof json.updatedAt === "number" ? json.updatedAt : 0;
      if (
        !best ||
        rank > best.rank ||
        (rank === best.rank && since > best.since)
      ) {
        best = { id, rank, since };
      }
    } catch {
      // A file that is being written or is not valid is skipped.
    }
  }
  return best?.id ?? tabId;
}

/** True when a running process of Claude Code holds this session now, in Hive or elsewhere. A former id does not count. */
export async function isSessionRunning(
  id: string,
  directory = join(claudeDirectory(), "sessions"),
): Promise<boolean> {
  const names = await readdir(directory).catch((): string[] => []);
  for (const name of names.filter((item) => item.endsWith(".json"))) {
    try {
      const json = JSON.parse(
        await readFile(join(directory, name), "utf8"),
      ) as Json;
      if (
        json.sessionId === id &&
        typeof json.pid === "number" &&
        alive(json.pid)
      ) {
        return true;
      }
    } catch {
      // A file that is being written or is not valid is skipped.
    }
  }
  return false;
}

/**
 * The sessions that running processes moved to from one of the given ids, for example with /clear. A tab keeps its
 * first id then. It reads without waiting, because the start of the app needs the answer at once.
 */
export function movedSessionIds(
  tabIds: ReadonlySet<string>,
  directory = join(claudeDirectory(), "sessions"),
): string[] {
  let names: string[];
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    if (!name.endsWith(".json")) {
      return [];
    }
    try {
      const json = JSON.parse(
        readFileSync(join(directory, name), "utf8"),
      ) as Json;
      const former = Array.isArray(json.formerNames)
        ? (json.formerNames as Json[]).map((entry) => entry?.sessionId)
        : [];
      return typeof json.sessionId === "string" &&
        typeof json.pid === "number" &&
        former.some((id) => typeof id === "string" && tabIds.has(id)) &&
        alive(json.pid)
        ? [json.sessionId]
        : [];
    } catch {
      // A file that is being written or is not valid is skipped.
      return [];
    }
  });
}

const HEAD_BYTES = 64 * 1024;
/**
 * A branch is a new transcript, and the check runs every few seconds. A transcript that is older was not made by a
 * branch just now. For example, the user can resume an old branch with /resume inside the tab.
 */
const FRESH_MS = 5 * 60 * 1000;

/**
 * The session that a transcript was copied from, or undefined. Claude Code marks each copied entry of a branch with
 * `forkedFrom.sessionId`. A /clear starts an empty transcript, so it has no mark. Only the start of the file is read,
 * because the copied entries come first. Gives back undefined also when the file does not exist yet.
 */
export async function forkParent(file: string): Promise<string | undefined> {
  let head: string;
  try {
    const handle = await open(file, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
      head = buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
  for (const line of head.split("\n")) {
    if (!line.includes('"forkedFrom"')) {
      continue;
    }
    try {
      const parent = (JSON.parse(line) as Json).forkedFrom as Json | undefined;
      const id = parent?.sessionId;
      if (typeof id === "string" && SAFE_ID.test(id)) {
        return id;
      }
    } catch {
      // The last line of the head can be cut in the middle. The next poll reads the file again.
    }
  }
  return undefined;
}

export interface BranchMove {
  /** The id that the process of the tab has now. */
  id: string;
  /** The session that it was copied from. The tab no longer runs it. */
  parentId: string;
}

/**
 * Tells whether the process of a tab branched in place: Claude Code moved it to a new session id, and the transcript of
 * that id is a copy of another session. `openIds` are the sessions that Hive runs in other tabs. A new id that is in
 * there is not a branch of this tab. This covers the branch tabs that Hive starts itself, and an original that a tab
 * runs again after a branch. Gives back undefined for no move, for a /clear and for a transcript that is not there yet.
 */
export async function branchMove(
  tabId: string,
  options: {
    pid?: number;
    openIds: ReadonlySet<string>;
    /** The folder that holds the transcript files of the session. */
    transcripts: string;
    sessions?: string;
  },
): Promise<BranchMove | undefined> {
  const live = await liveSessionId(tabId, options.sessions, options.pid);
  if (live === tabId || options.openIds.has(live)) {
    return undefined;
  }
  const file = join(options.transcripts, `${live}.jsonl`);
  try {
    // A file system that does not know the creation time gives 0. Then the check cannot judge the age.
    const { birthtimeMs } = await stat(file);
    if (birthtimeMs > 0 && Date.now() - birthtimeMs > FRESH_MS) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const parentId = await forkParent(file);
  if (!parentId || parentId === live) {
    return undefined;
  }
  return { id: live, parentId };
}
