import { execFile, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  AppInit,
  GlobalSettings,
  MenuEntry,
  OpenTabRef,
  PtyAttachOptions,
  Reminder,
  WorkspaceSettings,
} from "@shared/types";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  screen,
  shell,
  Tray,
} from "electron";
import { autoUpdater } from "electron-updater";
import { cleanName, commandLine } from "../shared/session-commands";
import {
  listAgents,
  readAgentTranscript,
  releaseAgentTranscript,
} from "./agents";
import { listBackground, readBackgroundDetail } from "./background";
import { isAppUrl, isOpenable } from "./external-url";
import { resolveFolder } from "./folder-path";
import { hooksStatus, installHooks } from "./hooks";
import {
  claimProfile,
  instanceArguments,
  workspaceArgument,
  workspaceLabel,
} from "./instance";
import { isSessionRunning, liveSessionId } from "./live-session";
import { dotIcon, menuTemplate } from "./native-menu";
import { hiveDirectory } from "./paths";
import { checkPluginPaths } from "./plugin-dirs";
import { PtyManager } from "./pty";
import { isReminderInput, ReminderStore } from "./reminders";
import { renameTranscript } from "./rename";
import { searchSessions } from "./search";
import {
  isInstalled,
  otherHiveRuns,
  otherHiveRunsNow,
  type WindowsInstaller,
  windowsInstaller,
} from "./self-update";
import { forgetTitle, readStates, scan } from "./sessions";
import { listShells, readShellOutput } from "./shells";
import { readUsage, readWaitingInfo, StatusMonitor } from "./status";
import {
  eraseSession,
  forgetOwnTemporary,
  forgetTemporary,
  keepSession,
  markExisting,
  markTemporary,
  sweepTemporary,
} from "./temporary";
import { FILES_URL, RELEASES_URL, UpdateChecker } from "./update-check";
import { closedWindowAction } from "./window-close";
import {
  dropLock,
  ensureWorkspacePluginFile,
  heldWorkspaces,
  importLegacy,
  listWorkspaces,
  normalizeFolder,
  openWorkspace,
  ownedByAnother,
  readGlobal,
  readWorkspacePlugins,
  readWorkspaceSettings,
  releaseAll,
  releaseWorkspace,
  renameFormerWorkspaces,
  saveGlobal,
  saveWorkspacePlugins,
  saveWorkspaceSettings,
  saveWorkspaceTabs,
  sessionsOpenElsewhere,
  workspaceDirectory,
} from "./workspaces";

const isMac = process.platform === "darwin";
const mainWindows = new Set<BrowserWindow>();
const undocked = new Map<string, BrowserWindow>();
/** Ids of undocked windows that a dock request is closing. A close without a request closes the session. */
const dockRequests = new Set<string>();
/** True once the app quits, so the windows that close with it do not close their sessions. */
let quitting = false;
let openTabs: OpenTabRef[] = [];
/** The workspace that the main window shows. An undocked window follows its settings. */
let activeWorkspace = homedir();
/**
 * The folder that a page opens at its start: first the one of the `--workspace` argument, then the one that is open.
 * A reload must not read the last workspace, because another running Hive can have changed it.
 */
let startFolder = workspaceArgument(process.argv, homedir());

function iconPath(): string {
  return join(__dirname, "../../build/icon.png");
}

function loadRenderer(window: BrowserWindow, hash = ""): void {
  const url = process.env.ELECTRON_RENDERER_URL;
  if (url) {
    void window.loadURL(`${url}#${hash}`);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"), { hash });
  }
}

/** Opens a web link in the default browser of the system. `HIVE_OPEN_LOG` writes the link to a file instead, for tests. */
function openExternal(url: string): void {
  if (!isOpenable(url)) {
    return;
  }
  if (process.env.HIVE_OPEN_LOG) {
    appendFileSync(process.env.HIVE_OPEN_LOG, `${url}\n`);
    return;
  }
  void shell.openExternal(url);
}

function baseWindow(
  options: Electron.BrowserWindowConstructorOptions,
): BrowserWindow {
  const window = new BrowserWindow({
    backgroundColor: "#1a1b26",
    icon: nativeImage.createFromPath(iconPath()),
    // Terminals must keep running when the window is covered, so the page is not throttled in the background.
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  // A link never opens a window of the app. A new window would have no browser session, so a login page asks to log in again.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (
      !isAppUrl(
        url,
        process.env.ELECTRON_RENDERER_URL,
        pathToFileURL(join(__dirname, "../renderer/index.html")).href,
      )
    ) {
      event.preventDefault();
      openExternal(url);
    }
  });
  // Chromium can keep Ctrl+Tab for itself on some systems, so the page never gets the key. The main process sees it first.
  window.webContents.on("before-input-event", (event, input) => {
    if (
      input.type === "keyDown" &&
      input.key === "Tab" &&
      input.control &&
      !input.meta &&
      !input.alt
    ) {
      event.preventDefault();
      window.webContents.send("shortcut:cycle", input.shift);
    }
  });
  return window;
}

/**
 * Looks for a newer release now and then. It runs in an installed app only. `HIVE_UPDATE_URL` points it at another
 * address, with `HIVE_UPDATE_DELAY_MS`, `HIVE_UPDATE_INTERVAL_MS` and `HIVE_UPDATE_RETRY_MS`, for tests. `HIVE_UPDATE_CURRENT_VERSION` replaces the version of the app, because an app that is not installed
 * reports the version of Electron, or "0.0" on Linux. `HIVE_UPDATE_LOG` writes
 * a line for each step to a file.
 */
let updates: UpdateChecker | undefined;
let installer: WindowsInstaller | undefined;
let installing = false;
/** True once the installer runs. It waits only about a second for Hive to close. */
let restarting = false;

/** Asks the user, then closes Hive, installs the version that is ready and starts Hive again. */
async function installUpdate(window: BrowserWindow | null): Promise<void> {
  const version = updates?.available?.ready && updates.available.version;
  if (!installer || !version || installing) {
    return;
  }
  installing = true;
  const ask = (options: Electron.MessageBoxOptions) =>
    window
      ? dialog.showMessageBox(window, options)
      : dialog.showMessageBox(options);
  try {
    // The installer ends every Hive that runs from its folder, with the sessions in it.
    if (await otherHiveRuns(process.execPath)) {
      await ask({
        type: "info",
        message: "Another Hive is open",
        detail: `Close the other Hive first, because the installer ends it with its sessions. Version ${version} also installs when you close the last Hive.`,
      });
      return;
    }
    const running = ptys.runningIds().length;
    if (running > 0) {
      const { response } = await ask({
        type: "warning",
        buttons: ["Restart and update", "Cancel"],
        defaultId: 1,
        cancelId: 1,
        message: `Restart Hive to install version ${version}?`,
        detail: `${running === 1 ? "1 session runs and will end" : `${running} sessions run and will end`}. Work in progress stops. Your tabs come back after the restart, and each session with a transcript resumes. A temporary session is deleted.`,
      });
      if (response !== 0) {
        return;
      }
    }
    restarting = true;
    installer.installOnQuit(false);
    installer.install();
  } finally {
    installing = false;
  }
}

function startUpdateChecks(): void {
  const url =
    process.env.HIVE_UPDATE_URL ?? (app.isPackaged ? RELEASES_URL : "");
  if (!url) {
    return;
  }
  const logFile = process.env.HIVE_UPDATE_LOG;
  try {
    if (app.isPackaged && isInstalled(process.execPath)) {
      installer = windowsInstaller(autoUpdater);
    }
  } catch {
    // The notice still shows, with a link to the page of the release.
  }
  updates = new UpdateChecker({
    current: process.env.HIVE_UPDATE_CURRENT_VERSION ?? app.getVersion(),
    url,
    wanted: isMac
      ? (name) => name.endsWith(".dmg")
      : (name) => name === "latest.yml",
    filePrefix: process.env.HIVE_UPDATE_URL ? "" : FILES_URL,
    installer,
    delayMs: Number(process.env.HIVE_UPDATE_DELAY_MS) || undefined,
    intervalMs: Number(process.env.HIVE_UPDATE_INTERVAL_MS) || undefined,
    retryMs: Number(process.env.HIVE_UPDATE_RETRY_MS) || undefined,
    log: logFile
      ? (message) =>
          appendFileSync(
            logFile,
            `${new Date().toISOString()} ${message}
`,
          )
      : undefined,
    onFound: (info) => broadcast("update:available", info),
  });
  updates.start();
}

function broadcast(channel: string, ...args: unknown[]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
      window.webContents.send(channel, ...args);
    }
  }
}

/** The title of the main window: "Hive: " and the whole path of the open workspace. */
function mainTitle(): string {
  return `Hive: ${activeWorkspace}`;
}

function updateMainTitles(): void {
  const title = mainTitle();
  for (const window of mainWindows) {
    if (!window.isDestroyed()) {
      window.setTitle(title);
    }
  }
  updateTrayTooltip();
}

function createMainWindow(): BrowserWindow {
  const window = baseWindow({
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 500,
    title: mainTitle(),
  });
  mainWindows.add(window);
  // The page has its own title, so the window keeps the title that names the workspace.
  window.on("page-title-updated", (event) => event.preventDefault());
  window.on("closed", () => mainWindows.delete(window));
  loadRenderer(window);
  return window;
}

function undock(id: string, title: string): void {
  const existing = undocked.get(id);
  if (existing) {
    existing.focus();
    return;
  }
  const window = baseWindow({ width: 900, height: 600, title });
  undocked.set(id, window);
  // Open on another display when there is one.
  const main = [...mainWindows][0];
  if (main) {
    const others = screen
      .getAllDisplays()
      .filter(
        (display) =>
          display.id !== screen.getDisplayMatching(main.getBounds()).id,
      );
    if (others.length > 0) {
      const area = others[0]?.workArea ?? screen.getPrimaryDisplay().workArea;
      window.setBounds({
        x: area.x + 80,
        y: area.y + 80,
        width: 900,
        height: 600,
      });
    }
  }
  window.on("closed", () => {
    undocked.delete(id);
    const dockRequested = dockRequests.delete(id);
    const action = closedWindowAction(quitting, dockRequested);
    if (action === "dock") {
      broadcast("windows:docked-back", id);
    } else if (action === "close") {
      broadcast("windows:closed", id);
    }
  });
  loadRenderer(window, `/terminal/${id}?title=${encodeURIComponent(title)}`);
}

const ptys = new PtyManager(
  (id, data) => broadcast("pty:data", id, data),
  (exit) => {
    // The process needs a moment to close its files.
    setTimeout(() => forgetTemporary(exit.id), 2000);
    broadcast("pty:exit", exit);
  },
  (branch) => broadcast("pty:branched", branch),
  (move) => broadcast("pty:moved", move),
  // A tab in its own window keeps its id. Its window is tied to it.
  (id) => !undocked.has(id),
);

function reveal(id: string): void {
  const target = undocked.get(id) ?? [...mainWindows][0];
  if (target) {
    target.show();
    target.focus();
  }
  broadcast("windows:reveal", id);
}

// A toast that nothing refers to can be collected before the user presses a button on it.
const liveToasts = new Set<Notification>();

/** A toast for a session. A permission question gets Yes and No buttons that answer in the terminal. */
function notify(id: string, body: string, permission = false): void {
  const tab = openTabs.find((item) => item.id === id);
  if (
    !tab ||
    BrowserWindow.getAllWindows().some((window) => window.isFocused()) ||
    !Notification.isSupported()
  ) {
    return;
  }
  const notification = new Notification({
    title: tab.title,
    body,
    ...(permission
      ? {
          actions: [
            { type: "button" as const, text: "Yes" },
            { type: "button" as const, text: "No" },
          ],
        }
      : {}),
  });
  liveToasts.add(notification);
  notification.on("click", () => reveal(id));
  notification.on("action", (_event, index) => {
    // Answer only while the session still waits for this question. Else the key would land in a later prompt.
    void readWaitingInfo(id).then((info) => {
      if (!info?.permission) {
        return;
      }
      // 1 picks Yes in the permission list. Escape says No.
      ptys.write(id, index === 0 ? "1" : "\x1b");
    });
  });
  notification.on("close", () => liveToasts.delete(notification));
  notification.show();
}

// A reminder never moves the focus. The page shows a toast, and a system notification adds to it when no Hive window
// is in front. A click on the notification brings Hive forward, because the user asked for that.
function notifyReminder(reminder: Reminder): void {
  if (
    BrowserWindow.getAllWindows().some((window) => window.isFocused()) ||
    !Notification.isSupported()
  ) {
    return;
  }
  const notification = new Notification({
    title: reminder.title,
    body: "Time to come back to this session",
  });
  liveToasts.add(notification);
  notification.on("click", () => {
    const window = [...mainWindows][0] ?? createMainWindow();
    window.show();
    window.focus();
    broadcast("reminders:open", {
      id: reminder.id,
      folder: reminder.folder,
      workspace: reminder.workspace,
      title: reminder.title,
    });
  });
  notification.on("close", () => liveToasts.delete(notification));
  notification.show();
}

const reminders = new ReminderStore(
  (fired) => {
    for (const reminder of fired) {
      notifyReminder(reminder);
    }
  },
  (list) => broadcast("reminders:changed", list),
  Number(process.env.HIVE_REMINDER_TICK_MS) || 15_000,
  undefined,
  (reminder) => ownedByAnother(reminder.workspace ?? reminder.folder),
);

const monitor = new StatusMonitor((id, previous, next) => {
  if (next === "waiting" && previous !== "waiting") {
    void readWaitingInfo(id).then((info) =>
      notify(
        id,
        info?.message ?? "Needs your input",
        info?.permission ?? false,
      ),
    );
  } else if (next === "ready" && previous === "working") {
    notify(id, "Finished");
  }
});

let tray: Tray | undefined;
let waitingCount = 0;

/** Each running Hive has its own tray icon, so the tooltip names the workspace. */
function updateTrayTooltip(): void {
  const waiting = waitingCount > 0 ? `\n${waitingCount} waiting for you` : "";
  tray?.setToolTip(`${mainTitle()}${waiting}`);
}

/** The tray icon opens Hive. Its tooltip, the taskbar badge and the dock badge show how many sessions wait for you. */
function createTray(): void {
  tray = new Tray(
    nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }),
  );
  updateTrayTooltip();
  const showHive = (): void => {
    const window = [...mainWindows][0] ?? createMainWindow();
    window.show();
    window.focus();
  };
  tray.on("click", showHive);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show Hive", click: showHive },
      { label: "Quit", role: "quit" },
    ]),
  );
}

function showWaiting(count: number, badge: string): void {
  waitingCount = count;
  updateTrayTooltip();
  if (process.platform === "win32") {
    const image =
      count > 0 && badge ? nativeImage.createFromDataURL(badge) : null;
    for (const window of mainWindows) {
      window.setOverlayIcon(image, count > 0 ? `${count} waiting for you` : "");
    }
  } else {
    app.setBadgeCount(count);
  }
}

/** A page can save only in a workspace that this Hive owns. */
function holds(folder: string): boolean {
  return heldWorkspaces().includes(normalizeFolder(folder));
}

function restoreContext() {
  return {
    running: new Set(ptys.runningIds()),
    undocked: new Set(undocked.keys()),
  };
}

/** Opens a workspace for the main window and remembers it for the next start. */
function enterWorkspace(folder: string) {
  const result = openWorkspace(folder, restoreContext());
  if (result.ok) {
    activeWorkspace = result.folder;
    startFolder = result.folder;
    saveGlobal({ lastWorkspace: result.folder });
    updateMainTitles();
    void refreshWorkspaceMenu();
    broadcast("workspace:settings", result.data.settings);
  } else if (heldWorkspaces().length === 0) {
    // A new window whose workspace is taken shows the notice, and its title names that workspace.
    activeWorkspace = result.folder;
    updateMainTitles();
    void refreshWorkspaceMenu();
  }
  return result;
}

/** What a page reads at its start. An undocked window only reads the settings of the open workspace. */
function appInit(request: {
  readonly?: boolean;
  legacy?: string | null;
}): AppInit {
  if (request?.readonly) {
    return {
      global: readGlobal(),
      open: {
        ok: true,
        folder: activeWorkspace,
        data: { settings: readWorkspaceSettings(activeWorkspace), tabs: null },
      },
    };
  }
  importLegacy(request?.legacy ?? null);
  const global = readGlobal();
  const folder = startFolder ?? (global.lastWorkspace || homedir());
  const open = enterWorkspace(folder);
  return { global: readGlobal(), open };
}

/** The page does not wait for a change of the reminders, so a failure shows here. */
function changeReminders(change: () => void): void {
  try {
    change();
  } catch (error) {
    dialog.showErrorBox(
      "Hive cannot save the reminder",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** True when the session has a tab in another running Hive. It tells the user so. */
async function refuseOpenElsewhere(
  sender: Electron.WebContents,
  id: string,
  detail: string,
): Promise<boolean> {
  if (!sessionsOpenElsewhere().has(id)) {
    return false;
  }
  const window = BrowserWindow.fromWebContents(sender);
  const options = {
    type: "info" as const,
    message: "This session is open in another Hive",
    detail,
  };
  await (window
    ? dialog.showMessageBox(window, options)
    : dialog.showMessageBox(options));
  return true;
}

async function tell(
  sender: Electron.WebContents,
  message: string,
  detail: string,
): Promise<void> {
  const window = BrowserWindow.fromWebContents(sender);
  const options = { type: "info" as const, message, detail };
  await (window
    ? dialog.showMessageBox(window, options)
    : dialog.showMessageBox(options));
}

/** Opens the right-click menu of a session as a menu of the system. */
function popupMenu(
  sender: Electron.WebContents,
  sessionId: string,
  entries: MenuEntry[],
  point: { x: number; y: number },
): void {
  const window = BrowserWindow.fromWebContents(sender);
  if (!window) {
    return;
  }
  const template = menuTemplate(
    entries,
    (action) => {
      if (!sender.isDestroyed()) {
        sender.send("menu:pick", sessionId, action);
      }
    },
    tagIcon,
  );
  Menu.buildFromTemplate(template).popup({
    window,
    // The system takes whole pixels only.
    x: Math.round(point.x),
    y: Math.round(point.y),
  });
}

/** Runs a command from the right-click menu of a session, such as a rename. */
async function runCommand(
  sender: Electron.WebContents,
  folder: string,
  id: string,
  command: string,
  { name = "", promptEmpty }: { name?: string; promptEmpty: boolean },
): Promise<boolean> {
  const line = commandLine(command, name);
  if (!line) {
    return false;
  }
  if (ptys.runningIds().includes(id)) {
    const states = await readStates();
    const live = await liveSessionId(id);
    // Typed keys answer a question of Claude Code, and the Enter accepts it.
    if ((states.get(live) ?? states.get(id)) === "waiting") {
      await tell(
        sender,
        "Claude is waiting for your answer",
        "Answer it first, and then run the command again.",
      );
      return false;
    }
    const result = ptys.command(id, line, promptEmpty);
    if (result === "draft") {
      await tell(
        sender,
        "Hive cannot type the command now",
        "The prompt holds unsent text, or a panel is open. Send or clear the text, or close the panel. Then run the command again.",
      );
    }
    return result === "sent";
  }
  if (
    command !== "rename" ||
    (await refuseOpenElsewhere(sender, id, "Rename it there."))
  ) {
    return false;
  }
  // A running process writes its own name again, so the new one does not stay.
  if (await isSessionRunning(id)) {
    await tell(
      sender,
      "This session is running outside this window",
      "Rename it there.",
    );
    return false;
  }
  if (!renameTranscript(folder, id, cleanName(name))) {
    await tell(
      sender,
      "This session has no transcript yet",
      "Send a first message, and then rename it.",
    );
    return false;
  }
  forgetTitle(id);
  return true;
}

function registerIpc(): void {
  ipcMain.on(
    "menu:popup",
    (
      event,
      sessionId: string,
      entries: MenuEntry[],
      point: { x: number; y: number },
    ) => popupMenu(event.sender, sessionId, entries, point),
  );
  ipcMain.handle(
    "sessions:command",
    (
      event,
      folder: string,
      id: string,
      command: string,
      options: { name?: string; promptEmpty: boolean },
    ) => runCommand(event.sender, folder, id, command, options),
  );
  ipcMain.handle(
    "agents:list",
    async (_event, folder: string, sessionId: string) =>
      listAgents(folder, await liveSessionId(sessionId)),
  );
  ipcMain.handle(
    "agents:transcript",
    async (_event, folder: string, sessionId: string, agentId: string) =>
      readAgentTranscript(folder, await liveSessionId(sessionId), agentId),
  );
  ipcMain.on("agents:release", (_event, agentId: unknown) => {
    if (typeof agentId === "string") {
      releaseAgentTranscript(agentId);
    }
  });
  ipcMain.handle(
    "shells:list",
    async (_event, folder: string, sessionId: string) =>
      listShells(folder, await liveSessionId(sessionId)),
  );
  ipcMain.handle(
    "shells:output",
    async (_event, folder: string, sessionId: string, shellId: string) =>
      readShellOutput(folder, await liveSessionId(sessionId), shellId),
  );
  ipcMain.handle(
    "background:list",
    async (_event, folder: string, sessionId: string) =>
      listBackground(folder, await liveSessionId(sessionId)),
  );
  ipcMain.handle(
    "background:detail",
    async (_event, folder: string, sessionId: string, id: string) =>
      readBackgroundDetail(folder, await liveSessionId(sessionId), id),
  );
  ipcMain.on("badge:set", (_event, count: number, badge: string) => {
    if (
      Number.isInteger(count) &&
      count >= 0 &&
      typeof badge === "string" &&
      badge.startsWith("data:image/png;base64,")
    ) {
      showWaiting(count, badge);
    }
  });
  ipcMain.handle(
    "sessions:scan",
    (_event, folder: string, open: OpenTabRef[], includeSubfolders: unknown) =>
      scan(folder, open, includeSubfolders === true),
  );
  ipcMain.handle(
    "sessions:search",
    (_event, folder: string, text: string, includeSubfolders: unknown) =>
      searchSessions(folder, text, includeSubfolders === true),
  );
  // Workspaces can show the same session when one includes its sub folders. Only one Hive can run it.
  ipcMain.handle(
    "sessions:canOpen",
    async (event, id: string) =>
      !(await refuseOpenElsewhere(
        event.sender,
        id,
        "Close its tab there first, and then open it here.",
      )),
  );
  ipcMain.on("app:home", (event) => {
    event.returnValue = homedir();
  });
  ipcMain.handle("usage:read", () => readUsage());
  ipcMain.handle("update:get", () => updates?.available ?? null);
  ipcMain.handle("update:install", (event) =>
    installUpdate(BrowserWindow.fromWebContents(event.sender)),
  );
  ipcMain.handle("hooks:status", () => hooksStatus());
  ipcMain.handle("hooks:install", () => installHooks());
  ipcMain.handle("dialog:pickFolder", async (_event, startIn?: unknown) => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory"],
      defaultPath: resolveFolder(startIn, homedir()) ?? homedir(),
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle("plugins:read", (_event, folder: unknown) =>
    typeof folder === "string" ? readWorkspacePlugins(folder) : [],
  );
  ipcMain.handle("plugins:write", (_event, folder: unknown, paths: unknown) => {
    if (
      typeof folder !== "string" ||
      !Array.isArray(paths) ||
      !paths.every((path) => typeof path === "string")
    ) {
      throw new Error("The plugin settings have the wrong shape.");
    }
    // The other saves of a workspace check this too. Another Hive can own the workspace, and its file is not ours.
    if (!holds(folder)) {
      throw new Error("This workspace is open in another Hive.");
    }
    saveWorkspacePlugins(folder, paths);
  });
  ipcMain.handle("plugins:check", (_event, folder: unknown, paths: unknown) =>
    typeof folder === "string" &&
    Array.isArray(paths) &&
    paths.every((path) => typeof path === "string")
      ? checkPluginPaths(paths, folder, homedir())
      : [],
  );
  ipcMain.on("plugins:openFile", (_event, folder: unknown) => {
    if (typeof folder === "string") {
      void shell.openPath(ensureWorkspacePluginFile(folder));
    }
  });
  // The settings and tabs of the workspaces. The page reads its start state in one synchronous call.
  ipcMain.on(
    "app:init",
    (event, request: { readonly?: boolean; legacy?: string | null }) => {
      event.returnValue = appInit(request);
    },
  );
  ipcMain.handle("workspace:list", async () => listWorkspaces());
  ipcMain.handle("workspace:open", (_event, folder: unknown) =>
    typeof folder === "string" ? enterWorkspace(folder) : null,
  );
  ipcMain.on("workspace:release", (_event, folder: unknown) => {
    if (typeof folder === "string") {
      releaseWorkspace(folder);
    }
  });
  ipcMain.on(
    "workspace:saveSettings",
    (event, folder: unknown, patch: Partial<WorkspaceSettings>) => {
      if (typeof folder !== "string" || !holds(folder)) {
        return;
      }
      const saved = saveWorkspaceSettings(folder, patch);
      // Another window shows the same workspace, so it follows.
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed() && window.webContents !== event.sender) {
          window.webContents.send("workspace:settings", saved);
        }
      }
    },
  );
  ipcMain.on("workspace:saveTabs", (_event, folder: unknown, tabs: unknown) => {
    if (typeof folder === "string" && holds(folder)) {
      saveWorkspaceTabs(folder, tabs);
    }
  });
  ipcMain.on("global:save", (_event, patch: Partial<GlobalSettings>) => {
    saveGlobal(patch ?? {});
  });
  ipcMain.on("app:openExternal", (_event, url: string) => openExternal(url));
  // The system clipboard goes through the main process. The page API needs a focused page and a permission, and it fails without a sound.
  ipcMain.handle("clipboard:write", async (_event, text: unknown) => {
    if (typeof text === "string") {
      await clipboard.writeText(text);
    }
  });
  ipcMain.handle("clipboard:read", async () => ({
    text: await clipboard.readText(),
    hasImage: await clipboard.has("image/png"),
  }));
  // Only a folder opens. A file path could start a program.
  ipcMain.on("app:openFolder", (_event, path: string) => {
    if (
      typeof path === "string" &&
      existsSync(path) &&
      statSync(path).isDirectory()
    ) {
      void shell.openPath(path);
    }
  });
  ipcMain.handle(
    "sessions:delete",
    async (event, folder: string, id: string, title: string) => {
      // A session with a running process is open in a tab, so only a closed session can go.
      if (typeof folder !== "string" || typeof id !== "string") {
        return false;
      }
      // The page only offers Delete for a closed session, but it can show another workspace than the one that owns the process.
      if (ptys.runningIds().includes(id)) {
        return false;
      }
      if (
        await refuseOpenElsewhere(
          event.sender,
          id,
          "Close its tab there first, and then delete it here.",
        )
      ) {
        return false;
      }
      const window = BrowserWindow.fromWebContents(event.sender);
      const options = {
        type: "warning" as const,
        buttons: ["Delete", "Cancel"],
        defaultId: 1,
        cancelId: 1,
        message: `Delete "${String(title).slice(0, 80)}"?`,
        detail:
          "This removes the transcript of the session from your disk. You cannot undo it.",
      };
      const answer = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options);
      if (answer.response !== 0) {
        return false;
      }
      const deleted = eraseSession(folder, id);
      if (deleted) {
        reminders.remove(id);
      }
      return deleted;
    },
  );
  ipcMain.handle("reminders:list", () => reminders.all());
  ipcMain.handle("reminders:set", (_event, reminder: unknown) => {
    if (!isReminderInput(reminder)) {
      throw new Error("The reminder has the wrong shape.");
    }
    changeReminders(() => reminders.set(reminder));
  });
  ipcMain.handle("reminders:remove", (_event, id: unknown) => {
    if (typeof id === "string") {
      changeReminders(() => reminders.remove(id));
    }
  });
  ipcMain.on("tabs:setOpen", (_event, tabs: OpenTabRef[]) => {
    openTabs = tabs;
  });
  ipcMain.handle(
    "pty:attach",
    (_event, id: string, options: PtyAttachOptions) => ptys.attach(id, options),
  );
  ipcMain.on("pty:write", (_event, id: string, data: string) =>
    ptys.write(id, data),
  );
  ipcMain.on("pty:resize", (_event, id: string, cols: number, rows: number) =>
    ptys.resize(id, cols, rows),
  );
  ipcMain.on("pty:kill", (_event, id: string) => ptys.kill(id));
  ipcMain.handle("pty:branch", (_event, id: unknown, name: unknown) =>
    typeof id === "string"
      ? ptys.branch(id, typeof name === "string" ? name : "")
      : false,
  );
  ipcMain.handle(
    "sessions:setTemporary",
    (_event, folder: string, id: string, temporary: boolean) => {
      if (typeof folder !== "string" || typeof id !== "string") {
        return false;
      }
      return temporary ? markExisting(folder, id) : keepSession(id);
    },
  );
  ipcMain.on("sessions:temporary", (_event, folder: string, id: string) =>
    markTemporary(folder, id),
  );
  ipcMain.on("windows:undock", (_event, id: string, title: string) =>
    undock(id, title),
  );
  ipcMain.on("windows:dock", (_event, id: string) => {
    const window = undocked.get(id);
    if (window) {
      dockRequests.add(id);
      window.close();
    }
  });
  ipcMain.on("windows:setTitle", (_event, id: string, title: string) =>
    undocked.get(id)?.setTitle(title),
  );
}

/** For tests: `HIVE_EXEC_JS` runs a script in the window, `HIVE_PROBE_JS` runs one after the wait and prints its result, `HIVE_SCREENSHOT` saves a picture of it and quits. */
function screenshotMode(window: BrowserWindow): void {
  const target = process.env.HIVE_SCREENSHOT;
  if (!target) {
    return;
  }
  window.webContents.on("console-message", (event) =>
    console.log("[renderer]", event.message),
  );
  window.webContents.once("did-finish-load", () => {
    setTimeout(async () => {
      const script = process.env.HIVE_EXEC_JS;
      if (script) {
        try {
          console.log(
            "[script result]",
            await window.webContents.executeJavaScript(script, true),
          );
        } catch (error) {
          console.log("[script error]", String(error));
        }
        await new Promise((resolve) =>
          setTimeout(resolve, Number(process.env.HIVE_WAIT_MS ?? 2500)),
        );
      }
      if (process.env.HIVE_PROBE_JS) {
        console.log(
          "[probe]",
          await window.webContents.executeJavaScript(
            process.env.HIVE_PROBE_JS,
            true,
          ),
        );
      }
      writeFileSync(target, (await window.webContents.capturePage()).toPNG());
      // Other windows (undocked terminals) get their own picture.
      const others = BrowserWindow.getAllWindows().filter(
        (item) => item !== window,
      );
      for (const [index, other] of others.entries()) {
        writeFileSync(
          `${target}.window${index + 1}.png`,
          (await other.webContents.capturePage()).toPNG(),
        );
      }
      app.quit();
    }, 2500);
  });
}

app.setName("Hive");
// A test run gives its own folder for the browser data. Every other Hive takes a free one, before the app is ready.
const profile = app.commandLine.hasSwitch("user-data-dir")
  ? undefined
  : claimProfile(startFolder === null);
if (profile?.directory) {
  mkdirSync(profile.directory, { recursive: true });
  app.setPath("userData", profile.directory);
}
// Windows names the source of a toast after the app user model id. Without it, the toast says "Electron".
// A packaged app uses its appId, which the installer shortcut carries. The dev app uses the plain name.
if (process.platform === "win32") {
  const appId = app.isPackaged ? "com.calielc.hive" : "Hive";
  app.setAppUserModelId(appId);
  // An app id with no shortcut falls back to the name of the exe, which is "Electron" in dev. A registry entry gives
  // the id a name and an icon for toasts. It lives under the current user, so it needs no rights.
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${appId}`;
  for (const [name, value] of Object.entries({
    DisplayName: "Hive",
    IconUri: iconPath(),
  })) {
    execFile(
      "reg",
      ["add", key, "/v", name, "/t", "REG_SZ", "/d", value, "/f"],
      () => undefined,
    );
  }
}

if (process.env.HIVE_SCREENSHOT) {
  // A test run must paint even when other windows cover it.
  app.commandLine.appendSwitch("disable-renderer-backgrounding");
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
}

/** The application menu. The page sends the theme names and the current one, and the menu shows them as a Theme menu. */
function sendNewSession(temporary: boolean): void {
  for (const window of mainWindows) {
    window.show();
    window.webContents.send("menu:newSession", temporary);
  }
}

/** The pane layouts, as the Layout menu names them. The ids are those of the page. */
const LAYOUT_ITEMS = [
  ["single", "Single pane"],
  ["sideBySide", "Side by side (1×2)"],
  ["stacked", "Stacked (2×1)"],
  ["grid", "Grid (2×2)"],
  ["grid2x3", "Grid (2×3)"],
  ["grid3", "Grid (3×3)"],
  ["grid3x4", "Grid (3×4)"],
  ["grid4", "Grid (4×4)"],
] as const;

/** What the page last sent. The menu is built again after each change. */
const menuState = {
  themes: [] as string[],
  theme: "",
  layout: "single",
  workspaces: [] as string[],
  /** The right-click menu of the selected session, which the Session menu shows too. */
  session: null as { id: string; entries: MenuEntry[] } | null,
};

const dotIcons = new Map<string, Electron.NativeImage | undefined>();

/** The dot of a color tag. The menu bar is built often, so each dot is drawn once. */
function tagIcon(
  color: string,
  marked = false,
): Electron.NativeImage | undefined {
  const key = `${color}:${marked}`;
  if (!dotIcons.has(key)) {
    dotIcons.set(key, dotIcon(nativeImage, color, marked));
  }
  return dotIcons.get(key);
}

/** The Session menu of the menu bar: the same items as the right-click menu of the selected session. */
function sessionSubmenu(): Electron.MenuItemConstructorOptions[] {
  const { session } = menuState;
  if (!session) {
    return [{ label: "No session selected", enabled: false }];
  }
  return menuTemplate(
    session.entries,
    (action) => {
      for (const window of mainWindows) {
        // The menu bar of an undocked window has this menu too, and a dialog opens in the main window.
        window.show();
        window.webContents.send("menu:pick", session.id, action);
      }
    },
    tagIcon,
  );
}

/** Reads the visited workspaces again for the "Open Workspace in New Window" menu. Another Hive can have added one. */
async function refreshWorkspaceMenu(): Promise<void> {
  const folders = (await listWorkspaces())
    .map((item) => item.folder)
    .filter(
      (folder) =>
        workspaceDirectory(folder) !== workspaceDirectory(activeWorkspace),
    );
  if (folders.join("\n") !== menuState.workspaces.join("\n")) {
    menuState.workspaces = folders;
    buildMenu();
  }
}

/** Starts another Hive, as its own process, on the workspace of a folder. It keeps running when this Hive quits. */
function openInNewWindow(folder: string): void {
  const child = spawn(
    // An AppImage runs from a mount that goes away with this Hive, so the new one starts from the file itself.
    process.env.APPIMAGE ?? process.execPath,
    instanceArguments(folder, {
      appPath: app.isPackaged ? undefined : join(__dirname, "../.."),
      noSandbox: app.commandLine.hasSwitch("no-sandbox"),
    }),
    { detached: true, stdio: "ignore" },
  );
  child.on("error", (error) =>
    dialog.showErrorBox("Hive cannot open a new window", error.message),
  );
  child.unref();
}

async function pickFolderForNewWindow(): Promise<void> {
  const result = await dialog.showOpenDialog({
    properties: ["openDirectory", "createDirectory"],
    defaultPath: activeWorkspace,
  });
  const folder = result.filePaths[0];
  if (!result.canceled && folder !== undefined) {
    openInNewWindow(folder);
  }
}

function buildMenu(): void {
  const { themes: themeNames, theme: currentTheme } = menuState;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: "appMenu" as const }] : []),
      {
        label: "File",
        submenu: [
          {
            label: "Open Workspace in New Window",
            submenu: [
              ...menuState.workspaces.map((folder) => ({
                label: workspaceLabel(folder, homedir()),
                click: () => openInNewWindow(folder),
              })),
              { type: "separator" as const },
              {
                label: "Select a new folder…",
                click: () => void pickFolderForNewWindow(),
              },
            ],
          },
          { type: "separator" },
          {
            label: "New Session",
            // The page handles the key itself, so the menu only shows it.
            accelerator: "CmdOrCtrl+N",
            registerAccelerator: false,
            click: () => sendNewSession(false),
          },
          {
            label: "New Temporary Session",
            accelerator: "CmdOrCtrl+Shift+N",
            registerAccelerator: false,
            click: () => sendNewSession(true),
          },
          { type: "separator" },
          {
            label: "Open Settings Folder",
            click: () => void shell.openPath(hiveDirectory()),
          },
          {
            label: "Open Workspace Settings Folder",
            click: () => {
              const folder = workspaceDirectory(activeWorkspace);
              mkdirSync(folder, { recursive: true });
              void shell.openPath(folder);
            },
          },
          { type: "separator" },
          { role: isMac ? "close" : "quit" },
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { label: "Session", submenu: sessionSubmenu() },
      {
        label: "Workspace",
        submenu: [
          {
            label: "Layout",
            submenu: LAYOUT_ITEMS.map(([id, label]) => ({
              label,
              type: "radio" as const,
              checked: id === menuState.layout,
              click: () => {
                for (const window of mainWindows) {
                  window.webContents.send("layout:set", id);
                }
              },
            })),
          },
          {
            label: "Theme",
            submenu: themeNames.map((name) => ({
              label: name,
              type: "radio" as const,
              checked: name === currentTheme,
              click: () => {
                for (const window of mainWindows) {
                  window.webContents.send("theme:set", name);
                }
              },
            })),
          },
          { type: "separator" },
          {
            label: "Plugin Directories…",
            click: () => {
              const target =
                BrowserWindow.getFocusedWindow() ?? [...mainWindows][0];
              target?.webContents.send("plugins:edit");
            },
          },
        ],
      },
      isMac
        ? { role: "windowMenu" }
        : {
            label: "Window",
            submenu: [
              { role: "minimize" },
              { role: "zoom" },
              // The Close item has no accelerator here. A menu accelerator on Ctrl+W would close the whole window
              // before the page sees the key, and the page closes the tab with it.
              {
                label: "Close",
                click: (_item, win) => win?.close(),
              },
            ],
          },
    ]),
  );
}

void app.whenReady().then(() => {
  renameFormerWorkspaces();
  sweepTemporary();
  buildMenu();
  ipcMain.on("theme:menu", (_event, names: string[], current: string) => {
    menuState.themes = names;
    menuState.theme = current;
    buildMenu();
  });
  ipcMain.on(
    "session:menu",
    (_event, id: string | null, entries: MenuEntry[]) => {
      menuState.session = id === null ? null : { id, entries };
      buildMenu();
    },
  );
  ipcMain.on("layout:menu", (_event, layout: string) => {
    menuState.layout = layout;
    buildMenu();
  });
  if (isMac) {
    app.dock?.setIcon(nativeImage.createFromPath(iconPath()));
  }
  registerIpc();
  createTray();
  const window = createMainWindow();
  void screenshotMode(window);
  monitor.start();
  reminders.start();
  startUpdateChecks();

  // The user comes back from another Hive, which can have opened a new workspace.
  app.on("browser-window-focus", () => void refreshWorkspaceMenu());
  app.on("activate", () => {
    if (mainWindows.size === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (!isMac) {
    app.quit();
  }
});

app.on("before-quit", () => {
  quitting = true;
  if (updates?.available?.ready && !restarting) {
    installer?.installOnQuit(!otherHiveRunsNow(process.execPath));
  }
  monitor.stop();
  updates?.stop();
  reminders.stop();
  ptys.killAll();
  forgetOwnTemporary();
  releaseAll();
  if (profile) {
    dropLock(profile.lock);
  }
});
