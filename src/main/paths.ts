import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

export function claudeDirectory(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** Where Hive keeps its own files: status of sessions, usage limits, hook scripts. */
export function hiveDirectory(): string {
  return join(homedir(), ".claude-sessions");
}

/** Claude Code names a project directory after the path, with every character that is not a letter or digit turned into "-". */
export function projectDirectory(folder: string): string {
  return join(claudeDirectory(), "projects", projectName(folder));
}

function projectName(folder: string): string {
  return folder.replace(/[^a-zA-Z0-9]/g, "-");
}

/** Windows ignores the case of a path, so the names of its project directories can differ in case only. */
const sameCase = (name: string): string =>
  process.platform === "win32" ? name.toLowerCase() : name;

/**
 * True when a project directory can belong to a sub folder of the folder. The name alone does not tell: `code/diff`
 * and `code-diff` give the same name. `sessionStartFolder` finds the real folder.
 */
export function maybeSubfolderProject(folder: string, name: string): boolean {
  const own = sameCase(projectName(folder));
  const prefix = own.endsWith("-") ? own : `${own}-`;
  const other = sameCase(name);
  return other !== own && other.startsWith(prefix);
}

/** True when `folder` is below `parent`, at any depth. */
export function isSubfolder(parent: string, folder: string): boolean {
  const path = relative(parent, folder);
  return (
    path !== "" &&
    path !== ".." &&
    !path.startsWith(`..${sep}`) &&
    !isAbsolute(path)
  );
}

/**
 * The folder that a session started in. The working directory of a session can move to a sub folder, but its
 * transcript stays in the project directory of the start. So walk up to the folder that gives that name.
 */
export function sessionStartFolder(
  workingDirectory: string,
  name: string,
): string | undefined {
  let current = workingDirectory;
  for (;;) {
    if (sameCase(projectName(current)) === sameCase(name)) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

/**
 * The name of the git repository that holds the working directory. A session can run in a sub folder,
 * so walk up to the folder that has `.git`. Without one, use the folder's own name.
 */
export function repoName(workingDirectory: string): string {
  return basename(repoPath(workingDirectory));
}

/** The folder of the git repository that holds the working directory, or the working directory itself. */
export function repoPath(workingDirectory: string): string {
  const home = homedir();
  let current = workingDirectory;
  while (dirname(current) !== current && current !== home) {
    if (existsSync(join(current, ".git"))) {
      return current;
    }
    current = dirname(current);
  }
  return workingDirectory;
}
