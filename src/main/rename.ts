import {
  appendFileSync,
  closeSync,
  openSync,
  readSync,
  statSync,
  utimesSync,
} from "node:fs";
import { join } from "node:path";
import { SAFE_ID } from "./agents";
import { projectDirectory } from "./paths";

/** True when the file has text and its last line has no line end. It reads one byte, because a transcript can be large. */
function lacksLineEnd(file: string, size: number): boolean {
  if (size === 0) {
    return false;
  }
  const last = Buffer.alloc(1);
  const handle = openSync(file, "r");
  try {
    readSync(handle, last, 0, 1, size - 1);
  } finally {
    closeSync(handle);
  }
  return last.toString("latin1") !== "\n";
}

/**
 * Names a session that has no running process. It adds the two records that `/rename` of Claude Code writes, so
 * Claude Code shows the name too. The time of the file stays, so the session keeps its place in the list.
 * Gives back false when the session has no transcript.
 */
export function renameTranscript(
  folder: string,
  id: string,
  name: string,
): boolean {
  if (!SAFE_ID.test(id)) {
    return false;
  }
  const file = join(projectDirectory(folder), `${id}.jsonl`);
  let start: string;
  let times: { atime: Date; mtime: Date; size: number };
  try {
    times = statSync(file);
    start = lacksLineEnd(file, times.size) ? "\n" : "";
  } catch {
    return false;
  }
  const records = [
    { type: "custom-title", customTitle: name, sessionId: id },
    { type: "agent-name", agentName: name, sessionId: id },
  ];
  appendFileSync(
    file,
    `${start}${records.map((record) => JSON.stringify(record)).join("\n")}\n`,
  );
  utimesSync(file, times.atime, times.mtime);
  return true;
}
