export type SessionState = "working" | "waiting" | "ready";

/** One line of a menu of the system. The page describes the menu, and the main process shows it. */
export type MenuEntry =
  | { separator: true }
  | {
      label: string;
      /** The name that comes back after a click. An entry without an action and without items is a note. */
      action?: string;
      /** The entries of a submenu. */
      items?: MenuEntry[];
      /** Set for an entry that can have a check mark. The menu then keeps a column for the marks. */
      checked?: boolean;
      /** The color of a dot before the label, as #rrggbb. */
      color?: string;
      /** Puts a tick in the dot. A check mark of the system would add an empty column before all dots. */
      marked?: boolean;
      /** A longer text. Only macOS shows it. */
      hint?: string;
    };

export interface AgentInfo {
  id: string;
  description: string;
  model?: string;
}

/** An agent that a session started, running or done. */
export interface AgentSummary {
  id: string;
  description: string;
  agentType?: string;
  model?: string;
  running: boolean;
  /** When the transcript last changed, in milliseconds. For a finished agent, this is about when it finished. */
  updated: number;
}

/** A background shell that a session started, running or done. */
export interface ShellSummary {
  id: string;
  description: string;
  command: string;
  running: boolean;
  /** When the transcript last named this shell, in milliseconds. For a finished shell, this is about when it ended. */
  updated: number;
}

/** A Claude Code background task of a session: a monitor, a cron job or a wake-up. Its transcript holds all of its data. */
export interface BackgroundSummary {
  /** The kind, a colon and the task id, for example `monitor:b094clax3`. */
  id: string;
  kind: "monitor" | "cron" | "wakeup";
  title: string;
  status: "running" | "ended";
  /** The last time the transcript named this task, in milliseconds. For an ended task, this is when it ended. */
  updatedAt: number;
  /** A short state text, for example `3 events` or `next run 10:01`. */
  note: string;
}

/** One readable item of an agent transcript. */
export type TranscriptEntry =
  | { kind: "prompt" | "text" | "thinking"; text: string }
  | { kind: "tool"; name: string; text: string }
  | { kind: "result"; text: string; error: boolean };

/** The tokens that the current or last prompt of a session used, summed over its replies. */
export interface TokenUse {
  /** New input, plus the input that Claude wrote to the cache. */
  input: number;
  /** Input that Claude read from the cache. */
  cached: number;
  output: number;
  /** The context of the newest request: all the input that it sent, the cache included. */
  context: number;
  /** How many requests the prompt made so far. Each one reads the whole context again. */
  steps: number;
  /** True if the transcript tail did not reach the start of the prompt, so the real figure is higher. */
  partial: boolean;
}

/** Extra facts for the cards of open sessions. */
/** The model (an id or a name such as "Opus 5.6") and the effort that a session uses now, when they are known. */
export interface SessionSettings {
  model?: string;
  effort?: string;
}

export interface SessionDetails {
  /** Unlike `model`, this also shows a change that no reply has used yet. */
  settings?: SessionSettings;
  model?: string;
  branch?: string;
  repo?: string;
  /** The full path of the repository folder. */
  repoPath?: string;
  lastPrompt?: string;
  tokens?: TokenUse;
  agents: AgentInfo[];
}

export interface SessionInfo {
  id: string;
  /** The folder of the session, when it is a sub folder of the workspace. */
  folder?: string;
  title: string;
  /** Milliseconds since 1970. */
  modified: number;
  state: SessionState;
  details?: SessionDetails;
}

/** A session that is open in a tab. The tab can belong to another folder than the selected one. */
export interface OpenTabRef {
  id: string;
  folder: string;
  title: string;
}

export interface ScanResult {
  sessions: SessionInfo[];
  open: SessionInfo[];
}

export interface UsageWindow {
  label: string;
  percent: number | null;
  /** Milliseconds since 1970. */
  resetsAt: number | null;
}

export interface UsageSnapshot {
  windows: UsageWindow[];
  /** Milliseconds since 1970. */
  updatedAt: number;
}

export interface HooksStatus {
  hooksInstalled: boolean;
  usageInstalled: boolean;
  /** Why the install did nothing, for example a settings file that is not valid JSON. */
  error?: string;
}

export interface PtyAttachOptions {
  folder: string;
  resume: boolean;
  cols: number;
  rows: number;
  /** The id of a session to branch from. The process then starts as a copy of that session under the new id. */
  forkOf?: string;
}

/** A branch of a session: the user ran `/branch`, or chose "Branch session". The page opens the new tab. */
export interface PtyBranch {
  /** The session that stays as it is. */
  parentId: string;
  /** The id of the new session. */
  id: string;
  /** The name that the user gave after `/branch`, or an empty text. */
  name: string;
}

/** Claude Code branched a running session in place. The tab keeps its process, which now has `id`. */
export interface PtyMove {
  /** The id that the tab had. */
  tabId: string;
  /** The id that the process has now: the branch. */
  id: string;
  /** The session that the branch was copied from. The page opens it again in a new tab. */
  parentId: string;
}

export interface PtyAttachResult {
  /** What the terminal printed so far, so a new view can show the same screen. */
  buffer: string;
  created: boolean;
}

export interface PtyExit {
  id: string;
  exitCode: number;
  ranMs: number;
}

/** A newer release of Hive than the one that runs. */
export interface UpdateInfo {
  version: string;
  /** The page of the release, where the user downloads the installer. */
  url: string;
  /** True when the version is downloaded, so a restart installs it. */
  ready: boolean;
}

/** What Hive keeps for one workspace (a folder) in `settings.json`. A missing field takes its default. */
export interface WorkspaceSettings {
  /** The folder of the workspace. Hive checks it against the name of the workspace folder. */
  folder: string;
  layout: string;
  splitX: number;
  splitY: number;
  /** The theme of this workspace. Without one, the default theme of the global settings applies. */
  themeName: string;
  fontSize: number;
  /** Colour tags by session id. */
  tags: Record<string, string>;
  sidebarHidden: boolean;
  sidebarWidth: number;
  /** The list also shows the sessions of the folders below the workspace. */
  includeSubfolders: boolean;
}

/** What Hive keeps for the whole app in `~/.claude-sessions/settings.json`. */
export interface GlobalSettings {
  /** The workspace that opens at the start. An empty text means the home folder. */
  lastWorkspace: string;
  defaultTheme: string;
  /** The version whose update notice the user closed. */
  dismissedUpdate: string;
}

/** What a workspace opens with. `tabs` is the saved tabs and panes, or null for a workspace that has none. */
export interface WorkspaceData {
  settings: Partial<WorkspaceSettings>;
  tabs: unknown;
}

/** The answer to opening a workspace. Another running Hive owns a workspace that it opened first. */
export type WorkspaceOpenResult =
  | { ok: true; folder: string; data: WorkspaceData }
  | { ok: false; folder: string; pid: number };

/** A workspace that the user visited, for the list of the folder field. `modified` is the time of its last save. */
export interface WorkspaceListItem {
  folder: string;
  modified: number;
}

/** What the page reads at its start. */
export interface AppInit {
  global: GlobalSettings;
  open: WorkspaceOpenResult;
}

/** A reminder to come back to a session. It lives until the user opens it, snoozes it or dismisses it. */
export interface Reminder {
  /** The id of the session. A session has at most one reminder. */
  id: string;
  /** The folder of the session, so a closed session can be resumed. */
  folder: string;
  /** The workspace where the user set it, when that is not the folder of the session. */
  workspace?: string;
  title: string;
  /** Milliseconds since 1970 when the reminder is due. */
  at: number;
  /** Set when the reminder was due and Hive told the user. It stays until the user reacts. */
  firedAt?: number;
}

/** What opens the session of a reminder. */
export type ReminderTarget = Pick<
  Reminder,
  "id" | "folder" | "workspace" | "title"
>;

/** The API the preload script puts on `window.hive`. */
export interface HiveApi {
  platform: string;
  /** True when Hive runs with HIVE_DEBUG=1, so tests can drive the window. */
  debug: boolean;
  home: string;
  scan(
    folder: string,
    open: OpenTabRef[],
    includeSubfolders: boolean,
  ): Promise<ScanResult>;
  search(
    folder: string,
    text: string,
    includeSubfolders: boolean,
  ): Promise<string[]>;
  /** False when the session is open in another running Hive. The main process then tells the user. */
  canOpenSession(id: string): Promise<boolean>;
  /** Asks the user to confirm, then deletes a closed session from the disk. Gives true when it deleted. */
  deleteSession(folder: string, id: string, title: string): Promise<boolean>;
  readUsage(): Promise<UsageSnapshot | null>;
  hooksStatus(): Promise<HooksStatus>;
  installHooks(): Promise<HooksStatus>;
  /** The folder picker of the system. It opens in `startIn` when that is a folder, and otherwise in the home folder. */
  pickFolder(startIn?: string): Promise<string | null>;
  /** Marks a new session as temporary: Hive deletes its history when its process ends. */
  markTemporary(folder: string, id: string): void;
  /** Opens a menu of the system for a session, at a point of the page. */
  popupMenu(
    sessionId: string,
    entries: MenuEntry[],
    point: { x: number; y: number },
  ): void;
  /** Puts the menu of the selected session in the Session menu of the menu bar. Null means that none is selected. */
  setSessionMenu(sessionId: string | null, entries: MenuEntry[]): void;
  /** Reports a click in the menu of `popupMenu` or in the Session menu. A menu that closes without a click reports nothing. */
  onMenuPick(listener: (sessionId: string, action: string) => void): () => void;
  /**
   * Runs a command of Claude Code in a session. A session without a process can only get a new name. The main
   * process tells the user when it cannot run the command. Gives back true when it ran.
   */
  runCommand(
    folder: string,
    id: string,
    command: string,
    options: {
      /** The new name, for a rename. */
      name?: string;
      /** True when the screen proves that the prompt holds no text. The main process sees the keys only. */
      promptEmpty: boolean;
    },
  ): Promise<boolean>;
  /**
   * Makes a session temporary or keeps it, without a question to the user.
   * Gives true when the session now has the state that was asked for.
   */
  setTemporary(
    folder: string,
    id: string,
    temporary: boolean,
  ): Promise<boolean>;
  setOpenTabs(tabs: OpenTabRef[]): void;
  /** Opens a web link in the default browser of the system, where the user is already logged in. */
  openExternal(url: string): void;
  /** Puts text on the system clipboard. */
  writeClipboard(text: string): Promise<void>;
  /** The text on the system clipboard, and whether it holds an image. */
  readClipboard(): Promise<{ text: string; hasImage: boolean }>;
  pty: {
    attach(id: string, options: PtyAttachOptions): Promise<PtyAttachResult>;
    write(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    kill(id: string): void;
    /** Asks for a branch of a running session. Gives back false when it has no transcript yet, and nothing happens then. */
    branch(id: string, name?: string): Promise<boolean>;
    onBranch(listener: (branch: PtyBranch) => void): () => void;
    /** Claude Code branched the session of a tab in place. */
    onMoved(listener: (move: PtyMove) => void): () => void;
    onData(listener: (id: string, data: string) => void): () => void;
    onExit(listener: (exit: PtyExit) => void): () => void;
  };
  agents: {
    /** The agents that a session started, in the order they started. */
    list(folder: string, sessionId: string): Promise<AgentSummary[]>;
    /** The readable transcript of one agent. */
    transcript(
      folder: string,
      sessionId: string,
      agentId: string,
    ): Promise<TranscriptEntry[]>;
    /** Frees what the main process keeps for a transcript that no view shows. */
    release(agentId: string): void;
  };
  shells: {
    /** The background shells that a session started, in the order they first appear. */
    list(folder: string, sessionId: string): Promise<ShellSummary[]>;
    /** The last part of the output of one shell. */
    output(folder: string, sessionId: string, shellId: string): Promise<string>;
  };
  background: {
    /** The monitors, cron jobs and wake-ups of a session, in the order they first appear. */
    list(folder: string, sessionId: string): Promise<BackgroundSummary[]>;
    /** The detail text of one background task, or null when it is unknown. */
    detail(
      folder: string,
      sessionId: string,
      id: string,
    ): Promise<string | null>;
  };
  /** The number of sessions that wait for the user, and a PNG data URL of the badge to show on the taskbar. */
  setWaitingCount(count: number, badge: string): void;
  /** Opens a folder in the file manager of the system. */
  openFolder(path: string): void;
  /** Tells the main process which themes exist and which is current, for the Theme menu. */
  setThemeMenu(names: string[], current: string): void;
  /** A theme chosen in the Theme menu. */
  onSetTheme(listener: (name: string) => void): () => void;
  /** Tells the main process the current pane layout, for the Layout menu. */
  setLayoutMenu(layout: string): void;
  /** A layout chosen in the Layout menu. */
  onSetLayout(listener: (layout: string) => void): () => void;
  /** A new session chosen in the File menu. */
  onNewSession(listener: (temporary: boolean) => void): () => void;
  workspace: {
    /** What the page read at its start. */
    init: AppInit;
    /** Opens a workspace. It gives the settings and tabs of that folder, or the id of the Hive that owns it. */
    open(folder: string): Promise<WorkspaceOpenResult>;
    /** The workspaces that the user visited and that still exist, the newest first. */
    list(): Promise<WorkspaceListItem[]>;
    /** Gives the workspace back, when this Hive has no session in it any more. */
    release(folder: string): void;
    /** Saves some settings of a workspace. Other settings keep their values. */
    saveSettings(folder: string, patch: Partial<WorkspaceSettings>): void;
    /** Saves the tabs and panes of a workspace. */
    saveTabs(folder: string, tabs: unknown): void;
    /** Saves some of the global settings. */
    saveGlobal(patch: Partial<GlobalSettings>): void;
    /** The settings of the open workspace changed in another window, so this window follows. */
    onSettings(
      listener: (settings: Partial<WorkspaceSettings>) => void,
    ): () => void;
  };
  plugins: {
    /** The plugin directories of a workspace, from `plugins.json` in its folder. */
    read(folder: string): Promise<string[]>;
    /** Saves the plugin directories of a workspace. */
    write(folder: string, paths: string[]): Promise<void>;
    /** Tells for each path if it exists. */
    check(folder: string, paths: string[]): Promise<boolean[]>;
    /** Opens the JSON file of a workspace in the editor of the system. */
    openFile(folder: string): void;
    /** The menu asks for the plugin settings. */
    onEdit(listener: () => void): () => void;
  };
  reminders: {
    /** All reminders, the coming ones and the ones that fired. */
    list(): Promise<Reminder[]>;
    /** Sets the reminder of a session. A session that has one gets the new time. */
    set(reminder: Omit<Reminder, "firedAt">): Promise<void>;
    /** Removes the reminder of a session. */
    remove(id: string): Promise<void>;
    /** The list changed, because a reminder was set, removed or fired. */
    onChange(listener: (reminders: Reminder[]) => void): () => void;
    /** The user clicked the system notification of a reminder. */
    onOpen(listener: (reminder: ReminderTarget) => void): () => void;
  };
  update: {
    /** The newer release that the last check found, or null. */
    get(): Promise<UpdateInfo | null>;
    /** Asks the user, then closes Hive, installs the version that is ready and starts Hive again. */
    install(): Promise<void>;
    /** A check finds a newer release, or its download is done. */
    onAvailable(listener: (info: UpdateInfo) => void): () => void;
  };
  windows: {
    undock(id: string, title: string): void;
    dock(id: string): void;
    onDockedBack(listener: (id: string) => void): () => void;
    /** The user closed an undocked window itself, so its session is closed. */
    onClosed(listener: (id: string) => void): () => void;
    onReveal(listener: (id: string) => void): () => void;
    /** Ctrl+Tab and Ctrl+Shift+Tab, caught by the main process before the page sees the key. */
    onCycleTabs(listener: (backwards: boolean) => void): () => void;
    setTitle(id: string, title: string): void;
  };
}
