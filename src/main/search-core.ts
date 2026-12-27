import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { containsFolded, prepareNeedle } from "./fold-search";

/** `<id>.jsonl` or `<id>/subagents/<agent>.jsonl`, relative to the project folder, gives the session id. */
export function sessionIdFromPath(relativePath: string): string | undefined {
  const first = relativePath.split(/[\\/]/).filter(Boolean)[0];
  if (!first) {
    return undefined;
  }
  return first.endsWith(".jsonl") ? first.slice(0, -".jsonl".length) : first;
}

async function jsonlFiles(directory: string): Promise<string[]> {
  const files: string[] = [];
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await jsonlFiles(path)));
    } else if (entry.name.endsWith(".jsonl")) {
      files.push(path);
    }
  }
  return files;
}

/** The ids of the sessions in several project folders whose transcripts contain the text. */
export async function searchDirectories(
  directories: string[],
  text: string,
): Promise<string[]> {
  const needle = prepareNeedle(text);
  const files: { directory: string; file: string }[] = [];
  for (const directory of directories) {
    for (const file of await jsonlFiles(directory)) {
      files.push({ directory, file });
    }
  }
  const ids = new Set<string>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < files.length) {
      const item = files[next];
      next += 1;
      if (item === undefined) {
        break;
      }
      const { directory, file } = item;
      try {
        if (containsFolded(await readFile(file), needle)) {
          const id = sessionIdFromPath(relative(directory, file));
          if (id) {
            ids.add(id);
          }
        }
      } catch {}
    }
  };
  // Four files at a time over all the folders, so the number of files that are open stays small.
  await Promise.all(Array.from({ length: 4 }, worker));
  return [...ids];
}
