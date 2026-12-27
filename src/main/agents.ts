import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { AgentSummary, TranscriptEntry } from "@shared/types";
import { endsWithAnswer, lastModel, parseTranscript } from "./agent-transcript";
import { projectDirectory } from "./paths";
import { readTail } from "./tail";

export const STALE_MS = 15 * 60 * 1000;
export const MAX_BYTES = 6 * 1024 * 1024;
/** Session ids and agent ids are letters, digits and dashes. Anything else could point outside the session folder. */
export const SAFE_ID = /^[A-Za-z0-9-]+$/;

type Json = Record<string, unknown>;

function agentDirectory(folder: string, sessionId: string): string | undefined {
  return SAFE_ID.test(sessionId)
    ? join(projectDirectory(folder), sessionId, "subagents")
    : undefined;
}

/** The sizes to try, from the end of a transcript. The last one reads the whole file. */
const TAIL_STEPS = [64 * 1024, 1024 * 1024, Number.MAX_SAFE_INTEGER];

interface Summary {
  /** The modification time and size of the two files that the summary comes from. */
  key: string;
  description: string;
  agentType: string | undefined;
  model: string | undefined;
  /** True when the meta file or the last message says that the agent is done. */
  done: boolean;
}

/** A session can have hundreds of agents, and the list is polled. So a file is read again only after it changes. */
const summaryCache = new Map<string, Summary>();

/** Reads the end of a transcript, and more of it only while no model shows. */
async function readEnd(
  transcript: string,
): Promise<{ model: string | undefined; answered: boolean }> {
  let text = "";
  let model: string | undefined;
  for (const bytes of TAIL_STEPS) {
    const tail = await readTail(transcript, bytes);
    text = tail.text;
    model = lastModel(text);
    if (model !== undefined || tail.complete) {
      break;
    }
  }
  return { model, answered: endsWithAnswer(text) };
}

async function summarize(
  transcript: string,
  metaFile: string,
  key: string,
): Promise<Summary> {
  const cached = summaryCache.get(transcript);
  if (cached && cached.key === key) {
    return cached;
  }
  const meta = JSON.parse(await readFile(metaFile, "utf8")) as Json;
  const agentType =
    typeof meta.agentType === "string" ? meta.agentType : undefined;
  const { model, answered } = await readEnd(transcript);
  const summary = {
    key,
    description:
      typeof meta.description === "string"
        ? meta.description
        : (agentType ?? "Agent"),
    agentType,
    model,
    done: meta.finished === true || answered,
  };
  summaryCache.set(transcript, summary);
  return summary;
}

/** All agents of a session, running and done, in the order they started. */
export async function listAgents(
  folder: string,
  sessionId: string,
): Promise<AgentSummary[]> {
  const directory = agentDirectory(folder, sessionId);
  if (!directory) {
    return [];
  }
  let names: string[];
  try {
    names = await readdir(directory);
  } catch {
    return [];
  }
  const found: { agent: AgentSummary; started: number }[] = [];
  for (const name of names.filter((item) => item.endsWith(".meta.json"))) {
    const id = name.slice(0, -".meta.json".length);
    try {
      const transcript = join(directory, `${id}.jsonl`);
      const info = await stat(transcript);
      const metaFile = join(directory, name);
      const metaInfo = await stat(metaFile);
      const { description, agentType, model, done } = await summarize(
        transcript,
        metaFile,
        `${info.mtimeMs}:${info.size}:${metaInfo.mtimeMs}:${metaInfo.size}`,
      );
      const quiet = Date.now() - info.mtimeMs > STALE_MS;
      found.push({
        agent: {
          id,
          description,
          agentType,
          model,
          running: !done && !quiet,
          updated: info.mtimeMs,
        },
        started: info.birthtimeMs || info.ctimeMs,
      });
    } catch {}
  }
  return found
    .sort((left, right) => left.started - right.started)
    .map((item) => item.agent);
}

const transcriptCache = new Map<
  string,
  { modified: number; entries: TranscriptEntry[] }
>();

/** Forgets the transcript of an agent, when no view shows it. */
export function releaseAgentTranscript(agentId: string): void {
  const name = `agent-${agentId.replace(/^agent-/, "")}.jsonl`;
  for (const file of transcriptCache.keys()) {
    if (basename(file) === name) {
      transcriptCache.delete(file);
    }
  }
}

/** The readable transcript of one agent. A file that is too large returns its last part. */
export async function readAgentTranscript(
  folder: string,
  sessionId: string,
  agentId: string,
): Promise<TranscriptEntry[]> {
  const directory = agentDirectory(folder, sessionId);
  if (!directory || !SAFE_ID.test(agentId)) {
    return [];
  }
  const file = join(directory, `agent-${agentId.replace(/^agent-/, "")}.jsonl`);
  try {
    const info = await stat(file);
    const cached = transcriptCache.get(file);
    if (cached && cached.modified === info.mtimeMs) {
      return cached.entries;
    }
    const entries = parseTranscript((await readTail(file, MAX_BYTES)).text);
    transcriptCache.set(file, { modified: info.mtimeMs, entries });
    return entries;
  } catch {
    return [];
  }
}
