# Hive: product features

This file describes what Hive does for the user. `docs/TECH-STACK.md` describes the technical side. `CLAUDE.md` has the working rules for agents.

## 1. What Hive is

Hive lists the Claude Code sessions of a folder on the left. It runs the real `claude` command in terminal panes on the right. It shows which sessions work, which sessions wait for you, and which sessions are ready. It runs on macOS, Windows and Linux. The CI runs the automated tests on Windows and Linux. The installer build checks macOS.

The owner is a developer who runs many sessions in parallel. The goals are a view of all sessions at a glance and fast switching. The app also puts sessions side by side. It signals a session that needs attention.

![Hive with two sessions side by side](images/overview.png)

All pictures in this file show demo data. The sessions, the folder and the terminals are made up. `npm run screenshots` takes them again from the real app.

## 2. The left panel

<img src="images/left-panel.png" alt="The left panel: folder field, search field, status counts, three open sessions as cards, the sessions of the last 24 hours and the usage limits" width="300">

From the top: the folder field and the search field, the counts of working, waiting and ready sessions, the open sessions as cards, the other sessions as rows, and the usage limits. The first card is selected. It has an agent list, with the Session row last.

- **Hide the panel.** The button at the left of the top bar hides the whole left panel, and the same button shows it again. The key is Cmd+B on macOS and Ctrl+B elsewhere. The panes then use the full width. Hive saves the choice. The panel keeps its state while hidden. The search key shows the panel again and focuses the search field.
- **Change the width.** Drag the right edge of the left panel to make it wider or narrower. The width stays between 200 and 600 pixels. A double click on the edge sets it back to 320 pixels. Hive saves the width for the workspace.
- **Folder field.** A row with the label "Folder" and a field that shows the folder whose sessions are on the list. The field is a button with an arrow at its right, and you cannot type into it. A click on the field, or the Down arrow key, opens a list of all the workspaces that you visited and that still exist, the one that you changed last first, with a check mark on the open one. A click on a workspace, or Enter or Space on the highlighted one, opens it. The last item of the list, "Select a new folder…", opens the folder picker of the system and opens the folder that you pick as a workspace. The Up and Down keys move through the list, and Escape closes it, and so does a click outside it. A new folder opens its workspace (see "Workspaces"). The first start uses the home folder of the user. The field shows the home folder as its own name. It shows other folders with "~" for the home folder.
- **Include subfolders.** The "Subfolders" checkbox, on the same line as the folder field. When it is on, the list, the counts and the search also cover the sessions of every folder below the workspace that still exists. Such a session shows its path below the workspace under its name, and it resumes in its own folder with the plugins of that folder. A new session still starts in the folder of the workspace. The checkbox starts off, and Hive saves it for the workspace. If the session has a tab in another running Hive, you cannot open or delete it here, and a message says so.
- **Search.** The field searches the names of the sessions. It also searches the full text of the conversations, with the work of sub-agents. Names match at once. The search of conversations starts 300 ms after the last key. It needs 2 characters. A result that matches only in a conversation shows the note "found in the conversation". Escape clears the field.
- **Status counts.** Three numbers show the sessions that work, wait and are ready. They count the open sessions and the sessions of the last 24 hours.
- **Open section.** This section has no heading and comes first. It has one card for each session that is open in a tab, in tab order. It also holds a new session that has no file yet. It also holds a tab from another folder.
- **Last 24 hours section.** It lists the sessions of the selected folder from the last day that are not open. Each session has one plain row with its age. A click on the heading folds the section. The section starts open.
- **Older section.** It lists the rest of the sessions as plain rows. A click on the heading folds the section. The section starts folded. Both headings show the number of sessions.
- **One place for each session.** A session is never in two sections. When you open a session, it moves up to Open. When you close its tab, it moves back.
- **Card content.** A card shows the name as its title in a tinted band across the top. The card has no divider lines. Then come the agent rows, the Session row, and under it the footer: the age of the last update at the left, then the last prompt, then what it used at the right end (see section 3).
- **Session row.** The last row of the agent list stands for the session itself. It shows the state cell of the session (working, waiting or ready), the word "Session", the size of the context, and the model badge at the right end. Hover over the row to read the repository (the folder that holds `.git`) and the branch. The card has no chips for them. A click on the row shows the terminal.
- **Model badge.** The model has no name on the card. A small badge with a letter marks the family: F for Fable (pink), O for Opus (purple), S for Sonnet (blue), H for Haiku (teal), and a grey "?" for any other model. The badge shows on the Session row and on each agent row, always at the right end, so the badges line up in one column. The letter is the cue, and the color only helps. Hover over a badge to read the full name and the model id, for example "Sonnet 5.5 (claude-sonnet-5-5)".
- **Context chip.** On the Session row, before the model badge, a chip shows the size of the context, for example "ctx 120k". It is all the input that the newest request sent, the cache included. Every request of a prompt reads it again, so a large context makes each step dear. The chip is also a gauge: its color fills from the left up to the share of the window that the context uses. It turns amber with a warning mark when the context is 60 percent full, and red when it is more than 75 percent full. A context above 200k tokens is read against a window of 1M. Hover over the chip to read the percent of the window.
- **Age, last prompt and usage.** The footer reads from left to right. First comes the age of the last update of the session. Then the last prompt shows in two lines. At the right end, a chip shows what the prompt used, for example "38k tok". The tokens are the new input, the cached input and the output of all replies since your last prompt, and each reply counts once. Hover over the chip to read the three parts and the number of requests. A "≥" before the number means that the prompt is longer than the part of the transcript that Hive reads, so the real figure is higher. The chip turns amber with a warning mark when the price of the prompt is 500k tokens or more, and red at 1.5M or more. The price counts a cached token as one tenth of a fresh token and an output token as five. Agents are not in the figure.
- **Card marks.** A window icon marks a session in its own window. A light ring (bone color) marks the selected card. A thin amber or red border marks a session that works or waits.
- **State cells.** The state of a session is a hexagon, a cell of the hive. It appears the same on cards, tabs, rows, agents and the counts. An amber cell that pulses means working. A red cell that swells means waiting for you. A quiet green cell means ready. The color is not the only cue: a working cell has a hole, a waiting cell has a light center, and a ready cell is solid. Each cell has a text label for screen readers and for the pointer ("Working", "Waiting for you", "Ready"). With reduced motion set in the system, the cells do not move.
- **Right-click menu.** A button with three dots at the right end of the title band of a card opens the same menu. It is a menu of the operating system, so it has the look and the keys of the other menus of your computer. For every session, it sets the color and sets a reminder (see section 7a). For an open session, it also has these items: go to tab, undock or dock, the submenu "Claude commands" (see below), "Make temporary" or "Keep this session", close tab (for a session in its own window, it closes the window and the session). For a closed session, it has "Rename…" and "Delete session…". Hive asks first, then it deletes the transcript, the sub-agent files and the other files of the session from the disk. You cannot undo it.
- **Rename.** "Rename…" is the first item under "Claude commands" for an open session, and it is in the menu itself for a closed session. It opens a small dialog with the current name. Enter or "Rename" saves the new name, and Escape or "Cancel" keeps the old one. Claude Code shows the same name. For an open session, Hive types `/rename <name>` into it. For a session without a process, Hive adds the two records of `/rename` to the transcript and keeps the time of the file.
- **Claude commands.** This submenu of an open session has "Rename…", "Branch session" (see "Branch a session"), "Model" (Fable, Opus, Sonnet or Haiku), "Effort" (low to max, or auto), "Plan…", "Recap", "Code review", "Compact conversation", "Show context use", "Show usage" and "Export conversation…". A check mark shows the model and the effort that the session uses now. A session without a reply and without a change has no mark. Claude Code saves a chosen model or effort as the default for new sessions. Hive types the matching command and shows the tab. For a command and for a new name, it does not type while Claude waits for an answer, which Hive knows from the hooks. It also does not type while the prompt holds unsent text or a panel is open. An empty prompt on the screen of the terminal tells Hive that it can type. If the screen does not show it, Hive goes by the keys that you typed. A message says so in both cases.
- **Usage footer.** See section 8.

With the left panel hidden, the panes use the full width. The picture shows four sessions in the grid layout. Each session has its own color tag.

![The grid layout with four terminals and the left panel hidden](images/left-panel-hidden.png)

## 3. Terminals and panes

![The grid layout with four terminals and the left panel visible](images/grid.png)

Four sessions in the grid layout. The light ring marks the selected pane.

- **Real terminals.** Each session runs `claude` in a pseudo terminal. A new session runs `claude --session-id <id>`. An old session runs `claude --resume <id>`. The login shell of the user runs the command. Because of this, a shell function with the name `claude` works.
- **Layouts.** The layouts are single, 1×2 (side by side), 2×1 (stacked), 2×2, 2×3, 3×3, 3×4 and 4×4 (rows × columns). A button at the top right shows the current layout as a small picture. A click opens a list of pictures, and each one has a tooltip with its name. Hive saves the layout. You can drag the dividers between panes in the layouts up to 2×2. The dividers are thin (4 pixels), but the area that you can grab is wider. Hive saves their positions. The 2×3, 3×3, 3×4 and 4×4 layouts have equal panes.
- **Waiting pulse.** In every layout except single, the border of a pane pulses red while its session waits for you.
- **Selected pane.** A light ring (bone color) marks the selected pane. It gets the next session that you pick. A click in a pane selects it.
- **Tab bar.** Each tab shows the pane number in a split layout, the state cell, the name, a button to undock, and a close button. The bar lists docked tabs only. A tab in its own window has no tab in the bar. The bar scrolls sideways only when the tabs do not fit. Its scroll stops at the ends. The selected tab scrolls into view. A double click on a tab in a split layout switches to the single layout and shows that tab in the pane. In the single layout it changes nothing. A double click on a button of the tab does nothing extra. A middle click on a tab closes it, the same as the close button. A middle click on a button of the tab does nothing.
- **New session.** The "New Session" button starts a session in the selected folder. It sits right after the last tab, because a new session opens as the last tab. When the tabs do not fit, they scroll and the button stays in view. The keys for this are in section 10.
- **Temporary session.** The arrow next to "New Session" offers "New temporary session". Its tab has a dashed edge. When it ends, Hive deletes what Claude Code saved about it: the transcript and the sub-agent files, the file history, the status file and its lines in the prompt history. If Hive stops before that, the next start does it. It is not anonymous: the prompts still go to Anthropic, and changes to your files stay. A `/clear` or `/resume` inside it starts a session that Hive keeps. The right-click menu of an open session changes the kind. "Keep this session" turns a temporary session into a normal one, and Hive no longer deletes it. "Make temporary" turns a normal session into a temporary one. Hive then deletes the whole history of the session when the session ends, and you cannot undo that. Both changes happen at once, without a question. Until the session ends, "Keep this session" takes "Make temporary" back.
- **Menus.** The File menu has Open Workspace in New Window (see "Several windows" below), New Session, New Temporary Session, Open Settings Folder and Open Workspace Settings Folder. The Session menu has the items of the right-click menu for the selected session. The Workspace menu has "Layout" with the pane layouts, "Theme" with the terminal themes (both mark the current one) and "Plugin Directories…".
- **Branch a session.** If you type `/branch` and press Enter, Hive opens the branch as a new tab and keeps the original session open and untouched. `/branch <name>` gives the new tab that name. Without a name, the tab has the title "Branch of <title of the original>". The new tab follows the placement rules of section 4 for a new session. The new session starts with `claude --resume <original id> --fork-session --session-id <new id>`, so it has its own id and its own transcript, and it is a normal session even if the original is temporary. The same action is the item "Branch session" under "Claude commands" in the right-click menu of an open session. Claude Code alone switches the same process to a new session id, and Hive ties each tab, terminal and status file to one id. So Hive follows the keys that you type. It clears the typed line with Ctrl+U and does not send the Enter. If the keys leave doubt about the line, because you used an arrow key, Tab or a paste (for example when you pick `/branch` from the menu of commands), Claude Code gets the line as you typed it and branches in place. Hive then sees that the process of the tab writes to a new session, which is a copy of the old one. Within about two seconds the tab takes the id of the branch, with the title "Branch of <title of the original>", and keeps its place and the focus. The original opens again in a new tab, so both sessions stay open. A tab in its own window keeps its id, and the original does not open again. When the session has no transcript yet, there is nothing to copy. Claude Code then branches in place, and Hive does not open a second tab. The match is case sensitive.
- **Process exit.** After Claude ends, for example after `/exit`, the tab closes. A process that fails within 3 seconds keeps its tab. Then the error stays readable.
- **Agent list.** The card of an open session lists its agents under its name. The last row is Session, which stands for the session itself. It always shows, also for a session without agents. Each other row is an agent. It shows an icon for the type of the agent, the description, and the model badge. The agent rows scroll inside the card when more than about five show. The Session row never scrolls, so it stays in view.
- **Agent status.** A cell shows if the agent still runs (amber) or is done (green). Done agents fold behind a row with the text "+N done". A small cross on a done agent hides it until the page reloads. A done agent leaves the list 30 minutes after it finishes. The agent that you have open stays in the list.
- **Agent transcript.** A click on an agent replaces the terminal in the pane of that session with the transcript of the agent. A click on the Session row brings the terminal back. The terminal keeps running. The transcript is read only. It shows the prompt, the thinking, the results (folded), the tool calls (one line each) and the answers. It updates while the agent runs. It follows the end, unless you scroll up.
- **Background shells.** The list also shows the background shells of the session, after the agents. A shell row has a `$` icon and the description of the shell, and it has no model. The dot, the "+N done" fold, the cross and the 30 minute rule work the same as for agents, and the fold counts both. A click on a shell replaces the terminal with its output as plain text. The output is read only, it updates while the shell runs, and it follows the end unless you scroll up. Hive reads the shells from the transcript of the session and shows the last 512 KB of the output. A shell counts as done when the transcript has its end note, or when the transcript is quiet for 15 minutes.
- **Background tasks.** The list also shows the monitors, the cron jobs and the wake-ups of the session, after the shells. A row has a `◉` icon for a monitor, `⏲` for a cron job or `⏰` for a wake-up, the title, and a short note such as `next run 10:01` or `wakes in 2m`. A monitor shows the number of its events in a small speech balloon, for example `3`, and hover shows `3 events`. A background task runs in the session, so its row also shows the model badge of the session, after the balloon. The dot, the "+N done" fold, the cross and the 30 minute rule work the same as for shells. A click on a row replaces the terminal with its detail as plain text. The detail updates while the pane is open. Hive reads the tasks from the transcript of the session. A task is done when it ended, expired, was cancelled or fired. A done task leaves the list 15 minutes after it ended.

![The transcript of an agent replaces the terminal of its session](images/agent-transcript.png)

The picture shows the transcript of the agent "Find the QR login code". The terminal of the session keeps running behind it. A click on the Session row brings it back.

- **Keyboard focus.** After a new selection or a layout change, the terminal of the selected pane gets the keyboard. It gets the keyboard again after the window returns to the front. A search field in use keeps the focus.
- **Font size.** Ctrl and the mouse wheel change the font size of all terminals at once, in the main window and in the undocked windows. Wheel up makes the font bigger and wheel down makes it smaller, by one pixel for each step. A step is 100 pixels of wheel movement for a mouse wheel on Windows and Linux, and 20 pixels for a wheel or a trackpad scroll on macOS. The size stays between 8 and 32 pixels, and the default is 13. A pinch on a touchpad does the same, and a step is 8 pixels of movement for a pinch on any system. Hive treats a wheel event with Ctrl and no real Control key held as a pinch. On macOS, Cmd and the wheel also work. Hive saves the size. The terminals fit again to their panes, so the number of columns and rows changes.
- **Color themes.** Six terminal themes exist: Tokyo Night (default), Dracula, Nord, Gruvbox Dark, Solarized Dark and Paper (light). "Theme" in the Workspace menu selects a theme. A mark shows the current theme. Hive saves the choice for the workspace, and it becomes the default theme of workspaces that you open later. It applies to all open terminals at once.
- **Links.** A click on a web address in the terminal opens it in the default browser of the system. This works for addresses that wrap over several lines. It also works for links that a program marks itself (OSC 8). Only `http`, `https` and `mailto` links open. A link never opens a window of the app.

### Workspaces

Each folder that you open is a workspace. A workspace has its own tabs, pane layout, divider positions, font size, color tags, left panel state, "Subfolders" choice, theme and plugins. When you open a folder, with the list of the folder field, Hive switches to its workspace and shows what you had there. At the next start Hive opens the workspace that you used last. The title of the main window shows "Hive: " and the whole path of the open workspace.

When you leave a workspace, Hive ends its sessions, closes their tabs and undocked windows, and gives back its lock at once. The tabs come back when you open that workspace again, and each session that has a transcript resumes. If the session of a reminder is on the list of the open workspace, it opens there. Otherwise Hive first switches to the workspace that was open when you set the reminder. After a restart of Hive the tabs of a workspace come back, and each session that has a transcript resumes. A new session that never got a transcript is gone.

Only one running Hive can own a workspace. Two Hives on the same folder would see the same sessions and could run one session twice. A second Hive that opens a workspace that another Hive owns shows "This workspace is open in another Hive", with the whole path of the workspace, the same list of visited workspaces as the folder field (with "Select a new folder…" as its last item) and the button "Try again". Hive clears the lock of a Hive that no longer runs, so a crash never blocks a workspace for good.

Hive keeps the data of each workspace in `~/.claude-sessions/workspace-<6 characters>-<full path>`. The 6 characters come from a hash of the full path, and they identify the workspace. The path has a dash in place of each separator, for example `workspace-1a2b3c-C-work-shop`, and only its last 100 characters stay. A start of Hive renames the folders of former versions, which had only the folder name. To remove a workspace from the list, close it in every Hive and delete its folder here. The sessions and your files stay. The folder holds `settings.json`, `plugins.json`, `tabs.json`, the `temporary` folder with the marks of temporary sessions, and `lock`. `~/.claude-sessions/settings.json` holds the settings of the whole app: the last workspace, the default theme for new workspaces and the update notice that you closed. The reminders stay global in `reminders.json`. The File menu has "Open Settings Folder", which opens `~/.claude-sessions` in the file manager, and "Open Workspace Settings Folder", which opens the folder of the open workspace. The first start of this version takes the former settings: the last folder becomes the first workspace with the old layout, sizes and tags, and the color tags go to every new workspace.

### Several windows

The File menu has the submenu "Open Workspace in New Window". It lists the workspaces that you visited, without the open one, and "Select a new folder…" opens the folder picker for any other folder. Your choice opens in a new Hive with its own window. The first window keeps its workspace and its sessions.

The new window is a separate process. If one Hive quits or crashes, the sessions of the other keep running. Each Hive has its own tray icon, and its tooltip names the workspace. If you choose a workspace that another Hive owns, the new window shows the notice of the section above.

To start Hive on a folder from a shortcut or a terminal, use the argument `--workspace=<folder>`, for example `Hive.exe --workspace=C:\work\shop`. Give the full path, or a path that starts with `~`. If the folder does not exist, Hive opens the last workspace. A start without the argument also opens the last workspace, which is the one that any Hive opened last.

### Plugins for each workspace

Sessions can load Claude Code plugins, and the plugins belong to the workspace. "Plugin Directories…" in the Workspace menu opens a dialog with the list of the open workspace. Each path has a field and a "Browse…" button for the folder picker. "+ Add plugin directory" adds a path, and a cross removes one. A path that does not exist has a red border. "Save" writes the file, "Cancel" and Escape drop the changes, and "Open the JSON file" opens the file in your editor. "Open Workspace Settings Folder" in the File menu opens the folder that holds the file.

The file is `plugins.json` in the folder of the workspace, and you can also edit it by hand. It is a list of plugin directories or `.zip` files (`~` is the home folder):

    ["~/plugins/always", "~/plugins/shop"]

A relative path starts in the folder of the workspace. A path that does not exist is left out, and a file that is not valid JSON counts as empty, so a typo never stops a session. Hive reads the file each time it starts a session, and adds `--plugin-dir <path>` for each entry to `claude --session-id` and `claude --resume`. A running session keeps the plugins that it started with. The first time you open a workspace, Hive takes the entries of the former `~/.claude-sessions/plugins.json` that applied to its folder.

## 4. Placement rules

These rules are the most important behavior. Pure functions in `src/renderer/panes.ts` implement them. Tests cover them.

1. A click on a visible tab (tab bar, left panel or Ctrl+Tab) selects its pane only. Nothing moves. The divider sizes stay the same.
2. A click on a hidden tab replaces the session in the selected pane. The replaced session stays open in the tab bar.
3. A click on the card of a session in its own window selects it and brings the window to the front. It does not dock the session and does not change the layout.
4. A new session goes into the selected pane if that pane is empty. Otherwise it goes into the first empty pane. If no pane is empty, it replaces the session in the selected pane.
5. When you switch to a split layout, the current session stays first (left or top). The other panes fill with the next tabs in tab order. The order wraps around at the end.
6. When you switch to a smaller layout and the selected pane disappears, its session goes to the first pane.
7. When you close a visible tab, its pane fills with the next hidden tab. A pane stays empty only when no hidden tab is left.
8. When you drop a session on a pane (drag from the left panel or the tab bar), the session goes into that pane. A visible tab swaps places with the current tab of the pane. A tab in its own window docks into the pane.
9. When you undock a tab, it leaves the tab bar and its pane, and a hidden docked tab fills the pane. If it was selected, the docked tab in the selected pane becomes selected. When you dock a tab, it returns to its place in the tab bar and goes into an empty pane. If no pane is empty, it goes into the selected pane. Ctrl+Tab skips tabs in their own window.
10. You can drag a tab, or a card in the Open section, onto another one. It lands before or after the target, by the half where you drop. A line shows the place. A drop on free space in the bar moves it to the end. The panes keep their sessions. Ctrl+Tab and the fill rule in point 5 follow the new order.

## 5. Undock and dock

A session can live in its own window. The Claude process keeps running. The tab leaves the top tab bar, which lists docked tabs only. The session stays in the open list of the left panel with its window mark. The new window opens on a second display. On a machine with one display, it opens on the main display. The window has a "Dock" button only. The "Dock" button and the Dock item of the card menu dock the session again. Closing the window with its own close button closes the session, the same as closing its tab: the process ends and the session leaves the open list of the left panel. The other tabs and windows stay as they are. When Hive quits, the undocked windows close with it and no session closes. A docked-again tab returns to its place in the tab bar. If every tab is in its own window, the main window shows "No session open" and the cards stay in the left panel.

The undocked window shows the screen of the process by a replay of its output. Then the process redraws after a small resize. Theme and color tags follow the main window.

## 6. Color tags

Eight colors mark sessions: red, orange, yellow, green, teal, blue, purple and pink. A color shows as a stripe and a tint on the card or row. It also shows on the tab and as the border of the pane. The submenu "Color" of the right-click menu sets the color, and "No color" removes it. Hive saves the colors by session id.

## 7. Notifications

- The system shows a notification with the session name in two cases. In the first case, a session that is open in Hive finishes (working to ready). In the second case, it needs input (it becomes waiting).
- No notification shows while a Hive window has the focus.
- The notification of a waiting session shows the question that Claude Code asks.
- A permission question also gets "Yes" and "No" buttons. "Yes" sends 1 to the terminal. "No" sends Escape. The buttons act only while the session still waits.
- A click on the notification brings the window to the front and selects the session.
- A tray icon opens Hive with a click. Its tooltip shows the workspace and how many open sessions wait for you. A red badge on the taskbar icon (Windows) and the badge of the dock icon (macOS) show the same number.
- Sessions that run outside Hive do not notify.
- The state comes from the hooks. Section 8 of `docs/TECH-STACK.md` describes them.

## 7a. Reminders

A reminder brings you back to a session that you paused. Right-click an open or a closed session, open "Set reminder" and choose a time: in 30 minutes, in 1 hour, in 3 hours, tomorrow at 09:00, or "Pick a time…", which opens a small dialog for a date and time of your own. A session has one reminder, and a new time replaces it. "Cancel reminder" removes it. A card or row with a reminder shows the time with an alarm mark.

When the time comes, Hive does not change the focus. A toast shows in the corner of the window, and it does not take the keyboard. It has "Open", "Snooze 30 min" and a close button. "Open" opens the session, and it resumes a closed session in its own folder. A system notification also shows when no Hive window has the focus, and a click on it brings Hive forward and opens the session. A toast stays until you react. A reminder that came due while Hive was closed shows at the next start. Hive keeps the reminders in `~/.claude-sessions/reminders.json`. When several Hives run, the one that owns the workspace where you set the reminder shows the toast. If none owns it, the first Hive that sees it sends the notification, and the toast shows in each of them.

## 8. Usage limits

- The footer shows the 5 hour window and the weekly limit. It also shows one bar for each model limit of the account.
- Each bar shows the percent used and the time until the reset. A tooltip on the row gives the real date and time of the reset, in the time zone of the computer.
- A bar turns amber at 60 percent and red above 75 percent.
- At the right end of the 5 hour and the weekly row, a small colored label shows the forecast at the current pace. The label says "At risk" in red if the limit runs out before the reset, "Expired" in red when the usage has already reached 100 percent, "Tight" in yellow if you will have used 85 percent or more at the reset, and "On track" in green if you will have used less. Hover over the label to read the tooltip, for example "Runs out in 1h 20m (before the reset)" or "On pace for 74% at the reset". The forecast divides the percent used by the time since the window began. It needs 5 percent of the window to pass first, and it shows no label while the usage is 0.
- The weekly windows count only working time: every day of the week, 09:00 to 21:00 in the local time zone, which is 12 hours a day and 84 hours a week. The nights do not lower the pace. The tooltip of a weekly window ends with "(based on 12 hours a day, 84 hours a week)".
- After the reset time of a window, the bar shows a dash and "reset" until the next update.
- A note appears for numbers that are older than 10 minutes.
- The numbers refresh only while a Claude Code session is open, because only the status line receives them.
- Without the hooks, the footer shows "Install hooks".

## 9. Updates

- An installed Hive looks for a newer release on GitHub, 15 seconds after the start and then every 4 hours. It only reads the public list of releases. It sends no data about you.
- Only a release with installers counts. A major release has them, and so does any other release that the owner built them for. Hive passes over all the other releases.
- **An installed Windows Hive** downloads the new version in the background and checks it. Then the notice "Restart to update <version>" shows in the top bar, next to the layout buttons. A click closes Hive, installs the version and starts Hive again. If sessions run, Hive first says how many will end and asks. The tabs come back after the restart, and each session with a transcript resumes. Work in progress stops, and a temporary session is deleted.
- If you do not restart, the version installs when you close Hive.
- The installer ends every installed Hive that runs. So Hive never installs while another one is open. A click on the notice then asks you to close the other one first, and the version installs when you close the last Hive.
- **On macOS**, Hive cannot replace itself. The notice says "Update <version>", and a click opens the page of the release in your browser. The same notice shows on Windows when the download fails.
- The cross on the notice hides it for that version. A later release shows it again.
- Drafts and pre-releases do not count. A check that fails, for example without a network, does nothing. It tries again after one minute, up to three times, and then at the next normal time.
- A Hive that runs from the source code (`npm run dev`) does not check.

## 10. Keys

- Next tab and previous tab: Ctrl+Tab and Ctrl+Shift+Tab, on every system.
- New session: Cmd+N on macOS and Ctrl+N on other systems.
- New temporary session: Cmd+Shift+N on macOS and Ctrl+Shift+N on other systems. Hive deletes the history of a temporary session when it ends.
- Search: Cmd+F on macOS and Ctrl+F on other systems.
- Hide or show the left panel: Cmd+B on macOS and Ctrl+B on other systems.
- Close the selected tab: Ctrl+W on Windows and Linux, as in Chrome. The tab closes at once, without a question, and its session ends, the same as the close button. The key does nothing while a dialog is open, when the selected session is in its own window, or when the key is held down. In an undocked window, Ctrl+W goes to the terminal and closes nothing. On macOS, Cmd+W is the Close item of the menu, which closes the window, so it does not close a tab.
- Font size of the terminals: Ctrl and the mouse wheel (Cmd and the wheel also work on macOS). See section 3.
- Copy, cut and paste: Ctrl+C, Ctrl+X and Ctrl+V work on every system. On macOS, Cmd+C, Cmd+X and Cmd+V also work. A terminal cannot cut, so cut copies. Ctrl+C and Ctrl+X without a selection still go to Claude Code. If an image is on the clipboard, paste goes to Claude Code as its own image paste key (Ctrl+V, and Alt+V on Windows).
- New line in a prompt: Shift+Enter, Ctrl+Enter, Alt+Enter and Cmd+Enter add a line to the prompt of Claude Code and do not submit it. Hive sends Escape and Enter for these keys on macOS and Linux, which is the new line key of Claude Code. On Windows it sends a backslash and Enter, because the terminal layer there rewrites Escape and Enter. Enter alone submits.
- Cards, session rows, agent rows and tabs take the keyboard focus. Tab moves the focus between them. Enter or Space does what a click does. A ring shows the focused item.
- Branch a session: type `/branch` or `/branch <name>` in the terminal and press Enter. See section 3.
- Plain Shift+Tab goes to Claude Code. The code is in `src/renderer/shortcuts.ts`.
