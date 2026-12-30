import type {
  AppInit,
  HiveApi,
  OpenTabRef,
  PtyBranch,
  PtyExit,
  PtyMove,
  Reminder,
  ReminderTarget,
  UpdateInfo,
  WorkspaceSettings,
} from "@shared/types";
import { contextBridge, ipcRenderer } from "electron";

function listen<Args extends unknown[]>(
  channel: string,
  listener: (...args: Args) => void,
): () => void {
  const handler = (
    _event: Electron.IpcRendererEvent,
    ...args: unknown[]
  ): void => listener(...(args as Args));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

// An undocked window only follows the open workspace. It never opens one, so it never takes a lock.
const readonly = location.hash.startsWith("#/terminal");
// The settings of the former versions lived in the browser storage. The main process imports them once.
const init = ipcRenderer.sendSync("app:init", {
  readonly,
  legacy: readonly ? null : localStorage.getItem("hive.settings.v1"),
}) as AppInit;

const api: HiveApi = {
  platform: process.platform,
  debug: process.env.HIVE_DEBUG === "1",
  // The main process resolves the home folder of the user with the operating system. A shell can set HOME to a path style that Windows does not use, such as /c/Users/name.
  home: ipcRenderer.sendSync("app:home") as string,
  scan: (folder, open, includeSubfolders) =>
    ipcRenderer.invoke("sessions:scan", folder, open, includeSubfolders),
  search: (folder, text, includeSubfolders) =>
    ipcRenderer.invoke("sessions:search", folder, text, includeSubfolders),
  canOpenSession: (id) => ipcRenderer.invoke("sessions:canOpen", id),
  runCommand: (folder, id, command, options) =>
    ipcRenderer.invoke("sessions:command", folder, id, command, options),
  popupMenu: (sessionId, entries, point) =>
    ipcRenderer.send("menu:popup", sessionId, entries, point),
  onMenuPick: (listener) => listen<[string, string]>("menu:pick", listener),
  setTemporary: (folder, id, temporary) =>
    ipcRenderer.invoke("sessions:setTemporary", folder, id, temporary),
  deleteSession: (folder, id, title) =>
    ipcRenderer.invoke("sessions:delete", folder, id, title),
  readUsage: () => ipcRenderer.invoke("usage:read"),
  hooksStatus: () => ipcRenderer.invoke("hooks:status"),
  installHooks: () => ipcRenderer.invoke("hooks:install"),
  pickFolder: (startIn) => ipcRenderer.invoke("dialog:pickFolder", startIn),
  markTemporary: (folder, id) =>
    ipcRenderer.send("sessions:temporary", folder, id),
  setOpenTabs: (tabs: OpenTabRef[]) => ipcRenderer.send("tabs:setOpen", tabs),
  openExternal: (url) => ipcRenderer.send("app:openExternal", url),
  writeClipboard: (text) => ipcRenderer.invoke("clipboard:write", text),
  readClipboard: () => ipcRenderer.invoke("clipboard:read"),
  pty: {
    attach: (id, options) => ipcRenderer.invoke("pty:attach", id, options),
    write: (id, data) => ipcRenderer.send("pty:write", id, data),
    resize: (id, cols, rows) => ipcRenderer.send("pty:resize", id, cols, rows),
    kill: (id) => ipcRenderer.send("pty:kill", id),
    branch: (id, name) => ipcRenderer.invoke("pty:branch", id, name),
    onBranch: (listener) => listen<[PtyBranch]>("pty:branched", listener),
    onMoved: (listener) => listen<[PtyMove]>("pty:moved", listener),
    onData: (listener) => listen<[string, string]>("pty:data", listener),
    onExit: (listener) => listen<[PtyExit]>("pty:exit", listener),
  },
  agents: {
    list: (folder, sessionId) =>
      ipcRenderer.invoke("agents:list", folder, sessionId),
    transcript: (folder, sessionId, agentId) =>
      ipcRenderer.invoke("agents:transcript", folder, sessionId, agentId),
    release: (agentId) => ipcRenderer.send("agents:release", agentId),
  },
  shells: {
    list: (folder, sessionId) =>
      ipcRenderer.invoke("shells:list", folder, sessionId),
    output: (folder, sessionId, shellId) =>
      ipcRenderer.invoke("shells:output", folder, sessionId, shellId),
  },
  background: {
    list: (folder, sessionId) =>
      ipcRenderer.invoke("background:list", folder, sessionId),
    detail: (folder, sessionId, id) =>
      ipcRenderer.invoke("background:detail", folder, sessionId, id),
  },
  setWaitingCount: (count, badge) =>
    ipcRenderer.send("badge:set", count, badge),
  openFolder: (path) => ipcRenderer.send("app:openFolder", path),
  setThemeMenu: (names, current) =>
    ipcRenderer.send("theme:menu", names, current),
  onSetTheme: (listener) => listen<[string]>("theme:set", listener),
  setSessionMenu: (sessionId, entries) =>
    ipcRenderer.send("session:menu", sessionId, entries),
  setLayoutMenu: (layout) => ipcRenderer.send("layout:menu", layout),
  onSetLayout: (listener) => listen<[string]>("layout:set", listener),
  onNewSession: (listener) => listen<[boolean]>("menu:newSession", listener),
  workspace: {
    init,
    open: (folder) => ipcRenderer.invoke("workspace:open", folder),
    list: () => ipcRenderer.invoke("workspace:list"),
    release: (folder) => ipcRenderer.send("workspace:release", folder),
    saveSettings: (folder, patch) =>
      ipcRenderer.send("workspace:saveSettings", folder, patch),
    saveTabs: (folder, tabs) =>
      ipcRenderer.send("workspace:saveTabs", folder, tabs),
    saveGlobal: (patch) => ipcRenderer.send("global:save", patch),
    onSettings: (listener) =>
      listen<[Partial<WorkspaceSettings>]>("workspace:settings", listener),
  },
  plugins: {
    read: (folder) => ipcRenderer.invoke("plugins:read", folder),
    write: (folder, paths) =>
      ipcRenderer.invoke("plugins:write", folder, paths),
    check: (folder, paths) =>
      ipcRenderer.invoke("plugins:check", folder, paths),
    openFile: (folder) => ipcRenderer.send("plugins:openFile", folder),
    onEdit: (listener) => listen<[]>("plugins:edit", listener),
  },
  reminders: {
    list: () => ipcRenderer.invoke("reminders:list"),
    set: (reminder) => ipcRenderer.invoke("reminders:set", reminder),
    remove: (id) => ipcRenderer.invoke("reminders:remove", id),
    onChange: (listener) => listen<[Reminder[]]>("reminders:changed", listener),
    onOpen: (listener) => listen<[ReminderTarget]>("reminders:open", listener),
  },
  update: {
    get: () => ipcRenderer.invoke("update:get"),
    install: () => ipcRenderer.invoke("update:install"),
    onAvailable: (listener) =>
      listen<[UpdateInfo]>("update:available", listener),
  },
  windows: {
    undock: (id, title) => ipcRenderer.send("windows:undock", id, title),
    dock: (id) => ipcRenderer.send("windows:dock", id),
    onDockedBack: (listener) =>
      listen<[string]>("windows:docked-back", listener),
    onClosed: (listener) => listen<[string]>("windows:closed", listener),
    onReveal: (listener) => listen<[string]>("windows:reveal", listener),
    onCycleTabs: (listener) => listen<[boolean]>("shortcut:cycle", listener),
    setTitle: (id, title) => ipcRenderer.send("windows:setTitle", id, title),
  },
};

contextBridge.exposeInMainWorld("hive", api);
