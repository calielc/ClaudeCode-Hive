import type {
  HooksStatus,
  Reminder,
  SessionInfo,
  UpdateInfo,
  UsageSnapshot,
  WorkspaceSettings,
} from "@shared/types";
import { useSyncExternalStore } from "react";
import { clampFontSize } from "./font-size";
import { initialPaneState, type LayoutMode, type PaneState } from "./panes";
import { parseSessionValue, type Tab } from "./session-persist";
import { clampSidebarWidth } from "./sidebar-width";

export type { Tab } from "./session-persist";

export interface SessionDialogState {
  kind: "rename" | "reminder";
  sessionId: string;
}

export interface State extends PaneState {
  selectedFolder: string;
  tabs: Tab[];
  themeName: string;
  /** The font size of every terminal, in pixels. Ctrl and the mouse wheel change it. */
  fontSize: number;
  tags: Record<string, string>;
  /** Where the vertical and the horizontal divider are, from 0 to 1. */
  splitX: number;
  splitY: number;
  /** The left panel is hidden. The main area then fills the window. */
  sidebarHidden: boolean;
  /** The width of the left panel, in pixels. */
  sidebarWidth: number;
  /** The list also shows the sessions of the folders below the workspace. */
  includeSubfolders: boolean;
  /** Counts the requests to focus the search field. The field focuses itself after the page shows it. */
  searchFocusRequest: number;
  /** A newer release of Hive, found by the check in the main process. */
  update: UpdateInfo | null;
  /** The version whose notice the user closed. A newer version shows the notice again. */
  dismissedUpdate: string;
  query: string;
  sessions: SessionInfo[];
  openSessions: SessionInfo[];
  isLoading: boolean;
  contentMatches: string[];
  isSearching: boolean;
  usage: UsageSnapshot | null;
  hooks: HooksStatus | null;
  dropTarget: number | null;
  /** The agent whose transcript a tab shows instead of its terminal. A missing tab or null shows the terminal. */
  agentViews: Record<string, string | null>;
  /** Where a dragged tab would land: before or after this tab. */
  tabDrop: { id: string; after: boolean } | null;
  /** The dialog for a new name or a time that the right-click menu of a session opened. */
  sessionDialog: SessionDialogState | null;
  /** The reminders to come back to a session. The main process keeps them in a file. */
  reminders: Reminder[];
  /** Set when another running Hive owns the workspace that this one tried to open. Nothing saves meanwhile. */
  workspaceBlocked: { folder: string; pid: number } | null;
}

/** An undocked window follows the open workspace. It never saves and never owns a workspace. */
const readonly = window.location.hash.startsWith("#/terminal");

/** The parts of the state that a workspace owns, from its saved settings and tabs. */
export function workspacePatch(
  settings: Partial<WorkspaceSettings>,
  tabs: unknown,
  defaultTheme: string,
): Partial<State> {
  const session = parseSessionValue(tabs);
  return {
    ...initialPaneState(
      (settings.layout as LayoutMode | undefined) ?? "single",
    ),
    ...(session ?? {}),
    tabs: session?.tabs ?? [],
    themeName: settings.themeName ?? defaultTheme,
    fontSize: clampFontSize(settings.fontSize),
    tags: settings.tags ?? {},
    splitX: settings.splitX ?? 0.5,
    splitY: settings.splitY ?? 0.5,
    sidebarHidden: settings.sidebarHidden ?? false,
    sidebarWidth: clampSidebarWidth(settings.sidebarWidth),
    includeSubfolders: settings.includeSubfolders ?? false,
  };
}

export function createInitialState(): State {
  const { global, open } = window.hive.workspace.init;
  // After a reload of the page the tabs come back. Their processes still run in the main process.
  const patch = open.ok
    ? workspacePatch(open.data.settings, open.data.tabs, global.defaultTheme)
    : workspacePatch({}, null, global.defaultTheme);
  return {
    ...(patch as Pick<State, keyof PaneState>),
    ...patch,
    selectedFolder: open.folder,
    searchFocusRequest: 0,
    update: null,
    dismissedUpdate: global.dismissedUpdate,
    query: "",
    sessions: [],
    openSessions: [],
    isLoading: true,
    contentMatches: [],
    isSearching: false,
    usage: null,
    hooks: null,
    dropTarget: null,
    agentViews: {},
    tabDrop: null,
    sessionDialog: null,
    reminders: [],
    workspaceBlocked: open.ok ? null : { folder: open.folder, pid: open.pid },
  } as State;
}

let state: State = createInitialState();
const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(
  update: Partial<State> | ((current: State) => Partial<State>),
): void {
  const patch = typeof update === "function" ? update(state) : update;
  state = { ...state, ...patch };
  persist();
  for (const listener of listeners) {
    listener();
  }
}

let lastSettings = "";
let lastTabs = "";
let lastDismissed = state.dismissedUpdate;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Saves what changed since the last save: the settings and the tabs of the workspace, and the global settings. */
export function flushSave(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  if (readonly || state.workspaceBlocked) {
    return;
  }
  const { workspace } = window.hive;
  const settings = JSON.stringify({
    folder: state.selectedFolder,
    layout: state.layout,
    themeName: state.themeName,
    fontSize: state.fontSize,
    tags: state.tags,
    splitX: state.splitX,
    splitY: state.splitY,
    sidebarHidden: state.sidebarHidden,
    sidebarWidth: state.sidebarWidth,
    includeSubfolders: state.includeSubfolders,
  });
  if (settings !== lastSettings) {
    lastSettings = settings;
    const { folder, ...patch } = JSON.parse(settings);
    workspace.saveSettings(folder, patch);
  }
  const tabs = JSON.stringify({
    tabs: state.tabs,
    tabIds: state.tabIds,
    detached: state.detached,
    slots: state.slots,
    activePane: state.activePane,
    selectedTabId: state.selectedTabId,
  });
  if (tabs !== lastTabs) {
    lastTabs = tabs;
    workspace.saveTabs(state.selectedFolder, JSON.parse(tabs));
  }
  if (state.dismissedUpdate !== lastDismissed) {
    lastDismissed = state.dismissedUpdate;
    workspace.saveGlobal({ dismissedUpdate: lastDismissed });
  }
}

/** A short delay joins the many small changes of a drag or a resize into one write. */
function persist(): void {
  if (!readonly && saveTimer === undefined) {
    saveTimer = setTimeout(flushSave, 300);
  }
}

/** After a switch of the workspace the saved text of the old one must not hide a change in the new one. */
export function forgetSavedText(): void {
  lastSettings = "";
  lastTabs = "";
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads a part of the state. The selector must give back the same value when nothing changed. */
export function useStore<T>(selector: (current: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

/** An undocked window follows the settings that the main window saves. */
export function followOtherWindows(): void {
  if (!readonly) {
    return;
  }
  window.hive.workspace.onSettings((saved) => {
    state = {
      ...state,
      themeName:
        saved.themeName ?? window.hive.workspace.init.global.defaultTheme,
      fontSize:
        saved.fontSize === undefined
          ? state.fontSize
          : clampFontSize(saved.fontSize),
      tags: saved.tags ?? state.tags,
    };
    for (const listener of listeners) {
      listener();
    }
  });
}
