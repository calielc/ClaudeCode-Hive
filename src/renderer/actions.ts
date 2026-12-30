import type {
  MenuEntry,
  OpenTabRef,
  PtyBranch,
  PtyMove,
  ReminderTarget,
  SessionInfo,
} from "@shared/types";
import { cleanName, type SessionCommandId } from "../shared/session-commands";
import { clampFontSize } from "./font-size";
import { branchTitle } from "./format";
import {
  activate as activatePane,
  addTab,
  cycle,
  detach as detachPane,
  dockBack,
  type LayoutMode,
  moveTab,
  moveTabToEnd,
  type PaneState,
  removeTab,
  renameTab,
  selectPane as selectPaneState,
  setLayout as setLayoutState,
  show,
} from "./panes";
import { PRESETS } from "./reminder-time";
import { sessionMenu } from "./session-menu";
import { clampSidebarWidth, DEFAULT_SIDEBAR_WIDTH } from "./sidebar-width";
import {
  flushSave,
  forgetSavedText,
  getState,
  setState,
  type Tab,
  workspacePatch,
} from "./state";
import {
  applyTheme,
  createEntry,
  disposeEntry,
  focusEntry,
  getEntry,
  onProcessExit,
  promptIsEmpty,
  renameEntry,
} from "./terminals";
import { themeNamed } from "./themes";

const hive = (): typeof window.hive => window.hive;

const paneKeys = [
  "tabIds",
  "detached",
  "slots",
  "activePane",
  "selectedTabId",
  "layout",
] as const;

function paneState(): PaneState {
  const { tabIds, detached, slots, activePane, selectedTabId, layout } =
    getState();
  return { tabIds, detached, slots, activePane, selectedTabId, layout };
}

function applyPanes(next: PaneState): void {
  setState(Object.fromEntries(paneKeys.map((key) => [key, next[key]])));
}

// MARK: Tabs

/** After a reload of the page: makes a terminal for every restored tab. It attaches to the process that still runs. */
export function restoreTerminals(): void {
  const theme = themeNamed(getState().themeName);
  for (const tab of getState().tabs) {
    createEntry(tab.id, tab.folder, tab.resume, theme);
  }
}

export function newSession(): void {
  const { selectedFolder } = getState();
  openTab({
    id: crypto.randomUUID(),
    folder: selectedFolder,
    title: "New Session",
    resume: false,
  });
}

/** A new session whose history Hive deletes when you close it. */
export function newTemporarySession(): void {
  const { selectedFolder } = getState();
  const id = crypto.randomUUID();
  hive().markTemporary(selectedFolder, id);
  openTab({
    id,
    folder: selectedFolder,
    title: "Temporary session",
    resume: false,
    temporary: true,
  });
}

/** Makes an open session temporary or keeps it. */
export async function setSessionTemporary(
  id: string,
  temporary: boolean,
): Promise<void> {
  const tab = getState().tabs.find((item) => item.id === id);
  if (!tab || Boolean(tab.temporary) === temporary) {
    return;
  }
  const done = await hive().setTemporary(tab.folder, id, temporary);
  if (done) {
    setState((current) => ({
      tabs: current.tabs.map((item) =>
        item.id === id ? { ...item, temporary } : item,
      ),
    }));
  }
}

export async function openSession(session: SessionInfo): Promise<void> {
  if (activateOpenTab(session.id)) {
    return;
  }
  const { selectedFolder } = getState();
  if (
    !(await hive().canOpenSession(session.id)) ||
    selectedFolder !== getState().selectedFolder ||
    // A second click can come before the answer.
    activateOpenTab(session.id)
  ) {
    return;
  }
  openTab({
    id: session.id,
    folder: session.folder ?? selectedFolder,
    title: session.title,
    resume: true,
  });
}

function activateOpenTab(id: string): boolean {
  const open = getState().tabs.some((tab) => tab.id === id);
  if (open) {
    activateTab(id);
  }
  return open;
}

/** Opens the session of a reminder. A session that is open comes forward, and a closed one resumes in its own folder. */
export async function openReminderSession(
  reminder: ReminderTarget,
): Promise<boolean> {
  if (!getState().workspaceBlocked && activateOpenTab(reminder.id)) {
    return true;
  }
  if (!(await hive().canOpenSession(reminder.id))) {
    return false;
  }
  // The workspace where the user set the reminder opens first. A session that is on the list opens here. Behind the
  // notice of a blocked workspace nothing opens.
  const workspace = reminder.workspace ?? reminder.folder;
  const { sessions, workspaceBlocked } = getState();
  const here =
    !workspaceBlocked &&
    (workspace === activeFolder ||
      sessions.some((item) => item.id === reminder.id));
  if (!here && !(await switchWorkspace(workspace))) {
    return false;
  }
  if (activateOpenTab(reminder.id)) {
    return true;
  }
  openTab({
    id: reminder.id,
    folder: reminder.folder,
    title: reminder.title,
    resume: true,
  });
  return true;
}

/**
 * A click on a reminder that fired: opens its session and drops the reminder. If another Hive owns the workspace, the
 * session does not open and the reminder stays.
 */
export async function openReminder(reminder: ReminderTarget): Promise<void> {
  if (await openReminderSession(reminder)) {
    removeReminder(reminder.id);
  }
}

/** Sets a reminder for a session that is open or closed. Its folder and name come from the tab or the list. */
export function setReminder(sessionId: string, at: number): void {
  const { tabs, openSessions, sessions, selectedFolder } = getState();
  const tab = tabs.find((item) => item.id === sessionId);
  const info = [...openSessions, ...sessions].find(
    (item) => item.id === sessionId,
  );
  const folder = tab?.folder ?? info?.folder ?? selectedFolder;
  void hive().reminders.set({
    id: sessionId,
    folder,
    ...(folder === selectedFolder ? {} : { workspace: selectedFolder }),
    title: info?.title ?? tab?.title ?? "Session",
    at,
  });
}

/** Deletes a closed session after the main process asks the user. The list refreshes at once. */
export async function deleteSession(sessionId: string): Promise<void> {
  const { tabs, sessions, selectedFolder } = getState();
  if (tabs.some((tab) => tab.id === sessionId)) {
    return;
  }
  const info = sessions.find((item) => item.id === sessionId);
  const deleted = await hive().deleteSession(
    info?.folder ?? selectedFolder,
    sessionId,
    info?.title ?? "this session",
  );
  if (deleted) {
    setState((current) => ({
      sessions: current.sessions.filter((item) => item.id !== sessionId),
    }));
  }
}

/** The name of a session, open or closed. */
export function sessionTitle(sessionId: string): string {
  const { tabs, sessions } = getState();
  return (
    tabs.find((item) => item.id === sessionId)?.title ??
    sessions.find((item) => item.id === sessionId)?.title ??
    ""
  );
}

/** The items of the right-click menu of a session. The Session menu shows them for the selected session. */
export function sessionMenuEntries(sessionId: string): MenuEntry[] {
  const { tabs, detached, tags, reminders, openSessions } = getState();
  return sessionMenu(
    {
      tab: tabs.find((item) => item.id === sessionId),
      detached: detached.includes(sessionId),
      settings: openSessions.find((item) => item.id === sessionId)?.details
        ?.settings,
      tag: tags[sessionId],
      reminderAt: reminders.find(
        (item) => item.id === sessionId && !item.firedAt,
      )?.at,
    },
    Date.now(),
  );
}

/** Opens the right-click menu of a session, as a menu of the system. */
export function openSessionMenu(
  sessionId: string,
  point: { x: number; y: number },
): void {
  hive().popupMenu(sessionId, sessionMenuEntries(sessionId), point);
}

export function closeSessionDialog(): void {
  setState({ sessionDialog: null });
  // The field of the dialog had the keyboard. The terminal gets it back after the field is gone.
  setTimeout(focusSelected, 0);
}

/** Runs the action of a click in the right-click menu of a session. */
function runMenuAction(sessionId: string, action: string): void {
  const separator = action.indexOf(":");
  const kind = separator < 0 ? action : action.slice(0, separator);
  const value = separator < 0 ? "" : action.slice(separator + 1);
  const tab = getState().tabs.find((item) => item.id === sessionId);
  if (kind === "color") {
    setTag([sessionId], value === "none" ? null : value);
  } else if (kind === "rename") {
    setState({ sessionDialog: { kind: "rename", sessionId } });
  } else if (kind === "reminder") {
    const preset = PRESETS.find((item) => item.id === value);
    if (preset) {
      setReminder(sessionId, preset.at(Date.now()));
    } else if (value === "custom") {
      setState({ sessionDialog: { kind: "reminder", sessionId } });
    } else {
      removeReminder(sessionId);
    }
  } else if (kind === "delete") {
    void deleteSession(sessionId);
  } else if (!tab) {
    // The session closed while its menu was open. The other actions need its tab.
  } else if (kind === "command") {
    void runSessionCommand(sessionId, value as SessionCommandId);
  } else if (kind === "branch") {
    branchSession(sessionId);
  } else if (kind === "go") {
    activateTab(sessionId);
  } else if (kind === "undock") {
    undock(sessionId);
  } else if (kind === "dock") {
    dock(sessionId);
  } else if (kind === "temporary") {
    void setSessionTemporary(sessionId, !tab.temporary);
  } else if (kind === "close") {
    closeTab(sessionId);
  }
}

/** Runs a command of Claude Code in a session, then reads the names again. */
export async function runSessionCommand(
  sessionId: string,
  command: SessionCommandId,
  name?: string,
): Promise<void> {
  const { tabs, sessions, selectedFolder } = getState();
  const tab = tabs.find((item) => item.id === sessionId);
  const info = sessions.find((item) => item.id === sessionId);
  // The answer of the command shows in the terminal.
  if (tab && command !== "rename") {
    activateTab(sessionId);
  }
  const ran = await hive().runCommand(
    tab?.folder ?? info?.folder ?? selectedFolder,
    sessionId,
    command,
    { name, promptEmpty: promptIsEmpty(sessionId) },
  );
  if (ran && command === "rename") {
    // An undocked window keeps its own title.
    if (getState().detached.includes(sessionId)) {
      hive().windows.setTitle(sessionId, cleanName(name ?? ""));
    }
    // A running session writes the name a moment after the keys arrive.
    void refresh();
    setTimeout(() => void refresh(), 1000);
  }
}

export function removeReminder(sessionId: string): void {
  void hive().reminders.remove(sessionId);
}

/**
 * Opens a branch of a session as a new tab. The parent tab and its process stay as they are. The new process
 * resumes the parent into a copy, so it is a normal session even when the parent is temporary.
 */
export function openBranch(branch: PtyBranch): void {
  const { tabs, openSessions } = getState();
  const parent = tabs.find((tab) => tab.id === branch.parentId);
  // Another window can send the same event, and the parent can belong to another workspace.
  if (!parent || tabs.some((tab) => tab.id === branch.id)) {
    return;
  }
  const parentTitle =
    openSessions.find((session) => session.id === parent.id)?.title ??
    parent.title;
  openTab(
    {
      id: branch.id,
      folder: parent.folder,
      title: branchTitle(branch.name, parentTitle),
      // After a restart of Hive the branch resumes from its own transcript.
      resume: true,
    },
    branch.parentId,
  );
}

/**
 * Claude Code branched the session of a tab in place, for example from its menu of commands. The process of the tab
 * writes to the branch now, so the tab takes the id of the branch and stays where it is. The original opens again in
 * a new tab, so both sessions stay open.
 */
export function followBranch(move: PtyMove): void {
  const { tabs, openSessions } = getState();
  const tab = tabs.find((item) => item.id === move.tabId);
  // Another window can send the same event, and the tab can belong to another workspace.
  if (!tab || tabs.some((item) => item.id === move.id)) {
    return;
  }
  const originalTitle =
    openSessions.find((session) => session.id === tab.id)?.title ?? tab.title;
  const entry = getEntry(tab.id);
  renameEntry(tab.id, move.id);
  if (entry) {
    entry.resume = true;
  }
  setState((current) => {
    const { [tab.id]: view, ...views } = current.agentViews;
    return {
      tabs: current.tabs.map((item) =>
        item.id === tab.id
          ? {
              ...item,
              id: move.id,
              title: branchTitle("", originalTitle),
              resume: true,
            }
          : item,
      ),
      agentViews: view === undefined ? views : { ...views, [move.id]: view },
    };
  });
  applyPanes(renameTab(paneState(), tab.id, move.id));
  if (!getState().tabs.some((item) => item.id === move.parentId)) {
    openTab({
      id: move.parentId,
      folder: tab.folder,
      title: originalTitle,
      resume: true,
    });
    // The new tab took a pane. The user was in the branch, so it keeps the focus.
    applyPanes(activatePane(paneState(), move.id));
  }
  syncOpenTabs();
  void refresh();
}

/** Branches an open session from the menu. Nothing happens for a session that has no transcript yet. */
export function branchSession(id: string): void {
  void hive().pty.branch(id);
}

function openTab(tab: Tab, forkOf?: string): void {
  createEntry(
    tab.id,
    tab.folder,
    tab.resume,
    themeNamed(getState().themeName),
    forkOf,
  );
  setState((current) => ({ tabs: [...current.tabs, tab] }));
  applyPanes(addTab(paneState(), tab.id));
  syncOpenTabs();
  void refresh();
}

export function activateTab(id: string): void {
  applyPanes(activatePane(paneState(), id));
  if (getState().detached.includes(id)) {
    hive().windows.undock(
      id,
      getState().tabs.find((tab) => tab.id === id)?.title ?? "Hive",
    );
  }
}

/** Closes a tab and its session. `windowIsGone` is true when the undocked window has closed already. */
export function closeTab(id: string, windowIsGone = false): void {
  if (!windowIsGone && getState().detached.includes(id)) {
    hive().windows.dock(id);
  }
  hive().pty.kill(id);
  disposeEntry(id);
  setState((current) => ({
    tabs: current.tabs.filter((tab) => tab.id !== id),
  }));
  applyPanes(removeTab(paneState(), id));
  syncOpenTabs();
  void refresh();
}

/** Puts a tab before or after another tab, or at the end when `targetId` is null. The cards on the left follow the same order. */
export function reorderTab(
  id: string,
  targetId: string | null,
  after: boolean,
): void {
  setState({ tabDrop: null });
  const next =
    targetId === null
      ? moveTabToEnd(paneState(), id)
      : moveTab(paneState(), id, targetId, after);
  applyPanes(next);
  setState((current) => {
    const position = (tabId: string): number => next.tabIds.indexOf(tabId);
    return {
      tabs: [...current.tabs].sort(
        (left, right) => position(left.id) - position(right.id),
      ),
      openSessions: [...current.openSessions].sort(
        (left, right) => position(left.id) - position(right.id),
      ),
    };
  });
  syncOpenTabs();
}

export function selectPane(index: number): void {
  applyPanes(selectPaneState(paneState(), index));
}

/** Restarts into the newer release when it is downloaded. Otherwise it opens the page of the release in the browser. */
export function startUpdate(): void {
  const { update } = getState();
  if (update?.ready) {
    void hive().update.install();
  } else if (update) {
    hive().openExternal(update.url);
  }
}

/** Closes the notice of the newer release. The next release shows it again. */
export function dismissUpdate(): void {
  const { update } = getState();
  if (update) {
    setState({ dismissedUpdate: update.version });
  }
}

/**
 * Shows the left panel if it is hidden, and focuses the search field. The field focuses itself in an effect, after the
 * page has shown the panel. A field that is still hidden cannot take the focus.
 */
export function focusSearch(): void {
  setState((current) => ({
    sidebarHidden: false,
    searchFocusRequest: current.searchFocusRequest + 1,
  }));
}

/** Hides the left panel, or shows it again. */
export function toggleSidebar(): void {
  setState((current) => ({ sidebarHidden: !current.sidebarHidden }));
}

export function setSidebarWidth(width: number): void {
  setState({ sidebarWidth: clampSidebarWidth(width) });
}

export function resetSidebarWidth(): void {
  setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
}

export function setLayout(layout: LayoutMode): void {
  applyPanes(setLayoutState(paneState(), layout));
}

export function cycleTabs(backwards: boolean): void {
  const target = cycle(paneState(), backwards);
  if (target) {
    activateTab(target);
  }
}

/** A session or tab dropped on a pane. Dropping a visible tab on another pane swaps the two. */
export function dropOnPane(id: string, pane: number): void {
  setState({ dropTarget: null });
  const state = getState();
  if (state.tabs.some((tab) => tab.id === id)) {
    if (state.detached.includes(id)) {
      applyPanes({ ...paneState(), activePane: pane });
      hive().windows.dock(id);
    } else {
      applyPanes(show(paneState(), id, pane));
    }
    return;
  }
  const session = state.sessions.find((item) => item.id === id);
  if (session) {
    applyPanes({ ...paneState(), activePane: pane });
    void openSession(session);
  }
}

export function undock(id: string): void {
  const tab = getState().tabs.find((item) => item.id === id);
  if (!tab || getState().detached.includes(id)) {
    return;
  }
  applyPanes(detachPane(paneState(), id));
  hive().windows.undock(id, tab.title);
}

export function dock(id: string): void {
  hive().windows.dock(id);
}

export function selectedTab(): Tab | undefined {
  const { tabs, selectedTabId } = getState();
  return tabs.find((tab) => tab.id === selectedTabId);
}

// MARK: Settings

/** Makes the font of all terminals bigger (plus steps) or smaller (minus steps). */
export function changeFontSize(steps: number): void {
  setState((current) => ({
    fontSize: clampFontSize(current.fontSize + steps),
  }));
}

export function setTheme(name: string): void {
  setState({ themeName: name });
  applyTheme(themeNamed(name));
  // The choice is for this workspace, and it is the default theme of the workspaces that open later.
  hive().workspace.saveGlobal({ defaultTheme: name });
}

export function setTag(ids: string[], tag: string | null): void {
  setState((current) => {
    const tags = { ...current.tags };
    for (const id of ids) {
      if (tag) {
        tags[id] = tag;
      } else {
        delete tags[id];
      }
    }
    return { tags };
  });
}

function selectFolder(folder: string): void {
  void switchWorkspace(folder);
}

// MARK: Workspaces

/** The workspace whose tabs the page shows. */
let activeFolder = getState().workspaceBlocked ? "" : getState().selectedFolder;

/** Ends the process and the terminal of each tab, and closes the window of a tab that was undocked. */
function endTabs(tabs: Tab[], detached: string[]): void {
  for (const tab of tabs) {
    if (detached.includes(tab.id)) {
      hive().windows.dock(tab.id);
    }
    hive().pty.kill(tab.id);
    disposeEntry(tab.id);
  }
}

/**
 * Opens the workspace of a folder. The sessions of the workspace that the page showed end, and Hive gives back its
 * lock. Hive saved their tabs first, so each session with a transcript resumes when the user opens that workspace again.
 * Gives false when another running Hive owns the target. The page then shows a notice.
 */
export async function switchWorkspace(folder: string): Promise<boolean> {
  const state = getState();
  if (folder === activeFolder && !state.workspaceBlocked && folder !== "") {
    return true;
  }
  flushSave();
  const result = await hive().workspace.open(folder);
  if (!result.ok) {
    setState({
      selectedFolder: result.folder,
      workspaceBlocked: { folder: result.folder, pid: result.pid },
    });
    return false;
  }
  if (result.folder === activeFolder) {
    // Back to the workspace of the page, after a blocked try.
    setState({ selectedFolder: result.folder, workspaceBlocked: null });
    return true;
  }
  const leaving = getState();
  if (activeFolder !== "") {
    // The tabs of the old workspace are saved already. Its sessions end, so nothing keeps its lock.
    endTabs(leaving.tabs, leaving.detached);
    hive().workspace.release(activeFolder);
  }
  const patch = workspacePatch(
    result.data.settings,
    result.data.tabs,
    leaving.themeName,
  );
  activeFolder = result.folder;
  forgetSavedText();
  const theme = themeNamed(patch.themeName ?? leaving.themeName);
  setState({
    ...patch,
    selectedFolder: result.folder,
    workspaceBlocked: null,
    sessions: [],
    isLoading: true,
    agentViews: {},
  });
  for (const tab of getState().tabs) {
    if (!getEntry(tab.id)) {
      createEntry(tab.id, tab.folder, tab.resume, theme);
    }
  }
  applyTheme(theme);
  syncOpenTabs();
  void refresh();
  return true;
}

/** The folder button: the folder picker of the system. */
export async function pickFolder(): Promise<void> {
  const folder = await hive().pickFolder();
  if (folder) {
    selectFolder(folder);
  }
}

export function setSplit(patch: { splitX?: number; splitY?: number }): void {
  const clamp = (value: number): number =>
    Math.min(0.85, Math.max(0.15, value));
  setState({
    ...(patch.splitX === undefined ? {} : { splitX: clamp(patch.splitX) }),
    ...(patch.splitY === undefined ? {} : { splitY: clamp(patch.splitY) }),
  });
}

// MARK: Data from the main process

let scanning = false;
let scanAgain = false;

function openRefs(): OpenTabRef[] {
  return getState().tabs.map((tab) => ({
    id: tab.id,
    folder: tab.folder,
    title: tab.title,
  }));
}

function syncOpenTabs(): void {
  hive().setOpenTabs(openRefs());
}

/** Shows or hides the sessions of the folders below the workspace. The list and a running search follow at once. */
export function setIncludeSubfolders(includeSubfolders: boolean): void {
  setState({ includeSubfolders });
  void refresh();
  setQuery(getState().query);
}

/** Reads the sessions of the selected folder and the open tabs. Tab titles follow the session names, also after /rename. */
export async function refresh(): Promise<void> {
  if (scanning) {
    scanAgain = true;
    return;
  }
  scanning = true;
  const { selectedFolder: folder, includeSubfolders } = getState();
  try {
    const result = await hive().scan(folder, openRefs(), includeSubfolders);
    const now = getState();
    if (
      folder === now.selectedFolder &&
      includeSubfolders === now.includeSubfolders
    ) {
      setState({ sessions: result.sessions, isLoading: false });
    }
    const renamed = new Map(
      result.open.map((session) => [session.id, session.title]),
    );
    setState((current) => {
      const tabs = current.tabs.map((tab) => ({
        ...tab,
        title: renamed.get(tab.id) ?? tab.title,
      }));
      const changed = tabs.some(
        (tab, index) => tab.title !== current.tabs[index]?.title,
      );
      return { openSessions: result.open, ...(changed ? { tabs } : {}) };
    });
    syncOpenTabs();
  } finally {
    scanning = false;
    if (scanAgain) {
      scanAgain = false;
      void refresh();
    }
  }
}

export async function refreshUsage(): Promise<void> {
  setState({ usage: await hive().readUsage() });
}

export async function refreshHooks(): Promise<void> {
  setState({ hooks: await hive().hooksStatus() });
}

export async function installHooks(): Promise<void> {
  setState({ hooks: await hive().installHooks() });
  void refreshUsage();
}

let searchToken = 0;

export function setQuery(query: string): void {
  setState({ query });
  const text = query.trim();
  searchToken += 1;
  const token = searchToken;
  if (text.length < 2) {
    setState({ contentMatches: [], isSearching: false });
    return;
  }
  setState({ isSearching: true });
  setTimeout(async () => {
    if (token !== searchToken) {
      return;
    }
    const { selectedFolder, includeSubfolders } = getState();
    const ids = await hive().search(selectedFolder, text, includeSubfolders);
    if (token === searchToken) {
      setState({ contentMatches: ids, isSearching: false });
    }
  }, 300);
}

/**
 * Gives the keyboard to the terminal of the selected pane. A text field that the user works in keeps the focus.
 * The hidden text area of a terminal does not count, because it must give the focus to the selected terminal.
 */
export function focusSelected(): void {
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === "INPUT" ||
      (active.tagName === "TEXTAREA" && !active.closest(".xterm")))
  ) {
    return;
  }
  const { selectedTabId } = getState();
  if (selectedTabId) {
    focusEntry(selectedTabId);
  }
}

/** Starts the polling and the listeners of the main window. */
export function startMainWindow(): void {
  onProcessExit((exit) => {
    // A process that ends by itself (/exit) closes its tab. One that fails right away keeps it, so the error stays readable.
    if (getEntry(exit.id) && (exit.exitCode === 0 || exit.ranMs >= 3000)) {
      closeTab(exit.id);
    }
  });
  hive().onMenuPick(runMenuAction);
  hive().pty.onBranch(openBranch);
  hive().pty.onMoved(followBranch);
  hive().windows.onDockedBack((id) => {
    if (getState().tabs.some((tab) => tab.id === id)) {
      applyPanes(dockBack(paneState(), id));
    }
  });
  hive().windows.onClosed((id) => {
    if (getState().tabs.some((tab) => tab.id === id)) {
      closeTab(id, true);
    }
  });
  hive().windows.onReveal((id) => {
    if (getState().tabs.some((tab) => tab.id === id)) {
      activateTab(id);
    }
  });
  void hive()
    .update.get()
    .then((update) => setState({ update }));
  hive().update.onAvailable((update) => setState({ update }));
  void hive()
    .reminders.list()
    .then((reminders) => setState({ reminders }));
  hive().reminders.onChange((reminders) => setState({ reminders }));
  hive().reminders.onOpen((reminder) => {
    void openReminder(reminder);
  });
  void refresh();
  void refreshUsage();
  void refreshHooks();
  setInterval(() => void refresh(), 1500);
  setInterval(() => void refreshUsage(), 5000);
}
