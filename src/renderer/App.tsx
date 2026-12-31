import { useEffect, useRef } from "react";
import {
  closeTab,
  cycleTabs,
  focusSearch,
  focusSelected,
  newSession,
  newTemporarySession,
  sessionMenuEntries,
  setLayout,
  setTheme,
  startMainWindow,
  toggleSidebar,
} from "./actions";
import { drawBadge } from "./badge";
import { PaneLayout, TopBar } from "./components/Panes";
import { PluginsDialog } from "./components/PluginsDialog";
import { SessionDialog } from "./components/SessionDialog";
import { Sidebar } from "./components/Sidebar";
import { SidebarSplitter } from "./components/SidebarSplitter";
import { Toasts } from "./components/Toasts";
import { UndockedView } from "./components/UndockedView";
import { WorkspaceBlocked } from "./components/WorkspaceBlocked";
import type { LayoutMode } from "./panes";
import { shortcutFor } from "./shortcuts";
import { getState, useStore } from "./state";
import { THEMES, themeNamed } from "./themes";

export function App() {
  const hash = window.location.hash.slice(1);
  if (hash.startsWith("/terminal/")) {
    const [path, query] = hash.split("?");
    const id = (path ?? "").slice("/terminal/".length);
    return (
      <UndockedView
        id={id}
        title={new URLSearchParams(query).get("title") ?? "Hive"}
      />
    );
  }
  return <MainView />;
}

/**
 * Ctrl+W closes the selected tab only when that tab is docked, no dialog is open and the key is not held down.
 * A dialog is any element of the class `modal`.
 */
function canCloseSelectedTab(event: KeyboardEvent): boolean {
  const { selectedTabId, detached } = getState();
  return (
    selectedTabId !== null &&
    !detached.includes(selectedTabId) &&
    !event.repeat &&
    document.querySelector(".modal") === null
  );
}

function MainView() {
  const themeName = useStore((state) => state.themeName);
  const selectedTabId = useStore((state) => state.selectedTabId);
  const layout = useStore((state) => state.layout);
  const waiting = useStore(
    (state) =>
      state.openSessions.filter((session) => session.state === "waiting")
        .length,
  );
  // As a text, so the menu bar is built again only when an item changes.
  const sessionMenu = useStore((state) =>
    state.selectedTabId
      ? JSON.stringify(sessionMenuEntries(state.selectedTabId))
      : "[]",
  );
  const hasTabs = useStore((state) =>
    state.tabs.some((tab) => !state.detached.includes(tab.id)),
  );
  const sidebarHidden = useStore((state) => state.sidebarHidden);
  const sidebarWidth = useStore((state) => state.sidebarWidth);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) {
      return undefined;
    }
    started.current = true;
    startMainWindow();
    const onKey = (event: KeyboardEvent): void => {
      const action = shortcutFor(event);
      if (!action) {
        return;
      }
      // When Ctrl+W does not close a tab, the key goes on, so a text field in a dialog keeps its delete-word key.
      if (action.type === "closeTab" && !canCloseSelectedTab(event)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (action.type === "cycle") {
        cycleTabs(action.backwards);
      } else if (action.type === "newSession") {
        newSession();
      } else if (action.type === "newTemporarySession") {
        newTemporarySession();
      } else if (action.type === "search") {
        // The search field sits in the left panel. A hidden panel comes back first.
        focusSearch();
      } else if (action.type === "toggleSidebar") {
        toggleSidebar();
      } else if (action.type === "closeTab") {
        // Like the close button of the tab.
        const selected = getState().selectedTabId;
        if (selected) {
          closeTab(selected);
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.hive.windows.onCycleTabs((backwards) => cycleTabs(backwards));
    window.hive.onSetTheme((name) => setTheme(name));
    window.hive.onSetLayout((name) => setLayout(name as LayoutMode));
    window.hive.onNewSession((temporary) =>
      temporary ? newTemporarySession() : newSession(),
    );
    // Typing must work right away after Alt-Tab back to Hive. A search field in use keeps the focus.
    window.addEventListener("focus", focusSelected);
    return undefined;
  }, []);

  // The taskbar badge and the tray tooltip show how many open sessions wait for the user.
  useEffect(() => {
    window.hive.setWaitingCount(waiting, waiting > 0 ? drawBadge(waiting) : "");
  }, [waiting]);

  // The Session menu has the items of the selected session.
  useEffect(() => {
    window.hive.setSessionMenu(selectedTabId, JSON.parse(sessionMenu));
  }, [selectedTabId, sessionMenu]);

  // The Layout menu marks the current layout.
  useEffect(() => {
    window.hive.setLayoutMenu(layout);
  }, [layout]);

  // The Theme menu of the window lists the themes and marks the current one.
  useEffect(() => {
    window.hive.setThemeMenu(
      THEMES.map((theme) => theme.name),
      themeName,
    );
  }, [themeName]);

  // The terminal of the selected pane gets the keyboard whenever the selection or the layout changes.
  useEffect(() => {
    const timers = [0, 80, 300].map((delay) =>
      setTimeout(focusSelected, delay),
    );
    return () => timers.forEach(clearTimeout);
  }, [selectedTabId, layout]);

  return (
    <div
      className={`app ${sidebarHidden ? "sidebar-hidden" : ""}`}
      data-theme={themeName}
      style={
        {
          "--pane-bg": themeNamed(themeName).background,
          "--sidebar-width": `${sidebarWidth}px`,
        } as React.CSSProperties
      }
    >
      <Sidebar />
      {!sidebarHidden && <SidebarSplitter />}
      <main className="main">
        <TopBar />
        {hasTabs ? (
          <PaneLayout />
        ) : (
          <div className="no-session">
            <strong>No session open</strong>
            <span>Pick a session on the left or start a new one.</span>
          </div>
        )}
      </main>
      <SessionDialog />
      <PluginsDialog />
      <WorkspaceBlocked />
      <Toasts />
    </div>
  );
}
