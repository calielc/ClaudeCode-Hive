import { appendFileSync, readFileSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { SAFE_ID } from "./agents";
import { projectDirectory } from "./paths";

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
  let text: string;
  let times: { atime: Date; mtime: Date };
  try {
    times = statSync(file);
    text = readFileSync(file, "utf8");
  } catch {
    return false;
  }
  const records = [
    { type: "custom-title", customTitle: name, sessionId: id },
    { type: "agent-name", agentName: name, sessionId: id },
  ];
  const start = text && !text.endsWith("\n") ? "\n" : "";
  appendFileSync(
    file,
    `${start}${records.map((record) => JSON.stringify(record)).join("\n")}\n`,
  );
  utimesSync(file, times.atime, times.mtime);
  return true;
}
