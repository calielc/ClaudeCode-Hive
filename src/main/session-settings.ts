import type { SessionSettings } from "../shared/types";

type Json = Record<string, unknown>;

const OUTPUT = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/;
const MODEL = /^(?:Set model to|Kept model as) `?([^`\n]+)/;
const EFFORT = /^(?:Set effort level|Effort level set) to ([a-z]+)/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: The answer of a command can hold color codes of the terminal.
const COLOR_CODE = /\x1b\[[\d;]*m/g;

/** What Claude Code printed for a command such as /model, or an empty text for any other record. */
function commandOutput(json: Json): string {
  const content =
    json.type === "system"
      ? json.content
      : json.type === "user"
        ? (json.message as Json | undefined)?.content
        : undefined;
  return typeof content === "string"
    ? (OUTPUT.exec(content)?.[1] ?? "").replace(COLOR_CODE, "").trim()
    : "";
}

/**
 * The model and the effort that a session uses now, from the end of its transcript. A reply holds both, and /model and
 * /effort print the new value at once, so the newest of the two counts. With the effort "auto", a reply holds the
 * level that Claude Code chose. The setting is still "auto" then.
 */
export function readSettings(lines: string[]): SessionSettings {
  const found: SessionSettings = {};
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? "";
    const isOutput = line.includes("<local-command-stdout>");
    if (!isOutput && !line.includes('"assistant"')) {
      continue;
    }
    let json: Json;
    try {
      json = JSON.parse(line) as Json;
    } catch {
      continue;
    }
    if (json.isSidechain === true) {
      continue;
    }
    if (json.type === "assistant") {
      const model = (json.message as Json | undefined)?.model;
      if (typeof model === "string" && !model.startsWith("<")) {
        found.model ??= model;
      }
      if (typeof json.effort === "string") {
        found.effort ??= json.effort;
      }
      continue;
    }
    const output = commandOutput(json);
    found.model ??= MODEL.exec(output)?.[1];
    const effort = EFFORT.exec(output)?.[1];
    if (effort) {
      // The newest setting. Older ones do not count.
      return {
        model: found.model ?? modelBefore(lines, index),
        effort: effort === "auto" ? "auto" : (found.effort ?? effort),
      };
    }
  }
  return found;
}

/** The model from the records before a line. */
function modelBefore(lines: string[], end: number): string | undefined {
  return readSettings(lines.slice(0, end)).model;
}
