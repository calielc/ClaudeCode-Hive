# Hive: tech stack and architecture

This file describes how Hive is built, how to run and test it, and why. `docs/FEATURES.md` describes the product side. `CLAUDE.md` has the working rules for agents.

## 1. Stack

- App shell: Electron 45.
- Build: electron-vite 6 with Vite 8.
- Interface: React 19 with plain CSS.
- Language: TypeScript 7, with `strict` and the extra checks in section 11.1.
- Code style and lint: Biome 2, with its default style. Section 11.1 has the details.
- Terminal view: `@xterm/xterm` 6 with the fit and web links addons.
- Terminal process: `node-pty` 1.1, with prebuilt binaries and no compile step.
- Packaging: electron-builder 26.
- Git hook: Husky 9, with the pre-commit hook of section 11.1.
- Tests: `node:test`, run with `tsx`. Coverage: `c8`. The end-to-end tests drive the real app with `playwright-core`.

Dependabot keeps the direct packages at their latest versions (section 13). The `overrides` entry in `package.json` forces newer versions of some packages that the build tools bring in: `minimatch`, `tar`, `plist`, `semver`, `node-gyp`, and the `glob` of `test-exclude`. This clears their `npm audit` findings.

More `overrides` stop the deprecation warnings of the install: `@electron/asar`, `global-agent`, `lodash.isequal` and `rimraf`. `lodash.isequal` points to `fast-deep-equal`, which `electron-updater` uses in the app. `rimraf` points to `scripts/shims/rimraf`, a small replacement made with `node:fs` for the package `temp`. Remove an override when the parent package no longer brings in the old version.

## 2. Processes

- The main process (`src/main`) owns the Claude processes. It reads the session files, searches, watches the status files and shows notifications. It also creates windows and installs the hooks.
- The preload script (`src/preload/index.ts`) puts a typed API on `window.hive`. The type is `HiveApi` in `src/shared/types.ts`.
- The renderer (`src/renderer`) is the interface. The main window and each undocked window are separate pages of the same code. The hash route `#/terminal/<id>?title=...` selects the undocked view.

## 3. Files

- `src/main/window-close.ts`: decides what happens when an undocked window has closed. A dock request docks the tab again (`windows:docked-back`). Any other close closes the session (`windows:closed`). Quitting does nothing. The main process records a dock request in a set before it closes the window, and sets the quit flag in `before-quit`.
- `src/main/index.ts`: app start, windows, undock, menu, tray, IPC handlers, notifications and test seams.
- `src/main/sessions.ts`: scans the session files and reads the titles and the details of open sessions.
- `src/main/agents.ts`: lists the agents of a session and reads the transcript of one agent.
- `src/main/background.ts`: lists the monitors, cron jobs and wake-ups of a session from its transcript, reads the detail text of one, and finds the next run of a cron expression.
- `src/main/live-session.ts`: finds the session that a tab shows now. A tab is named after the id its process started with, but Claude Code moves a running process to a new session id on `/clear` and similar commands. Claude Code keeps `sessions/<pid>.json` for each running process, with the current `sessionId` and the earlier ids in `formerNames`. `liveSessionId` gives the current id of a running process that knows the tab id, and the tab id itself when none does. The agent, shell and background calls and the card details of open tabs read the transcript of that id. A process that holds the tab id itself wins over one that only had it before. A file of the process of the tab (by pid) also matches. `branchMove` tells a branch in place from a `/clear`: the new transcript must hold `forkedFrom.sessionId` (found by `forkParent`), and the new id must not run in another tab. `PtyManager` checks each running tab every 2 seconds, renames the process to the branch id and sends `pty:moved` with the old tab id, the new id and the original id. The page then renames the tab and the terminal (`followBranch`) and opens the original in a new tab. A tab in its own window is skipped.
- `src/main/tail.ts`: reads the end of a large file without the rest of it.
- `src/main/shells.ts`: lists the background shells of a session and reads the output of one shell.
- `src/main/agent-transcript.ts`: turns the file of an agent into readable items. It also finds the last model and tells if the agent is done.
- `src/main/paths.ts`: the Claude folder, the project folder name rule and the repository name.
- `src/main/search.ts`, `search.worker.ts`, `search-core.ts`, `fold-search.ts`: full text search in a worker thread.
- `src/main/plugin-dirs.ts`: the plugin lists. It keeps the paths that exist, builds the quoted `--plugin-dir` flags, checks and parses the list of a workspace, and reads the legacy file `~/.claude-sessions/plugins.json` for the one-time import. `pty.ts` reads the list of the workspace at each session start.
- `src/main/workspaces.ts`: the workspaces. The name rule (`workspace-<6 hex characters of a SHA-1 of the path>-<full path with dashes>`), the rename of the folders of former versions at the start (`renameFormerWorkspaces`), atomic JSON writes (a temporary file and a rename), the files of a workspace and of the whole app, the lock with the pid of the owner, the import of the former settings, and `openWorkspace`, which takes the lock and cleans the saved tabs for this start. `listWorkspaces` lists the visited workspaces that still exist, the one saved last first, for the list of the folder field. It checks the folders without blocking the main process, and a folder that does not answer in two seconds is left out. The main process keeps the set of workspaces that it holds and gives them all back at quit.
- `src/main/instance.ts`: the rules for several running Hives. It reads the `--workspace` argument, builds the arguments of a new Hive, makes the labels of the "Open Workspace in New Window" menu, and chooses the folder for the browser data (`claimProfile`).
- `src/main/reminders.ts`: the reminders. Pure rules (parse, set, remove, find the due ones) and `ReminderStore`, which keeps them in `~/.claude-sessions/reminders.json` and checks every 15 seconds (`HIVE_REMINDER_TICK_MS` changes it). A reminder in the past fires at once, so one that came due while Hive was closed fires at the next start. All running Hives share the file. Each change reads the file again under `reminders.json.lock`, so no Hive overwrites the change of another. If another running Hive owns the workspace of a reminder, a Hive leaves that reminder alone.
- `src/main/pty.ts`: the Claude processes, the output buffer and the batching. `sessionCommand` builds the command, also the command of a branch (`--resume <parent> --fork-session --session-id <new id>`). `write` follows the input of each process, and `branch` asks for a branch.
- `src/renderer/session-menu.ts` and `src/main/native-menu.ts`: the right-click menu of a session. `sessionMenu` describes the menu as plain data (`MenuEntry`), with an action name for each item. `openSessionMenu` in `actions.ts` sends it with `menu:popup`, and the main process opens it as a menu of the system with `Menu.popup`. A click comes back as `menu:pick` with the session id and the action name, and `runMenuAction` runs it. The page also sends the entries of the selected session with `session:menu` when they change, and the main process shows them as the Session menu of the menu bar. `dotIcon` draws the color dots. `components/SessionDialog.tsx` has the dialogs for a new name and for a time, because a menu of the system cannot hold a field.
- `src/shared/session-commands.ts` and `src/main/rename.ts`: the "Claude commands" of the right-click menu. `commandLine` builds the line for a command, and `cleanName` removes control characters from a name, so a name cannot press a key. The `sessions:command` call sends the line with `PtyManager.command`, which refuses when the line that `feed` follows is not empty or not certain. The keys often leave a doubt, for example after Escape or a panel. So the page also sends what the screen shows: `showsEmptyPrompt` in `src/renderer/prompt-screen.ts` is true only for the empty prompt of Claude Code, and then the command goes in. `renameTranscript` appends the `custom-title` and `agent-name` records for a session without a process.
- `src/main/branch-command.ts`: the pure rules that find the `/branch` command in the keys of a terminal. `feed` keeps a copy of the input line: printable keys add to it, Backspace removes the last character, and Ctrl+U and Ctrl+C clear it. An escape sequence (except the focus reports of the terminal), a lone Escape key, Tab, any other control key, a line feed, a backslash before Enter, and a write with several characters (a paste) make the line uncertain until the next Enter. A bracketed paste is skipped as a whole. If the line is certain and it is `/branch` or `/branch <name>` when Enter comes, `feed` reports a branch and the Enter does not go on.
- `src/main/status.ts`: watches the status files and reads the usage.
- `src/main/hooks.ts` and `hooks-settings.ts` with `scripts/hook.cjs` and `scripts/statusline-tap.cjs`: the hook installer and the two scripts that it installs.
- `src/main/pty-env.ts`: removes the variables that mark a Claude Code session, and its `NO_COLOR`, from the environment of a terminal. `scripts/start.ts` uses it too, so a Hive that you start from a Claude Code session draws in colour.
- `src/main/temporary.ts`: marks a new session as temporary (a file in the `temporary` folder of its workspace; the sweep also reads the old folder `~/.claude-sessions/temporary`) and deletes what Claude Code saved about it when its process ends, at quit, or at the next start. A new session is marked only when it has no transcript, so it cannot delete an existing one by mistake. `markExisting` marks a session with a transcript, when the user picks "Make temporary". `keepSession` removes the mark.
- `src/main/folder-path.ts`: turns a folder path into the absolute path of a folder that exists, with `~` for the home folder. The folder picker uses it for its start folder.
- `src/main/external-url.ts`: the links that can open outside the app.
- `src/main/update-check.ts`: the check for a newer release. It compares versions, takes the newest release with installers from the GitHub API and runs the timer.
- `src/main/self-update.ts`: the installed Windows app that replaces itself. It wraps `electron-updater`, says if the app is installed and finds another Hive that runs from the same folder.
- `src/renderer/panes.ts`: the pure placement logic of `docs/FEATURES.md`, section 4.
- `src/renderer/state.ts`: the store with the state shape, `setState`, `useStore` and the saving. A change saves after 300 ms, and only the file whose text changed is sent to the main process.
- `src/renderer/actions.ts`: all actions, the polling, the search and the tab operations.
- `src/renderer/terminals.ts`: one xterm for each session, with mount, fit, replay, links and the clipboard keys. The keys copy and paste through the main process (`clipboard:write` and `clipboard:read`), because the page clipboard needs a focused page and a permission, and it fails without a sound.
- `src/renderer/font-size.ts`: the limits of the font size, and the rule that turns wheel movement into steps, with one named notch for each kind of input (wheel, macOS wheel and pinch). `main.tsx` listens for Ctrl and the wheel in every window, and it tracks whether a real Control key is held to tell a pinch from a wheel, and `applyFontSize` in `terminals.ts` gives all terminals the size.
- `src/renderer/session-persist.ts`: the shape of the saved tabs and the parse that drops a bad value.
- `src/renderer/poll.ts`: asks for a value again and again, and skips a turn while the last request still runs.
- `src/renderer/badge.ts`: draws the badge image for the number of waiting sessions.
- `src/renderer/App.tsx`: the root of the page. It starts the polling, handles the menu events and the keys, and shows the left panel and the panes.
- `src/renderer/usage-forecast.ts`, `usage-color.ts` and `sidebar-width.ts`: the usage forecast and its label, the color of a usage bar, and the limits of the left panel width.
- `src/renderer/components/StateDot.tsx`: the state cell, with its text label.
- `src/renderer/components/`: `WorkspaceBlocked` (the notice for a workspace that another Hive owns), `Sidebar`, `FolderRow` (the folder field, a select-only combobox with the list of visited workspaces), `SidebarSplitter` (the width of the left panel), `Panes` (top bar, tabs, panes, splitters), `AgentView` (agent and shell list, agent transcript and shell output), `SessionDialog`, `Toasts` (the reminders that fired), `PluginsDialog` (the plugins of the open workspace), `UndockedView`, `reorder` and `a11y`.
- `src/renderer/reminder-time.ts`: the presets, tomorrow morning and the text of a reminder time.
- `src/renderer/token-level.ts`: judges the tokens of a prompt. It gives the share of the context window and the price of the prompt, each as `ok`, `warn` or `high`. `components/TokenChip.tsx` draws the context gauge and the usage chip with it, and `components/ModelBadge.tsx` draws the letter badge of a model.
- `src/renderer/themes.ts`, `format.ts`, `shortcuts.ts` and `styles.css`: themes and tag colors, formatting (also the short count and the model family), keys and styles.
- `e2e/`: the end-to-end tests. `app.ts` starts Hive, `fixture.ts` makes the fake sessions, and `fake-claude.cjs` replaces the `claude` command. See section 12.3.
- `docs/images/`: the pictures of the documentation. `npm run screenshots` takes them with `e2e/screenshots.ts`. The script starts the real app on a made-up home folder with demo sessions, agents and usage numbers. `e2e/demo-claude.cjs` draws the demo terminals. See section 12.4.
- `scripts/start.ts`: `npm run app`. It pulls `main`, installs the packages and the Electron binary when needed, and starts the built app, so the source code can replace the installer. `launch.sh`, `launch.ps1` and `launch.cmd` in the root only change to the repository folder and run it.
- `scripts/make-icon.cjs`: draws `build/icon.png`. Run it with `npx electron scripts/make-icon.cjs`.
- `scripts/next-version.ts`, `git-version.ts` and `release-version.ts`: the rules for the version of a release, the reading of git, and the command that the release workflow runs. `scripts/dist.ts` builds a local installer with a draft version. See section 14.
- `biome.json`, `.editorconfig`, `.gitattributes` and `.husky/pre-commit`: the lint and the style, the line endings and the commit hook. See section 11.1.
- `.github/`: the workflows `ci.yml`, `audit.yml`, `release.yml`, `installers.yml`, `pr-title.yml`, `pii-scan.yml` and `dependabot-automerge.yml`, and the files `CODEOWNERS` and `dependabot.yml`. The rules of the PII scan are in `.gitleaks.toml` in the root. See section 13.
- `scripts/brand-electron.cjs`: gives the dev `Electron.app` the name and the icon of Hive. `npm run dev` runs it first.

## 4. Data sources and formats

- Sessions: `~/.claude/projects/<folder-name>/<session-id>.jsonl`, with one JSON object on each line. `CLAUDE_CONFIG_DIR` moves the Claude folder.
- Folder name: the path with every character that is not a letter or digit changed to `-`. So `/Users/me/.x` becomes `-Users-me--x`, and `C:\Users\me` becomes `C--Users-me`.
- Sub folders: with "Include subfolders", Hive also reads the project folders whose name starts with the name of the workspace and a dash. The name alone is not enough, because `code/diff` and `code-diff` give the same one. So Hive takes `cwd` from the first or last 128 KB of the transcript and walks up to the folder that gives the name of the project folder. If that folder is below the workspace and still exists, the session is on the list. The search reads only the project folders that have such a session. The found folder stays in memory, because it never changes.
- Session name: Hive uses the last `custom-title` or `agent-name` record (from `/rename`). If none exists, it uses the last `ai-title`. If none exists, it uses the first user prompt (60 characters). Otherwise the name is "New Session". Hive reads the last 64 KB of the file first, then 512 KB.
- Card details: Hive reads the last 512 KB of the transcript backwards. It takes `gitBranch`, the `last-prompt` record, the model of the last assistant message and `cwd`. The `cwd` value gives the repository. Hive reads details for open sessions only.
- Model and effort of a session: `readSettings` in `src/main/session-settings.ts` reads the same tail. A reply holds `message.model` and `effort`, and `/model` and `/effort` write their answer in `<local-command-stdout>`. The newest one counts. With the effort "auto", a reply holds the level that Claude Code chose, so "auto" stays until the next `/effort`.
- Tokens of a prompt: `readTokens` in `src/main/sessions.ts` reads the same tail. It sums the `usage` of the assistant lines since the last real prompt, and it skips tool results and side chains. One reply is written as several lines with the same message id, so each id counts once. The context is the input of the newest request, with the cache. `partial` is true when the tail ends before the prompt, so the figure is at least that high. The window is 200k, or 1M when the context is above 200k.
- Agents: `<session-id>/subagents/agent-*.meta.json` has `agentType`, `description` and sometimes `finished`. The matching `.jsonl` gives the transcript and the model. A session can have hundreds of agents, so Hive reads only the end of each transcript, and reads the two files again only after they change.
- Done agent: an agent is done when `finished` is true, or when its last message is an answer with no tool call. An agent whose transcript is quiet for 15 minutes also counts as done. The interface hides a done agent 30 minutes after the last change.
- Shells: the transcript `<session-id>.jsonl` holds a `task_status` line for each shell, with `taskType` `local_bash`, `taskId`, `description`, `shell.command` and `outputFilePath`. A `<task-notification>` line with the same `<task-id>` marks the end. Hive reads only the last 6 MB of the transcript. A shell is done after its end note, or when the transcript is quiet for 15 minutes. The interface hides a done shell 30 minutes after its last line.
- Background tasks: the transcript holds a `Monitor`, `CronCreate`, `CronDelete`, `TaskStop` or `ScheduleWakeup` tool call, and its result starts or ends the task. A `<task-notification>` user entry with an `<event>` is an event of a monitor. Hive reads only the last 6 MB, caches the parsed tasks by file, modification time and size, and works out the status and the note from the clock on every call.
- Shell output: Hive never reads a path that the renderer sends. The renderer sends the folder, the session id and the shell id. Main takes the path from the transcript and reads it only when its last four segments are the project folder name, the session id, `tasks` and `<shell id>.output`, and when it is a regular file, not a link. It returns the last 512 KB, cut at a line start.
- Live session id: `~/.claude/sessions/<pid>.json` holds `pid`, the current `sessionId` and `formerNames` (each with the earlier `sessionId`). Hive uses it only for a process that still runs.
- State of a session: `~/.claude-sessions/status/<session-id>.json` with `{"state":"working|waiting|ready","ts":...}`. The hooks write it. For a waiting session, the file also holds the `message` and the `type` of the question.
- Usage: `~/.claude-sessions/usage.json` with `five_hour`, `seven_day` (`used_percentage` and `resets_at` in seconds) and `model_scoped`. The status line wrapper writes it.
- Settings of the app: `~/.claude-sessions/settings.json` holds `lastWorkspace`, `defaultTheme` and `dismissedUpdate`. A missing field takes its default.
- Workspace: the folder `~/.claude-sessions/workspace-<hash>-<path>`. It holds `settings.json` (`folder`, `layout`, `splitX`, `splitY`, `themeName`, `fontSize`, `tags`, `sidebarHidden`, `sidebarWidth`, `includeSubfolders`; a value of the wrong type is dropped), `plugins.json` (a list of paths), `tabs.json` (the tabs, their order, the undocked tabs, the pane contents and the selected pane), `temporary/<id>.json` (`{folder, pid}`) and `lock` (`{pid}`). Each file is written by a rename, so a reader never sees half a file.
- Lock: the first Hive that opens a workspace creates `lock` with its pid (`wx`, so only one creator wins). Another Hive reads the pid. If the process lives, the workspace is blocked. If not, the lock is removed and taken over. A Hive removes its locks at quit, and it gives a workspace back when it has no tab left in it.
- Session in two workspaces: a workspace with its sub folders can show a session of another workspace. Before a closed session opens, Hive reads `tabs.json` of each workspace that another running Hive owns (`sessionsOpenElsewhere`). A tab keeps its first id after `/clear`, so the list also has the sessions that running processes moved to from those tabs (`movedSessionIds`). A session with a tab there does not open, a saved tab of it does not come back, and you cannot delete it here.
- Tabs at the start: a saved tab stays when its process runs (a page reload) or its transcript exists (a restart, then it resumes). Other tabs are dropped. A tab in its own window returns to the tab bar when the window is gone.
- Import of the former settings: the preload hands the old `localStorage` text `hive.settings.v1` to the main process once. It goes to `~/.claude-sessions/legacy-settings.json`, the global file is filled, and a workspace takes what fits it when it opens for the first time: all settings for the old selected folder, the tags for the others. The plugin entries of the old `plugins.json` that applied to the folder go to the new `plugins.json`.
- Reminders: `~/.claude-sessions/reminders.json` is a list of `{id, folder, workspace?, title, at, firedAt?}`. `workspace` is the workspace where the user set it, when that is not the folder of the session. `firedAt` marks a reminder that fired and waits for the user.

- Browser data: Chromium does not let two processes share one folder. The first plain start uses the normal folder of Electron. Every other Hive uses `~/.claude-sessions/instances/<n>`, with the first number whose `<n>.lock` is free. This data holds no settings of Hive. With `--user-data-dir`, as in the tests, Hive uses that folder and takes no number.

## 5. IPC

- Calls with an answer: `sessions:scan`, `sessions:search`, `sessions:canOpen`, `agents:list`, `agents:transcript`, `shells:list`, `shells:output`, `background:list`, `background:detail`, `usage:read`, `hooks:status`, `hooks:install`, `dialog:pickFolder`, `plugins:read`, `plugins:write`, `plugins:check`, `workspace:open`, `workspace:list`, `reminders:list`, `reminders:set`, `reminders:remove`, `sessions:delete`, `sessions:setTemporary`, `clipboard:write`, `clipboard:read`, `pty:attach`, `pty:branch`, `update:get` and `update:install`.
- Two calls that the preload makes at start and waits for: `app:home` and `app:init`. `app:home` returns the home folder from the operating system, not from the `HOME` variable. A shell can set `HOME` to a path style that Windows does not use. `app:init` gives the global settings and the open workspace (or the pid that blocks it), so the first render has its settings. An undocked window sends `readonly`, so it never takes a lock.
- Messages without an answer: `menu:popup`, `session:menu`, `tabs:setOpen`, `agents:release`, `app:openExternal`, `app:openFolder`, `plugins:openFile`, `workspace:release`, `workspace:saveSettings`, `workspace:saveTabs`, `global:save`, `badge:set`, `theme:menu`, `layout:menu`, `sessions:temporary`, `pty:write`, `pty:resize`, `pty:kill`, `windows:undock`, `windows:dock` and `windows:setTitle`.
- Events to the pages: `menu:pick`, `pty:data`, `pty:exit`, `pty:branched`, `pty:moved`, `windows:docked-back`, `windows:closed`, `windows:reveal`, `layout:set`, `theme:set`, `shortcut:cycle`, `menu:newSession`, `plugins:edit`, `workspace:settings`, `reminders:changed`, `reminders:open` and `update:available`.

## 6. Terminal lifecycle

- A process starts at the first mount of its terminal, with the real size. `pty:attach` starts a process that does not run yet. For a running process, it returns the output buffer.
- The main process keeps the last 2 MB of output for each process. It sends the output in groups every 8 ms.
- A branch is a process that starts as a copy of a running session. The main process checks that the transcript of the parent exists in its project folder. Then it makes a new id and sends `pty:branched` with the id of the parent, the new id and the name. The main window opens a tab for the new id and attaches with `forkOf` set to the parent. `forkOf` is used for the first start only, so after a page reload the tab attaches to the running process, and after a restart of Hive it resumes from its own transcript. `PtyManager.write` sends Ctrl+U to the parent to clear the typed line. The call `pty:branch` starts the same branch without the keys, for the menu item, and it sends nothing to the parent. It gives back false when the session has no transcript.
- A process lives until its tab closes or the app quits. A page reload does not end it. After a reload, the restored terminals attach again and replay the buffer. Then a small resize makes Claude Code draw the screen again.
- The terminal of a session lives in the page as long as the tab, also while no pane shows it. A pane only moves the terminal view into its container.
- A timer starts a terminal, not `requestAnimationFrame`. A covered or minimized window runs no animation frames, but it must still start its sessions. The option `backgroundThrottling` is off.
- `node-pty` starts processes through a helper file with the name `spawn-helper`. npm can install it without the execute permission. Then every start fails with `posix_spawnp failed`. `pty.ts` sets the permission before the first start. The `postinstall` script does the same.

## 7. Search

`fold-search.ts` searches a buffer for a text. It ignores case for ASCII letters. It finds the rarest letter of the text with the fast `Buffer.indexOf`, in both cases. It compares the full text only around those hits.

A worker thread reads the files, 4 at a time. The search takes about 1.1 seconds for 2 GB. The system `grep` took 39 seconds for the same folder, so Hive does not use it. The search needs no external tool, so it also works on Windows.

## 8. Hooks and the status line

The "Install hooks" button calls `installHooks()` in `src/main/hooks.ts`. The function does these steps:

- It writes `hook.cjs` and `statusline-tap.cjs` into `~/.claude-sessions`.
- It stops with a message when `~/.claude/settings.json` is not valid JSON. Otherwise it saves the file as `settings.json.bak-hive` once, keeps that first backup, and writes the new settings by a rename.
- It removes the older hook entries of Hive, also those of the former Python version. It keeps all other hooks and settings.
- It adds one hook for each of `SessionStart` (ready), `UserPromptSubmit` (working), `PreToolUse` (working), `Notification` (waiting), `Stop` (ready) and `SessionEnd` (deletes the status file).
- It ignores a `Notification` of type `idle_prompt`, because the turn is already finished.
- It replaces the `statusLine` command with the wrapper. The original command is in `statusline-original.txt`. It runs after the wrapper, with the same input.

The scripts run with the real `node` that the login shell finds. Without Node, they run with the binary of Hive as Node (`ELECTRON_RUN_AS_NODE=1`). A second run changes nothing.

## 9. Security

`contextIsolation` and `sandbox` are on. The page has a content security policy. `index.html` is loose for the dev server (inline scripts and a web socket for hot reload), and the build makes it strict: `script-src 'self'` and `connect-src 'self'` (`electron.vite.config.ts`, checked by `e2e/security.e2e.ts`). A link never opens an app window. The app blocks navigation away from itself, and the only local page that it allows is its own built `index.html`. The link then goes to the system browser, but only for `http`, `https` and `mailto`.

## 10. Performance numbers

- A scan of 59 sessions takes about 20 ms. It takes 3 ms for unchanged files. Hive caches titles by file time.
- Hive reads the session folder every 1.5 seconds and the usage file every 5 seconds. The main process reads the status files every second.
- The agent and shell list of an open session refreshes every 2 seconds. The transcript of an open agent and the output of an open shell refresh every 1.5 seconds. While a refresh still runs, the next one is skipped.

## 11. Build and run

- Run `npm install`, then `npm run dev`.
- First, `scripts/brand-electron.cjs` gives the dev `Electron.app` in `node_modules` the name "Hive" and the Hive icon (macOS only). Then the menu bar and the Dock do not show "Electron". The script signs the bundle again with an ad hoc signature.
- A new install of Electron resets this change. The next `npm run dev` sets it again.
- After the start, the interface reloads hot. If you change a file with the app state, the page reloads and the tabs come back.
- `npm run dev:watch` also restarts the whole app after a change in the main process. A restart ends all terminals. Do not use it for Hive inside Hive.
- `npm test` runs 493 unit tests. They cover the placement rules, the font size, the width of the left panel, the usage forecast and bar color, the tab reorder, the saved session, formatting, the token reading and levels, the scanner, the search, the paths, the link rules, the agent transcripts and the agent list, the background tasks and the cron schedule, the status and usage files, the merge of the hook settings, the `/branch` command and the branch command line, the update check and the self-update, and the version rules of the releases (also against a real git repository).
- `npm run test:coverage` runs the unit tests under `c8` and fails when the coverage drops under the thresholds in `.c8rc.json` (lines and statements 92, functions 92, branches 86). It counts the logic that the unit tests can reach (`src/main`, the pure files of `src/renderer` with the store and the themes, two small components and `scripts`), and a file that no test loads counts as 0 percent. `src/main/index.ts`, `hooks.ts`, `search.ts` and its worker, the preload script, the screens, `actions.ts` and the terminal code stay out, because only the end-to-end tests cover them. The measure on Linux on 2026-12-12 was lines 96, functions 95 and branches 90. The terminal tests of `pty.ts` start real processes through the fake command of the end-to-end tests. A process that ends by itself keeps node-pty open on Windows, so that one test skips there.
- `npm run test:e2e` builds the app and runs the end-to-end tests. They start the real app, so they need a screen. See section 12.3.
- `npm run typecheck`, `npm run lint`, `npm run build` and `npm run dist` (an installer for the current system, with a draft version, see section 14.1) are also available. `npm run lint:fix` formats the code and applies the safe fixes.
- The installers are not signed with a trusted certificate, because none exists. Section 14 has the details. On macOS, open the app with a right click and "Open".

### 11.1 Strict checks and style

- The compiler runs with `strict` and these extra options: `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride` and `forceConsistentCasingInFileNames`. With `noUncheckedIndexedAccess`, a read from an array or a record can give `undefined`. Handle that case in the code.
- Biome checks the code and formats it. The file `biome.json` holds the rules. The style is the common Prettier style: double quotes, semicolons, trailing commas, 80 columns and 2 spaces. Biome has these defaults, so the config only sets the spaces.
- The lint rules are the recommended set, plus these errors: unused imports, variables and parameters, `any`, non-null assertions, floating promises, hook dependencies, `console`, import cycles and shadowed names. `console` is allowed in `scripts/`, in `e2e/` and in `src/main/index.ts`, because they print on purpose.
- A rule that does not fit one place can be turned off there with a `biome-ignore` comment. The comment must give the reason after the colon.
- Husky runs the hook `.husky/pre-commit` before each commit. The hook runs `biome check --staged`, so it checks only the files in the commit, and it never changes a file. If it finds a problem, the commit stops and the message says to run `npm run lint:fix`. `npm install` sets the hook up, through the `prepare` script, and it sets `core.hooksPath` to `.husky/_` for this clone. `git commit --no-verify` skips the hook. The CI runs the same lint on each pull request, so a skipped hook cannot reach `main`.
- Every text file uses LF line endings. `.gitattributes` and `.editorconfig` set this, and Git does not convert line endings on this repository. The `.editorconfig` sets UTF-8, two spaces for the indent, a final newline and no trailing spaces for all files. It has a section for each file type of the repository (TypeScript, JSON, YAML, Markdown, HTML, CSS and shell) and for the types that a project often gets (Makefile, Go, Python, Rust, Java, Kotlin, C#, PowerShell and Git files). The line width of 80 applies to code. Markdown, patches, snapshots and the license keep their own layout. Most editors read it. It matches the values of `biome.json`.

## 12. Tests with the real window

### 12.1 Test seams

- `HIVE_DEBUG=1`: puts `window.__hive` in the page with all actions, `getState`, `terminalText` and `pointOf`.
- `HIVE_PTY_COMMAND`: runs this command in each terminal instead of Claude. `{id}` in the command becomes the session id. `{parent}` becomes the id of the session that a branch starts from, and an empty text for any other session.
- `HIVE_SCREENSHOT=<file.png>`: saves a picture of the window and quits. Other windows get `<file>.window1.png` and so on.
- `HIVE_EXEC_JS`, `HIVE_WAIT_MS` and `HIVE_PROBE_JS`: run a script in the page, wait, then run a probe and print its result.
- `HIVE_OPEN_LOG=<file>`: writes links to a file instead of an open in the browser.
- `HIVE_UPDATE_URL=<address>`: makes an app that is not installed check for updates at this address, which the tests answer with a local server. `HIVE_UPDATE_DELAY_MS`, `HIVE_UPDATE_INTERVAL_MS` and `HIVE_UPDATE_RETRY_MS` change the times. `HIVE_UPDATE_CURRENT_VERSION` replaces the version of the app, because an app that is not installed reports the version of Electron, or "0.0" on Linux. `HIVE_UPDATE_LOG=<file>` writes a line for each step of the check.

### 12.2 Lessons

- Run the Electron binary from `node_modules` directly, with `--user-data-dir=<temp folder>`. Never share the data folder with a running Hive.
- Remove `ELECTRON_RENDERER_URL` from the environment of a test run, with `env -u ELECTRON_RENDERER_URL`. A shell inside the dev app inherits it. Then the test loads the dev server and not the build.
- A window that other windows cover does not paint, and its picture shows an old frame. Test mode sets the Chromium switches that make the window paint at all times.
- On macOS, `date +%N` does not work. Use plain `date` in fake commands.
- After a new selection, the app moves the keyboard to the terminal at 0, 80 and 300 ms. A test that moves the focus itself must call `settleFocus()` from `e2e/app.ts` first. A text field in use keeps the focus.
- An app that is not installed reports the version of Electron, and on Linux it reports "0.0". Do not rely on `app.getVersion()` in a test. Use `HIVE_UPDATE_CURRENT_VERSION`.
- Run a test that fails now and then 10 or 20 times in a loop before you call it fixed. `Emulation.setCPUThrottlingRate` of the Chrome DevTools protocol slows the page and makes a race show.
- `npm run test:e2e:docker` runs the end-to-end tests in a container, on a virtual screen (`scripts/e2e-docker.ts`, `e2e/docker/Dockerfile` and `e2e/docker/run.sh`). The window of the app never opens on your desktop, so the run does not take the focus from your work. It copies the sources into the container without `node_modules`, installs the packages there (with an npm cache volume) and runs `xvfb-run npm run test:e2e`. The image uses Node 26, like the CI.
- To run the Linux jobs of the CI on a Windows or macOS machine by hand, use Docker. Start a container from `node:24-bookworm`. Copy the sources into it without `node_modules`, `out` and `dist`. Install the system libraries of Electron (`xvfb`, `libgtk-3-0`, `libnss3`, `libgbm1`, `libasound2` and a few more) with `apt-get`, run `npm ci`, and then run `xvfb-run --auto-servernum npm run test:e2e` with `SHELL=/bin/bash`. This found a fault that only Linux showed.

### 12.3 End-to-end tests

The tests in `e2e/` start the built app (`out/main/index.js`) with Playwright and use it like a user. They click, type and press keys, and they read the page. There is one file for each area, for example `tabs.e2e.ts`, `agents.e2e.ts`, `workspaces.e2e.ts` and `reminders.e2e.ts`.

- Each test file starts its own copy of Hive with a fresh fixture. The fixture is a throw-away home folder with four fake sessions, and it can hold fake agents. The run sets `HOME`, `USERPROFILE` and `CLAUDE_CONFIG_DIR` to this folder, and it uses its own `--user-data-dir`. A test never touches your real sessions and never disturbs a Hive that runs at the same time.
- `fake-claude.cjs` (its argument `prompt` draws the prompt of Claude Code) replaces `claude` through `HIVE_PTY_COMMAND`. It prints `HIVE-E2E-READY` and echoes each input, so a test can see what the terminal sends. It prints its arguments after the marker. The argument `raw` puts the terminal in raw mode, so each key arrives at once, like at the prompt of Claude Code.
- The tests read the state of the page with `window.__hive`. This needs `HIVE_DEBUG=1`, which the launcher sets.
- Use `eventually()` from `e2e/app.ts` for anything that changes after a delay, such as the list of agents, which refreshes every 2 seconds. Do not use fixed sleeps.
- Playwright cannot click in a menu of the system. `launchHive` replaces `Menu.prototype.popup`, so a test opens the menu with `openMenu` and clicks an item with `pickMenu`. One test in `keyboard-and-menu.e2e.ts` opens the real menu and closes it.
- The files run one at a time. Each file starts and closes its own app.
- A test has 120 seconds (`--test-timeout`). `close()` in `e2e/app.ts` ends the process of the app by force when the app does not close within 15 seconds, and the CI job has 20 minutes. A hang then fails the run and does not block it.
- On Linux, the tests need a screen. Run them with `xvfb-run`. The launcher adds `--no-sandbox` on Linux.
- The path of the repository must not contain a space, because the fake command is part of a shell command line.

### 12.4 Pictures for the documentation

- Run `npm run screenshots` to take the pictures again. The command builds the app, starts it with `e2e/screenshots.ts` and saves the pictures in `docs/images`. It needs a screen.
- The pictures show demo data only. The home folder is made up and has the name `acme-shop`. The sessions, the agents, the usage numbers and the terminals are made up. A picture never shows a real session, folder or file.
- `e2e/demo-claude.cjs` replaces `claude` through `HIVE_PTY_COMMAND` with `{id}`. The last character of the session id chooses the scene that it draws.
- Take the pictures again after a change that you can see in the interface, and commit the new files. A picture that no longer matches the app is worse than none.
- A picture is a PNG of about 50 to 200 KB. Keep the number of pictures small, because each new version of a picture stays in the history of git.

## 13. Pipelines and updates

- `.github/workflows/ci.yml` runs on each push to `main` and on each pull request. The job "Typecheck, test and build" runs `npm ci`, `npm run typecheck`, `npm run lint`, the unit tests and `npm run build` on Ubuntu and on Windows. On Ubuntu the unit tests run with coverage (`npm run test:coverage`): a drop under the thresholds fails the job, a table goes to the job summary (`scripts/coverage-summary.ts`) and the folder `coverage` stays as an artifact for 14 days. Windows runs `npm test`. The install skips the Electron binary, because these steps do not need it. The job "End-to-end tests" runs `npm run test:e2e` on both systems, with the Electron binary and, on Linux, with `xvfb-run`.
- `.github/workflows/audit.yml` runs `npm audit`. It runs when `package.json` or `package-lock.json` changes, and every Monday at 05:00 UTC. A finding of high severity or more in the packages that ship in the app fails the run. A finding in the build tools only gives a warning, because a fix does not always exist.
- `.github/dependabot.yml` configures Dependabot. Each week it opens pull requests for the npm packages and the GitHub Actions. The minor and patch updates of npm come in one grouped pull request, and each major update gets its own. The titles start with `chore(deps):`, so they pass the title check and give a patch release. Dependabot security alerts and security updates are on. The owner checks each major update, and tests a major update of `electron`, `node-pty`, `electron-builder` or `@xterm/xterm` by hand first.
- `.github/workflows/dependabot-automerge.yml` turns on auto-merge for each Dependabot pull request that is not a major update. The pull request then merges by itself when the required checks pass. The workflow uses the secret `AUTOMERGE_TOKEN`, a token of the owner, because the token of the workflow cannot bypass the review rule.
- `.github/workflows/pii-scan.yml` runs Gitleaks on each pull request and on each push to `main`, in the job `pii`. A secret or personal data in a commit blocks the merge.
- Two rulesets protect the branch `main`. "Protect main" has no bypass. A change reaches `main` only through a squash-merged pull request, with a linear history and every review thread resolved. The required checks must pass: the four CI jobs ("Typecheck, test and build" and "End-to-end tests", each on Ubuntu and on Windows), `title` and `pii`. The branch must contain the current `main` (the "strict" setting), so the checks run on the result of the merge. No one can force-push to `main` or delete it.
- "Require review" asks for the approval of the owner, whom the file `.github/CODEOWNERS` names. A new commit in the pull request removes the approval. The repository admin (the owner) can bypass this ruleset, in the mode "pull request" only, because GitHub does not let you approve your own pull request. The bypass skips only the approval, never the checks, and does not allow a push to `main`. The owner brings `main` into the pull request first (`gh pr update-branch <number>` or the button on the page), waits for the checks and then merges with `gh pr merge <number> --squash --admin`.
- `.github/workflows/pr-title.yml` checks the title of each pull request, in the job `title`. The title must have the form `type: description` with a known type.
- The steps of a change: make a branch, commit there (the pre-commit hook runs), push it, open a pull request with a title in the form `type: description`, wait for the checks, bring `main` into the branch and squash merge. The squash commit takes the title of the pull request as its message. The release workflow reads that message (section 14).
- Do not accept the `--force` fixes of `npm audit`. They downgrade Vite and electron-builder.

## 14. Releases

The workflow `.github/workflows/release.yml` gives each merge to `main` a version, a tag and a release on GitHub. The release has notes and no installers, except a major release. The workflow `.github/workflows/installers.yml` builds the installers and adds them to a release. It starts by itself for a major release, and by hand for any other.

### 14.1 Versions

- The version follows Semantic Versioning. The commit types decide it, as in Conventional Commits. A `feat` commit gives a minor version (2.0.0 to 2.1.0). A `fix` or `perf` commit gives a patch version (2.0.0 to 2.0.1). A `!` before the colon, as in `feat!: ...`, or a line that starts with `BREAKING CHANGE:` in the message, gives a major version (2.0.0 to 3.0.0).
- Every other type (`docs`, `test`, `chore`, `ci`, `build`, `style`, `refactor`) gives a patch version, because each merge makes a release. This includes the dependency updates of Dependabot, which use `chore(deps)`.
- The job "Choose the version" runs `scripts/release-version.ts`, which reads git through `scripts/git-version.ts`. It finds the highest tag `vX.Y.Z`, reads all commit messages since that tag and takes the biggest change. The rules are in `scripts/next-version.ts`, and `scripts/next-version.test.ts` tests them.
- The tag is the version. The file `package.json` keeps its old number in the repository, and nothing is committed to `main`. Inside the installer build, `npm version` sets the new number. The installers and the app itself then report the new version, and the update notice (section 9 of `docs/FEATURES.md`) compares against it.
- The commit message is the title of the pull request when you squash merge. Squash merge the pull requests. The workflow `.github/workflows/pr-title.yml` fails if the title is not `type: description` with a known type, and the ruleset requires it.

### 14.2 The release

- The `release` job of `release.yml` runs on each push to `main`. It creates the release "Hive <version>" with the tag `v<version>` on the commit of the push, and marks it as the latest release. The notes list the commits since the last tag, without the `chore`, `ci`, `docs`, `test`, `build` and `style` commits. The release has no installer files. It takes seconds, so each merge can have one.
- The drafts of the old flow (a draft with installers for each change, with the marker `hive-auto-release` in the notes) are removed by this job. A draft that the owner made by hand stays.

### 14.3 The installers

- The build is costly, so it runs by itself only for a major release. The `installers` job of `release.yml` calls it with the new tag after the release exists. For any other release it runs on demand. In the Actions tab, choose the workflow "Installers" and "Run workflow". Give the tag of a release (for example `v2.2.0`), or leave it empty for the latest release. The workflow checks out the code of that tag, so the installers match the release.
- The workflow builds on two runners. The Windows runner makes an NSIS installer (`Hive-<version>-win-x64.exe`). The macOS runner makes a `.dmg` and a `.zip` for Apple Silicon (`arm64`) and for Intel (`x64`). `npm version` sets the number of the tag inside the build, so the app reports the version of the release.
- After the build, each runner starts the unpacked app and runs `e2e/packaged.e2e.ts`. This test proves that the app starts, that the native module `node-pty` loads from the packaged files and that the app reports the version of the build. The tests of the code itself run on each pull request, so the installer build does not repeat them.
- The `upload` job adds the files to the release. `--clobber` replaces the files of an earlier build of the same release. The files also stay as workflow artifacts for 7 days.
- A local `npm run dist` does the same version choice, with `scripts/dist.ts`. It builds with the next version and the mark `-draft.<n>`, where n is the number of commits since the last release, for example `Hive-2.1.0-draft.3-win-x64.exe`. It passes the version to electron-builder with `-c.extraMetadata.version`, so `package.json` does not change. A draft is older than the release with the same numbers, so a draft build still shows the update notice when the real release exists. Other arguments go to electron-builder, for example `npm run dist -- --win --dir`. The workflow uses `npm run dist:release`, which builds with the version that `npm version` set.
- To run the packaged test against a local draft build, set `HIVE_EXPECT_VERSION` to the draft version that `npm run dist` prints, and `HIVE_E2E_PACKAGED` to the unpacked app.
- A tag that the owner pushes by hand starts nothing. The release workflow starts only on a push to `main`, and the installer workflow only by hand.
- `electron-builder` does not rebuild `node-pty` (`npmRebuild` is `false`), because the package has prebuilt binaries for all systems. A rebuild needs a C++ toolchain, and it fails on a plain Windows machine.
- The installers are not signed with a trusted certificate. Windows SmartScreen warns about an unknown publisher. On macOS, the hook `scripts/ad-hoc-sign.cjs` gives the app an ad hoc signature, because Apple Silicon reports an unsigned app as damaged. The app is not notarized, so the user must open it once with a right click and "Open".
- To sign the installers later, add the certificate as repository secrets and set the `CSC_LINK` and `CSC_KEY_PASSWORD` variables in the build step. The hook then does nothing on macOS. Notarization needs more settings.
- The Windows build also makes `latest.yml` (the version, the file name and the SHA-512 hash of the installer) and a `.blockmap` file. The installed apps read them. The `upload` job adds `latest.yml` last, so the installer that it names is already there.

### 14.4 The update of the app

- An installed app reads the public list of releases of this repository (`https://api.github.com/repos/calielc/ClaudeCode-Hive/releases`) 15 seconds after the start and every 4 hours. The call needs no token. GitHub allows 60 calls an hour for each address, which is far more than this needs. A failed check or download tries again after one minute, up to three times in a row.
- The app takes the newest release that is newer than `app.getVersion()` and holds `latest.yml` (on macOS, a `.dmg`). The latest release is often not that one, because most releases have no installers. For the same reason the check reads more pages of the list, up to 10 pages of 100 releases.
- `electron-updater` normally reads the latest release only. So the app gives it the folder of the chosen release as a `generic` feed. It downloads the installer, checks the SHA-512 hash and runs the installer without questions at the restart or when the app closes.
- The installer of `electron-builder` ends every process that runs from its folder. Each Hive window with its own workspace is such a process, with sessions in it. So `self-update.ts` asks Windows (PowerShell, `Win32_Process`) for other main processes of the same program before an install. If there is one, or if Windows does not answer, Hive does not install.
- The installers are not signed, so the hash protects against a broken download only. Who can change a release on GitHub can change what the apps install.
- The app replaces itself only when the uninstaller is next to it, which the Windows installer puts there. macOS needs a Developer ID signature for this, which the app does not have.

## 15. Decisions and why

- Husky for the pre-commit hook. It is the common tool, and `.husky/pre-commit` is a plain file in the repository. Biome checks the staged files itself with `--staged`, so lint-staged is not needed.
- Changes go through pull requests and are squash merged. The title of the pull request is the commit message, and its type chooses the version. This gives one commit for each change and a version rule that needs no extra file.
- Each merge makes a release (trunk-based), and the installers are built only for a major release or on demand. The build costs a Windows and a macOS runner, and most merges do not need it. A major release is one that users must get, so it is built at once. The owner starts the build for any other release that users should get.
- The version lives in the tag and not in `package.json`. A bot must not commit to a protected `main`, so the build sets the number for itself.
- The installed Windows app updates itself, and macOS shows a notice only. A self-update on macOS needs a signed app, and none exists yet. The user chooses the restart, because it ends all terminals.
- The MIT license. It is short, common and permissive, and the OSI approves it, which the free signing program SignPath Foundation needs. The main dependencies (Electron, React, xterm.js, node-pty) are MIT or similar, so they do not limit the choice. The file `LICENSE` has the text, and `package.json` has the `license` field. The installers must carry the licenses of the bundled packages. Electron adds its own. A generated notices file for the other packages is not made yet.
- Biome, not ESLint. TypeScript 7 is the native compiler and has no JavaScript API. `typescript-eslint` needs that API, so it cannot run on this project. Biome has its own parser, needs no other package, and does both lint and format. It has no rules that use the full type information. The compiler covers that part.
- Electron, not Tauri. The terminal needs a pseudo terminal. `node-pty` has prebuilt binaries, so there is no Rust and no compile step. The owner knows TypeScript.
- Hive replaces Swift in the same repository. The owner wanted one code base for all systems. The `swift-v1` tag keeps the old app.
- The placement rules are pure functions. The rules are tricky. The pure form makes them testable and stable.
- Hive has its own search. The system `grep` was too slow. A buffer search in a worker takes about 1 second and needs no external tool.
- The hooks are Node scripts. Windows can have no Python. A machine without Node still runs the scripts, because Hive can use its own binary.
- A new window is a new process, not a second window of one process. The main process has one open workspace, and the terminals, the menu, the badge and the notifications follow it. A separate process needs no change there, and a crash or a restart ends the sessions of one workspace only. The cost is the main, GPU and network process of each Hive, about 285 MB on Windows on 2026-12-24.
- Processes outlive the page. A hot reload must not end the sessions of a developer who runs Hive inside Hive.
