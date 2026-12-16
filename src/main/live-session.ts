import { readdir, readFile } from "node:fs/promises";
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
 * process to a new session id on /clear and similar commands, and then writes to another transcript. Claude Code keeps
 * `sessions/<pid>.json` for each running process, with the current `sessionId` and the ids it had before. Gives back the
 * tab id itself when no running process knows it.
 */
export async function liveSessionId(
  tabId: string,
  directory = join(claudeDirectory(), "sessions"),
): Promise<string> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return tabId;
  }
  let best: { id: string; since: number } | undefined;
  for (const name of names) {
    if (!name.endsWith(".json")) {
      continue;
    }
    try {
      const json = JSON.parse(
        await readFile(join(directory, name), "utf8"),
      ) as Json;
      const id = json.sessionId;
      const pid = json.pid;
      if (
        typeof id !== "string" ||
        !SAFE_ID.test(id) ||
        typeof pid !== "number" ||
        !alive(pid)
      ) {
        continue;
      }
      const former = Array.isArray(json.formerNames)
        ? (json.formerNames as Json[]).map((entry) => entry?.sessionId)
        : [];
      if (id !== tabId && !former.includes(tabId)) {
        continue;
      }
      const since = typeof json.updatedAt === "number" ? json.updatedAt : 0;
      if (!best || since > best.since) {
        best = { id, since };
      }
    } catch {
      // A file that is being written or is not valid is skipped.
    }
  }
  return best?.id ?? tabId;
}
