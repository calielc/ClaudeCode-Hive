import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { PluginEntry, PluginEntryCheck } from "@shared/types";
import { hiveDirectory } from "./paths";

/** The file where the user lists the plugin directories for each folder. */
export function pluginConfigFile(): string {
  return join(hiveDirectory(), "plugins.json");
}

const TEMPLATE = `{
  "*": [],
  "~/code/my-project": ["~/plugins/my-plugin"]
}
`;

/** Makes the file with an example when it does not exist yet. Gives back its path. */
export function ensurePluginConfig(file = pluginConfigFile()): string {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, TEMPLATE);
  }
  return file;
}

/** The parsed file. A missing file or a file that is not valid JSON gives an empty object, so a typo never stops a session. */
export function readPluginConfig(file = pluginConfigFile()): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function expand(path: string, home: string, base: string): string {
  const text = path.trim();
  if (text === "~") {
    return home;
  }
  if (/^~[\\/]/.test(text)) {
    return join(home, text.slice(2));
  }
  return isAbsolute(text) ? resolve(text) : resolve(base, text);
}

function isFolderOrZip(path: string): boolean {
  try {
    const stat = statSync(path);
    return stat.isDirectory() || (stat.isFile() && /\.zip$/i.test(path));
  } catch {
    return false;
  }
}

function isSameOrInside(folder: string, parent: string): boolean {
  return (
    folder === parent ||
    folder.startsWith(parent.endsWith(sep) ? parent : parent + sep)
  );
}

/**
 * The plugin directories for a folder. The config is an object. Each key is a folder path (with `~` for the home
 * folder), or `*` for every folder. Each value is a list of directories, or one directory as text. A key applies to
 * its own folder and to every folder inside it. The general entries come first, then the more specific ones.
 * A relative plugin path starts in the folder of its key. A path that does not exist is left out.
 */
export function pluginDirsFor(
  config: unknown,
  folder: string,
  home: string,
): string[] {
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    return [];
  }
  const target = resolve(folder);
  const matches: { depth: number; base: string; paths: string[] }[] = [];
  for (const [key, value] of Object.entries(config)) {
    const base = key === "*" ? home : expand(key, home, home);
    if (key !== "*" && !isSameOrInside(target, base)) {
      continue;
    }
    const list = typeof value === "string" ? [value] : value;
    if (!Array.isArray(list)) {
      continue;
    }
    matches.push({
      depth: key === "*" ? 0 : base.length + 1,
      base,
      paths: list.filter((item): item is string => typeof item === "string"),
    });
  }
  matches.sort((a, b) => a.depth - b.depth);
  const result: string[] = [];
  for (const match of matches) {
    for (const path of match.paths) {
      const full = expand(path, home, match.base);
      if (isFolderOrZip(full) && !result.includes(full)) {
        result.push(full);
      }
    }
  }
  return result;
}

/** The `--plugin-dir` flags for a shell command line, with each path quoted for the shell. */
export function pluginFlags(dirs: string[], windows: boolean): string {
  return dirs
    .map((dir) =>
      windows
        ? `--plugin-dir "${dir}"`
        : `--plugin-dir '${dir.replaceAll("'", "'\\''")}'`,
    )
    .join(" ");
}

/** The lines of the file for the settings dialog. A value that is not text is dropped. */
export function parsePluginEntries(config: unknown): PluginEntry[] {
  if (typeof config !== "object" || config === null || Array.isArray(config)) {
    return [];
  }
  return Object.entries(config).map(([folder, value]) => {
    const list = typeof value === "string" ? [value] : value;
    return {
      folder,
      plugins: Array.isArray(list)
        ? list.filter((item): item is string => typeof item === "string")
        : [],
    };
  });
}

/**
 * The text of the file for the lines of the settings dialog. Empty paths are dropped, and a folder that appears
 * twice becomes one key. A line without a folder is dropped.
 */
export function serializePluginEntries(entries: PluginEntry[]): string {
  const config: Record<string, string[]> = {};
  for (const entry of entries) {
    const folder = entry.folder.trim();
    if (folder === "") {
      continue;
    }
    const plugins = entry.plugins.map((path) => path.trim()).filter(Boolean);
    config[folder] = [...(config[folder] ?? []), ...plugins];
  }
  return `${JSON.stringify(config, null, 2)}\n`;
}

/** Which paths of each line exist. A plugin path is relative to the folder of its line, as in {@link pluginDirsFor}. */
export function checkPluginEntries(
  entries: PluginEntry[],
  home: string,
): PluginEntryCheck[] {
  return entries.map((entry) => {
    const all = entry.folder.trim() === "*";
    const base = all ? home : expand(entry.folder, home, home);
    return {
      folderOk: all || isFolder(base),
      pluginsOk: entry.plugins.map(
        (path) => path.trim() !== "" && isFolderOrZip(expand(path, home, base)),
      ),
    };
  });
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
