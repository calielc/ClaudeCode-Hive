import { join } from "node:path";
import { resolveFolder } from "./folder-path";
import { hiveDirectory } from "./paths";
import { processAlive, takeLock } from "./workspaces";

/**
 * Several Hives can run at the same time, one for each workspace. The File menu starts another Hive with the folder of
 * its workspace in this argument.
 */
const WORKSPACE_FLAG = "--workspace=";

/** The folder that Hive was started with, or null when there is none or it is not a folder. */
export function workspaceArgument(
  argv: readonly string[],
  home: string,
): string | null {
  const found = argv.findLast((item) => item.startsWith(WORKSPACE_FLAG));
  return found === undefined
    ? null
    : resolveFolder(found.slice(WORKSPACE_FLAG.length), home);
}

/** The arguments of another Hive. `appPath` is the folder of the app, which only an app that is not packaged needs. */
export function instanceArguments(
  folder: string,
  options: { appPath?: string; noSandbox?: boolean } = {},
): string[] {
  return [
    ...(options.appPath === undefined ? [] : [options.appPath]),
    `${WORKSPACE_FLAG}${folder}`,
    ...(options.noSandbox ? ["--no-sandbox"] : []),
  ];
}

/** The name of a workspace in a menu: "~" for the home folder, and "&&" for "&", which marks a menu key. */
export function workspaceLabel(folder: string, home: string): string {
  const inside =
    folder.startsWith(home) && /^[\\/]/.test(folder.slice(home.length));
  const short = inside ? `~${folder.slice(home.length)}` : folder;
  return short.replaceAll("&", "&&");
}

/** A place for the browser data of one running Hive. Without a `directory`, it is the normal place of Electron. */
export interface Profile {
  lock: string;
  directory?: string;
}

/**
 * Takes the first free place for the browser data. Chromium does not let two processes share one. The data holds no
 * settings of Hive, so any free place is good. A Hive that starts with a folder never takes the normal place, which
 * stays free for the next plain start.
 */
export function claimProfile(
  plain: boolean,
  root = hiveDirectory(),
  pid = process.pid,
  alive: (pid: number) => boolean = processAlive,
): Profile {
  const folder = join(root, "instances");
  for (let slot = plain ? 0 : 1; ; slot += 1) {
    const lock = join(folder, `${slot}.lock`);
    if (takeLock(lock, pid, alive).ok) {
      return slot === 0
        ? { lock }
        : { lock, directory: join(folder, String(slot)) };
    }
  }
}
