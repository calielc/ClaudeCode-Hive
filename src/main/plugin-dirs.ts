import { readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { hiveDirectory } from "./paths";

/** The file of the former versions, with the plugin directories of all folders. Hive imports from it once for each workspace. */
export function legacyPluginFile(): string {
  return join(hiveDirectory(), "plugins.json");
}

/** The parsed legacy file. A missing file or a file that is not valid JSON gives an empty object. */
export function readLegacyPluginConfig(file = legacyPluginFile()): unknown {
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
 * The plugin paths of the legacy file that apply to a folder. The config is an object. Each key is a folder path (with `~` for the home
 * folder), or `*` for every folder. Each value is a list of directories, or one directory as text. A key applies to
 * its own folder and to every folder inside it. The general entries come first, then the more specific ones.
 * A relative plugin path starts in the folder of its key. Paths that do not exist stay, so an import loses nothing.
 */
export function legacyPluginPaths(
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
      if (!result.includes(full)) {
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

/**
 * The plugin directories that a session of a workspace loads. A path can start with `~` for the home folder, and a
 * relative path starts in the folder of the workspace. A path that does not exist is left out, so a typo never stops
 * a session.
 */
export function existingPluginDirs(
  paths: string[],
  folder: string,
  home: string,
): string[] {
  const result: string[] = [];
  for (const path of paths) {
    const full = expand(path, home, folder);
    if (path.trim() !== "" && isFolderOrZip(full) && !result.includes(full)) {
      result.push(full);
    }
  }
  return result;
}

/** Which paths of a workspace exist, in the same order and with the same rules as {@link existingPluginDirs}. */
export function checkPluginPaths(
  paths: string[],
  folder: string,
  home: string,
): boolean[] {
  return paths.map(
    (path) => path.trim() !== "" && isFolderOrZip(expand(path, home, folder)),
  );
}

/** The paths of a plugin list from a file. A value that is not text is dropped, and one text counts as a list. */
export function parsePluginPaths(value: unknown): string[] {
  const list = typeof value === "string" ? [value] : value;
  return Array.isArray(list)
    ? list.filter((item): item is string => typeof item === "string")
    : [];
}

/** The text of a plugin list file. Empty paths are dropped, and a path that appears twice stays once. */
export function serializePluginPaths(paths: string[]): string {
  const clean = paths
    .map((path) => path.trim())
    .filter((path, index, all) => path !== "" && all.indexOf(path) === index);
  return `${JSON.stringify(clean, null, 2)}\n`;
}
