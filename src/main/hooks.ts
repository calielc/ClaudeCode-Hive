import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { HooksStatus } from "@shared/types";
import {
  hooksStatusOf,
  type Json,
  mergeSettings,
  parseSettingsText,
} from "./hooks-settings";
import { claudeDirectory, hiveDirectory } from "./paths";
import hookScript from "./scripts/hook.cjs?raw";
import tapScript from "./scripts/statusline-tap.cjs?raw";
import { writeFileAtomic } from "./workspaces";

const settingsFile = (): string => join(claudeDirectory(), "settings.json");
const hookFile = (): string => join(hiveDirectory(), "hook.cjs");
const tapFile = (): string => join(hiveDirectory(), "statusline-tap.cjs");

/** A missing file counts as empty settings. A file that is not valid JSON gives `invalid`. */
function readSettingsFile(): { settings: Json; invalid: boolean } {
  try {
    return parseSettingsText(readFileSync(settingsFile(), "utf8"));
  } catch {
    return { settings: {}, invalid: false };
  }
}

const readSettings = (): Json => readSettingsFile().settings;

/** A `node` that Claude Code can run. Hooks run often, so real Node (fast start) is better than Electron as Node. */
function findNode(): string | undefined {
  try {
    if (process.platform === "win32") {
      return (
        execFileSync("where", ["node"], { encoding: "utf8" }).split(
          /\r?\n/,
        )[0] || undefined
      );
    }
    const shell = process.env.SHELL || "/bin/sh";
    return (
      execFileSync(shell, ["-l", "-c", "command -v node"], {
        encoding: "utf8",
        timeout: 5000,
      }).trim() || undefined
    );
  } catch {
    return undefined;
  }
}

/** The command that runs a script: Node when it exists, else this app's own binary as Node. */
function runner(): string {
  const node = findNode();
  if (node) {
    return `"${node}"`;
  }
  return `ELECTRON_RUN_AS_NODE=1 "${process.execPath}"`;
}

export function hooksStatus(): HooksStatus {
  return hooksStatusOf(readSettings());
}

/**
 * Installs the status hooks and the usage status line wrapper into the Claude Code settings.
 * It saves a backup first, replaces the hooks of the older Python version, and is safe to run again.
 * A settings file that is not valid JSON stays as it is, and the answer says why.
 */
export function installHooks(): HooksStatus {
  const { settings, invalid } = readSettingsFile();
  if (invalid) {
    return {
      ...hooksStatus(),
      error:
        "The settings file of Claude Code is not valid JSON. Fix it, then install again.",
    };
  }
  mkdirSync(hiveDirectory(), { recursive: true });
  writeFileSync(hookFile(), hookScript);
  writeFileSync(tapFile(), tapScript);
  chmodSync(hookFile(), 0o755);
  chmodSync(tapFile(), 0o755);

  // The first backup holds the settings from before Hive. Later installs keep it.
  const backup = `${settingsFile()}.bak-hive`;
  if (existsSync(settingsFile()) && !existsSync(backup)) {
    copyFileSync(settingsFile(), backup);
  }

  const { settings: merged, originalStatusLine } = mergeSettings(settings, {
    runner: runner(),
    hookFile: hookFile(),
    tapFile: tapFile(),
  });
  if (originalStatusLine !== undefined) {
    writeFileSync(
      join(hiveDirectory(), "statusline-original.txt"),
      originalStatusLine,
    );
  }

  mkdirSync(claudeDirectory(), { recursive: true });
  writeFileAtomic(settingsFile(), `${JSON.stringify(merged, null, 2)}\n`);
  return hooksStatus();
}
