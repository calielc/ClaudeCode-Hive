import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import type {
  GlobalSettings,
  WorkspaceListItem,
  WorkspaceOpenResult,
  WorkspaceSettings,
} from "@shared/types";
import { movedSessionIds } from "./live-session";
import { hiveDirectory, projectDirectory } from "./paths";
import {
  legacyPluginPaths,
  parsePluginPaths,
  readLegacyPluginConfig,
  serializePluginPaths,
} from "./plugin-dirs";

/**
 * Hive keeps what belongs to a folder that the user opens (a workspace) in its own folder, next to the other files of
 * Hive: `workspace-<hash>-<path>`. The areas are separate files, so a change in one never rewrites another. A lock
 * file says which running Hive owns the workspace, so two Hives never run the same sessions.
 */
const PREFIX = "workspace-";

/** The folder as Hive compares it: absolute and without a closing separator. */
export function normalizeFolder(folder: string): string {
  const full = resolve(folder);
  return full.length > 1 &&
    /[\\/]$/.test(full) &&
    !/^[a-zA-Z]:[\\/]$/.test(full)
    ? full.slice(0, -1)
    : full;
}

/** The longest path part in a name. The end of the path stays, because it says the most. */
const MAX_SLUG = 100;

/** Six characters of a hash of the full path. They keep two folders apart that give the same readable part. */
function pathHash(path: string): string {
  // Windows ignores the case of a path, so the same folder must give the same hash.
  const same = process.platform === "win32" ? path.toLowerCase() : path;
  return createHash("sha1").update(same).digest("hex").slice(0, 6);
}

/** A text as a part of a file name: every group of other characters becomes one dash. */
const slugOf = (text: string): string =>
  text.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");

/** `workspace-<hash>-<full path with dashes>`. The hash identifies the workspace, and the path is there to read. */
export function workspaceName(folder: string): string {
  const path = normalizeFolder(folder);
  const slug = slugOf(path).slice(-MAX_SLUG).replace(/^-+/, "") || "root";
  return `${PREFIX}${pathHash(path)}-${slug}`;
}

/** The name that former versions gave: only the last part of the path, and then the same hash. */
export function formerWorkspaceName(folder: string): string {
  const path = normalizeFolder(folder);
  const slug = slugOf(basename(path)).slice(0, 40) || "root";
  return `${PREFIX}${slug}-${pathHash(path)}`;
}

/** The folder of a workspace. A folder with the former name stays in use until `renameFormerWorkspaces` moves it. */
export function workspaceDirectory(
  folder: string,
  root = hiveDirectory(),
): string {
  const directory = join(root, workspaceName(folder));
  const former = join(root, formerWorkspaceName(folder));
  return !existsSync(directory) && existsSync(former) ? former : directory;
}

/**
 * Gives the workspace folders of former versions their new name. A folder that another running Hive owns keeps its
 * name, and so does one that the system refuses to rename. The next start tries again.
 */
export function renameFormerWorkspaces(
  root = hiveDirectory(),
  pid = process.pid,
  alive: (pid: number) => boolean = processAlive,
): void {
  for (const directory of workspaceDirectories(root)) {
    const { folder } = sanitizeSettings(
      readJson(join(directory, "settings.json")),
    );
    if (
      folder === undefined ||
      basename(directory) !== formerWorkspaceName(folder) ||
      lockedByAnother(join(directory, "lock"), pid, alive)
    ) {
      continue;
    }
    const target = join(root, workspaceName(folder));
    if (existsSync(target)) {
      continue;
    }
    try {
      renameSync(directory, target);
    } catch {
      // `workspaceDirectory` still finds the former name.
    }
  }
}

/** Every workspace folder of Hive, with the full path. */
export function workspaceDirectories(root = hiveDirectory()): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(PREFIX))
      .map((entry) => join(root, entry.name));
  } catch {
    return [];
  }
}

/** The time that a file changed, or 0 when it is not there. */
function changedAt(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

/** True when the path is a folder. A path that does not answer in two seconds, such as an offline network drive, counts as no folder. */
function isFolder(path: string): Promise<boolean> {
  const answer = stat(path).then(
    (item) => item.isDirectory(),
    () => false,
  );
  const timeout = new Promise<boolean>((done) => {
    setTimeout(() => done(false), 2000).unref();
  });
  return Promise.race([answer, timeout]);
}

/**
 * The workspaces that the user visited, the most recently saved first. The time is the later one of the last save of
 * the settings and of the tabs. A folder that is gone, or no longer a folder, is left out. A folder with two workspace
 * folders, for example two spellings of one Windows path, is listed once.
 */
export async function listWorkspaces(
  root = hiveDirectory(),
): Promise<WorkspaceListItem[]> {
  const found = await Promise.all(
    workspaceDirectories(root).map(async (directory) => {
      const settings = join(directory, "settings.json");
      const folder = sanitizeSettings(readJson(settings)).folder;
      if (folder === undefined || !(await isFolder(folder))) {
        return undefined;
      }
      const modified = Math.max(
        changedAt(settings),
        changedAt(join(directory, "tabs.json")),
      );
      return { folder, modified };
    }),
  );
  const byKey = new Map<string, WorkspaceListItem>();
  for (const item of found) {
    if (item === undefined) {
      continue;
    }
    const path = normalizeFolder(item.folder);
    const key = process.platform === "win32" ? path.toLowerCase() : path;
    if ((byKey.get(key)?.modified ?? -1) < item.modified) {
      byKey.set(key, item);
    }
  }
  return [...byKey.values()].sort((a, b) => b.modified - a.modified);
}

// MARK: Files

/** A rename replaces the file in one step, so a reader never sees half a file. */
export function writeFileAtomic(file: string, text: string): void {
  mkdirSync(join(file, ".."), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}

export function writeJson(file: string, value: unknown): void {
  writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** The settings of a workspace that have the right type. A bad value is dropped and takes its default. */
export function sanitizeSettings(value: unknown): Partial<WorkspaceSettings> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Partial<WorkspaceSettings> = {};
  if (typeof value.folder === "string") {
    result.folder = value.folder;
  }
  if (typeof value.layout === "string") {
    result.layout = value.layout;
  }
  if (isNumber(value.splitX)) {
    result.splitX = value.splitX;
  }
  if (isNumber(value.splitY)) {
    result.splitY = value.splitY;
  }
  if (typeof value.themeName === "string" && value.themeName !== "") {
    result.themeName = value.themeName;
  }
  if (isNumber(value.fontSize)) {
    result.fontSize = value.fontSize;
  }
  if (isRecord(value.tags)) {
    result.tags = Object.fromEntries(
      Object.entries(value.tags).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  }
  if (typeof value.sidebarHidden === "boolean") {
    result.sidebarHidden = value.sidebarHidden;
  }
  if (isNumber(value.sidebarWidth)) {
    result.sidebarWidth = value.sidebarWidth;
  }
  if (typeof value.includeSubfolders === "boolean") {
    result.includeSubfolders = value.includeSubfolders;
  }
  return result;
}

export function readWorkspaceSettings(
  folder: string,
  root = hiveDirectory(),
): Partial<WorkspaceSettings> {
  return sanitizeSettings(
    readJson(join(workspaceDirectory(folder, root), "settings.json")),
  );
}

/** Saves some settings. The other settings keep their values, and the folder is written with them. */
export function saveWorkspaceSettings(
  folder: string,
  patch: Partial<WorkspaceSettings>,
  root = hiveDirectory(),
): Partial<WorkspaceSettings> {
  const next = {
    ...readWorkspaceSettings(folder, root),
    ...sanitizeSettings(patch),
    folder: normalizeFolder(folder),
  };
  writeJson(join(workspaceDirectory(folder, root), "settings.json"), next);
  return next;
}

export function readWorkspaceTabs(
  folder: string,
  root = hiveDirectory(),
): unknown {
  return readJson(join(workspaceDirectory(folder, root), "tabs.json")) ?? null;
}

export function saveWorkspaceTabs(
  folder: string,
  tabs: unknown,
  root = hiveDirectory(),
): void {
  if (isRecord(tabs)) {
    writeJson(join(workspaceDirectory(folder, root), "tabs.json"), tabs);
  }
}

export function workspacePluginFile(
  folder: string,
  root = hiveDirectory(),
): string {
  return join(workspaceDirectory(folder, root), "plugins.json");
}

export function readWorkspacePlugins(
  folder: string,
  root = hiveDirectory(),
): string[] {
  return parsePluginPaths(readJson(workspacePluginFile(folder, root)));
}

export function saveWorkspacePlugins(
  folder: string,
  paths: string[],
  root = hiveDirectory(),
): void {
  writeFileAtomic(
    workspacePluginFile(folder, root),
    serializePluginPaths(paths),
  );
}

/** Makes the plugin file when it is missing, so the editor of the system has a file to open. */
export function ensureWorkspacePluginFile(
  folder: string,
  root = hiveDirectory(),
): string {
  const file = workspacePluginFile(folder, root);
  if (!existsSync(file)) {
    saveWorkspacePlugins(folder, [], root);
  }
  return file;
}

// MARK: Global settings

const DEFAULT_GLOBAL: GlobalSettings = {
  lastWorkspace: "",
  defaultTheme: "Tokyo Night",
  dismissedUpdate: "",
};

function globalFile(root: string): string {
  return join(root, "settings.json");
}

export function readGlobal(root = hiveDirectory()): GlobalSettings {
  const value = readJson(globalFile(root));
  const saved = isRecord(value) ? value : {};
  return {
    lastWorkspace:
      typeof saved.lastWorkspace === "string"
        ? saved.lastWorkspace
        : DEFAULT_GLOBAL.lastWorkspace,
    defaultTheme:
      typeof saved.defaultTheme === "string" && saved.defaultTheme !== ""
        ? saved.defaultTheme
        : DEFAULT_GLOBAL.defaultTheme,
    dismissedUpdate:
      typeof saved.dismissedUpdate === "string"
        ? saved.dismissedUpdate
        : DEFAULT_GLOBAL.dismissedUpdate,
  };
}

/** How long a save of the shared settings waits for another Hive. */
const GLOBAL_WAIT_MS = 500;

/** Saves some settings of the whole app. All running Hives share the file, so the save reads it again under a lock. */
export function saveGlobal(
  patch: Partial<GlobalSettings>,
  root = hiveDirectory(),
): GlobalSettings {
  let next = readGlobal(root);
  const save = (): void => {
    next = mergeGlobal(readGlobal(root), patch);
    writeJson(globalFile(root), next);
  };
  if (!withLock(`${globalFile(root)}.lock`, save, GLOBAL_WAIT_MS)) {
    // A lost setting of another Hive is better than a setting that the user cannot save.
    save();
  }
  return next;
}

function mergeGlobal(
  current: GlobalSettings,
  patch: Partial<GlobalSettings>,
): GlobalSettings {
  return {
    lastWorkspace:
      typeof patch.lastWorkspace === "string"
        ? patch.lastWorkspace
        : current.lastWorkspace,
    defaultTheme:
      typeof patch.defaultTheme === "string" && patch.defaultTheme !== ""
        ? patch.defaultTheme
        : current.defaultTheme,
    dismissedUpdate:
      typeof patch.dismissedUpdate === "string"
        ? patch.dismissedUpdate
        : current.dismissedUpdate,
  };
}

// MARK: Import of the former settings

const legacyFile = (root: string): string => join(root, "legacy-settings.json");

/**
 * The former versions kept the settings of all folders in the browser storage. The first start with this version
 * keeps that text in a file and fills the global settings. A workspace that opens later takes what fits it.
 */
export function importLegacy(
  text: string | null,
  root = hiveDirectory(),
): void {
  if (existsSync(globalFile(root)) || existsSync(legacyFile(root))) {
    return;
  }
  let value: unknown;
  try {
    value = text === null ? undefined : JSON.parse(text);
  } catch {
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  writeJson(legacyFile(root), value);
  saveGlobal(
    {
      lastWorkspace:
        typeof value.selectedFolder === "string" ? value.selectedFolder : "",
      defaultTheme: typeof value.themeName === "string" ? value.themeName : "",
      dismissedUpdate:
        typeof value.dismissedUpdate === "string" ? value.dismissedUpdate : "",
    },
    root,
  );
}

/** The settings that a new workspace takes from the former ones: the colour tags, and everything for the folder that was open. */
function seedFromLegacy(
  folder: string,
  root: string,
): Partial<WorkspaceSettings> {
  const value = readJson(legacyFile(root));
  if (!isRecord(value)) {
    return {};
  }
  const old = sanitizeSettings({
    layout: value.layout,
    splitX: value.splitX,
    splitY: value.splitY,
    fontSize: value.fontSize,
    tags: value.tags,
    sidebarHidden: value.sidebarHidden,
    sidebarWidth: value.sidebarWidth,
  });
  const same =
    typeof value.selectedFolder === "string" &&
    normalizeFolder(value.selectedFolder) === normalizeFolder(folder);
  return same ? old : old.tags === undefined ? {} : { tags: old.tags };
}

// MARK: Lock

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

const lockFile = (folder: string, root: string): string =>
  join(workspaceDirectory(folder, root), "lock");

/** A lock file without a pid is one that another Hive writes at this moment, unless it is older than this. */
const HALF_WRITTEN_MS = 2000;

/**
 * Removes the lock of a Hive that no longer runs. Another Hive can do the same at this moment and take the lock, so
 * the file moves away first. If it turns out to be a new lock, it goes back.
 */
function removeStaleLock(
  file: string,
  pid: number,
  stale: number | undefined,
): void {
  const aside = `${file}.${pid}.stale`;
  try {
    renameSync(file, aside);
  } catch {
    // The other Hive was first.
    return;
  }
  const moved = readJson(aside);
  if (isRecord(moved) && isNumber(moved.pid) && moved.pid !== stale) {
    renameSync(aside, file);
  } else {
    rmSync(aside, { force: true });
  }
}

/** Takes a lock file. A lock of a Hive that no longer runs is taken over. */
export function takeLock(
  file: string,
  pid = process.pid,
  alive: (pid: number) => boolean = processAlive,
): { ok: true } | { ok: false; pid: number } {
  mkdirSync(join(file, ".."), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      writeFileSync(file, JSON.stringify({ pid }), { flag: "wx" });
      return { ok: true };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
    }
    const owner = readJson(file);
    const ownerPid =
      isRecord(owner) && isNumber(owner.pid) ? owner.pid : undefined;
    if (ownerPid === pid) {
      return { ok: true };
    }
    if (ownerPid !== undefined && alive(ownerPid)) {
      return { ok: false, pid: ownerPid };
    }
    if (
      ownerPid === undefined &&
      Date.now() - changedAt(file) < HALF_WRITTEN_MS
    ) {
      return { ok: false, pid: 0 };
    }
    removeStaleLock(file, pid, ownerPid);
  }
  return { ok: false, pid: 0 };
}

/** Gives a lock file back. The lock of another process stays. */
export function dropLock(file: string, pid = process.pid): void {
  const owner = readJson(file);
  if (isRecord(owner) && owner.pid === pid) {
    rmSync(file, { force: true });
  }
}

/** Takes the lock of a workspace. */
export function acquireLock(
  folder: string,
  root = hiveDirectory(),
  pid = process.pid,
  alive: (pid: number) => boolean = processAlive,
): { ok: true } | { ok: false; pid: number } {
  return takeLock(lockFile(folder, root), pid, alive);
}

export function releaseLock(
  folder: string,
  root = hiveDirectory(),
  pid = process.pid,
): void {
  dropLock(lockFile(folder, root), pid);
}

/** True when another Hive that still runs owns the workspace. */
export function ownedByAnother(
  folder: string,
  root = hiveDirectory(),
  pid = process.pid,
  alive: (pid: number) => boolean = processAlive,
): boolean {
  return lockedByAnother(lockFile(folder, root), pid, alive);
}

function lockedByAnother(
  file: string,
  pid: number,
  alive: (pid: number) => boolean,
): boolean {
  const owner = readJson(file);
  return (
    isRecord(owner) &&
    isNumber(owner.pid) &&
    owner.pid !== pid &&
    alive(owner.pid)
  );
}

/**
 * The ids of the sessions that have a tab in another Hive that still runs, with the sessions that the processes of
 * those tabs moved to.
 */
export function sessionsOpenElsewhere(
  root = hiveDirectory(),
  pid = process.pid,
  alive: (pid: number) => boolean = processAlive,
): Set<string> {
  const ids = new Set<string>();
  for (const directory of workspaceDirectories(root)) {
    if (!lockedByAnother(join(directory, "lock"), pid, alive)) {
      continue;
    }
    const saved = readJson(join(directory, "tabs.json"));
    if (isRecord(saved) && Array.isArray(saved.tabs)) {
      for (const tab of saved.tabs) {
        if (isRecord(tab) && typeof tab.id === "string") {
          ids.add(tab.id);
        }
      }
    }
  }
  for (const id of movedSessionIds(ids)) {
    ids.add(id);
  }
  return ids;
}

/**
 * Runs a short action while this process holds a lock file, so two Hives never change one file at the same time. It
 * tries again for `waitMs`. If the lock stays taken, it does not run the action and gives back false.
 */
export function withLock(
  file: string,
  action: () => void,
  waitMs = 0,
): boolean {
  const end = Date.now() + waitMs;
  for (;;) {
    let taken = false;
    try {
      taken = takeLock(file).ok;
    } catch {
      // Windows refuses a file that another process deletes at this moment. The next try gets it.
    }
    if (taken) {
      try {
        action();
      } finally {
        dropLock(file);
      }
      return true;
    }
    if (Date.now() >= end) {
      return false;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  }
}

// MARK: Opening

/** The workspaces that this Hive holds. It gives them all back at quit. */
const held = new Set<string>();

export function heldWorkspaces(): string[] {
  return [...held];
}

export function releaseAll(root = hiveDirectory()): void {
  for (const folder of held) {
    releaseLock(folder, root);
  }
  held.clear();
}

export function releaseWorkspace(folder: string, root = hiveDirectory()): void {
  const key = normalizeFolder(folder);
  if (held.delete(key)) {
    releaseLock(key, root);
  }
}

/** What the page needs to know about the processes, to bring back the tabs of a workspace. */
export interface RestoreContext {
  running: ReadonlySet<string>;
  undocked: ReadonlySet<string>;
  /** The sessions that are open in another Hive. They do not come back here. */
  elsewhere?: ReadonlySet<string>;
}

/**
 * The saved tabs, cleaned for this start. A tab stays when its process runs (the page was reloaded) or when its
 * session has a transcript (Hive was restarted), and a restarted session resumes. A tab that was in its own window
 * returns to the tab bar when that window is gone.
 */
export function restorableTabs(
  saved: unknown,
  context: RestoreContext,
): unknown {
  if (!isRecord(saved) || !Array.isArray(saved.tabs)) {
    return null;
  }
  const tabs: unknown[] = [];
  for (const item of saved.tabs) {
    if (!isRecord(item) || typeof item.id !== "string") {
      continue;
    }
    const folder = typeof item.folder === "string" ? item.folder : "";
    if (context.running.has(item.id)) {
      tabs.push(item);
    } else if (
      folder !== "" &&
      !context.elsewhere?.has(item.id) &&
      existsSync(join(projectDirectory(folder), `${item.id}.jsonl`))
    ) {
      tabs.push({ ...item, resume: true });
    }
  }
  const detached = Array.isArray(saved.detached)
    ? saved.detached.filter(
        (id): id is string =>
          typeof id === "string" && context.undocked.has(id),
      )
    : [];
  return { ...saved, tabs, detached };
}

/**
 * Opens a workspace. It takes the lock, imports what the former version kept for this folder, and gives the settings
 * and the tabs. Another running Hive that owns the workspace blocks it.
 */
export function openWorkspace(
  folder: string,
  context: RestoreContext,
  root = hiveDirectory(),
): WorkspaceOpenResult {
  const key = normalizeFolder(folder);
  const lock = acquireLock(key, root);
  if (!lock.ok) {
    return { ok: false, folder: key, pid: lock.pid };
  }
  held.add(key);
  let settings = readWorkspaceSettings(key, root);
  if (!existsSync(join(workspaceDirectory(key, root), "settings.json"))) {
    settings = saveWorkspaceSettings(key, seedFromLegacy(key, root), root);
  }
  if (!existsSync(workspacePluginFile(key, root))) {
    const old = legacyPluginPaths(
      readLegacyPluginConfig(join(root, "plugins.json")),
      key,
      homedir(),
    );
    if (old.length > 0) {
      saveWorkspacePlugins(key, old, root);
    }
  }
  return {
    ok: true,
    folder: key,
    data: {
      settings,
      tabs: restorableTabs(readWorkspaceTabs(key, root), {
        ...context,
        elsewhere: sessionsOpenElsewhere(root),
      }),
    },
  };
}
