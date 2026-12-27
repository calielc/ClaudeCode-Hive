import assert from "node:assert/strict";
import { before, test } from "node:test";

interface Saved {
  settings: [string, Record<string, unknown>][];
  tabs: [string, unknown][];
  global: Record<string, unknown>[];
}

const saved: Saved = { settings: [], tabs: [], global: [] };

/** A page that the main process opened with a workspace. The store reads it when it loads. */
function installWindow(open: unknown): void {
  (globalThis as unknown as { window: unknown }).window = {
    location: { hash: "" },
    hive: {
      workspace: {
        init: {
          global: { defaultTheme: "Dracula", dismissedUpdate: "1.0.0" },
          open,
        },
        saveSettings: (folder: string, patch: Record<string, unknown>) =>
          saved.settings.push([folder, patch]),
        saveTabs: (folder: string, tabs: unknown) =>
          saved.tabs.push([folder, tabs]),
        saveGlobal: (patch: Record<string, unknown>) =>
          saved.global.push(patch),
      },
    },
  };
}

type Store = typeof import("./state.ts");
let store: Store;

before(async () => {
  installWindow({
    ok: true,
    folder: "/work",
    data: {
      settings: {
        layout: "single",
        themeName: "Nord",
        fontSize: 15,
        tags: { a: "red" },
        splitX: 0.3,
        sidebarHidden: true,
        sidebarWidth: 250,
        includeSubfolders: true,
      },
      tabs: null,
    },
  });
  store = await import("./state.ts");
});

test("the first state comes from the settings of the open workspace", () => {
  const state = store.getState();
  assert.equal(state.selectedFolder, "/work");
  assert.equal(state.themeName, "Nord");
  assert.equal(state.fontSize, 15);
  assert.deepEqual(state.tags, { a: "red" });
  assert.equal(state.splitX, 0.3);
  assert.equal(state.splitY, 0.5);
  assert.equal(state.sidebarHidden, true);
  assert.equal(state.sidebarWidth, 250);
  assert.equal(state.includeSubfolders, true);
  assert.equal(state.workspaceBlocked, null);
  assert.equal(state.dismissedUpdate, "1.0.0");
  assert.equal(state.isLoading, true);
  assert.deepEqual(state.tabs, []);
});

test("a workspace without settings or tabs gets the defaults and the default theme", () => {
  const patch = store.workspacePatch({}, null, "Dracula");
  assert.equal(patch.themeName, "Dracula");
  assert.deepEqual(patch.tags, {});
  assert.deepEqual(patch.tabs, []);
  assert.equal(patch.splitX, 0.5);
  assert.equal(patch.splitY, 0.5);
  assert.equal(patch.sidebarHidden, false);
  assert.equal(patch.includeSubfolders, false);
  assert.equal(patch.layout, "single");
  assert.deepEqual(store.workspacePatch({}, "not tabs", "Nord").tabs, []);
});

test("saved tabs and a saved layout come back in the patch", () => {
  const patch = store.workspacePatch(
    { layout: "1x2" },
    { tabs: [{ id: "a", folder: "/f", title: "A" }] },
    "Nord",
  );
  assert.equal(patch.layout, "1x2");
  assert.deepEqual(
    patch.tabs?.map((tab) => tab.id),
    ["a"],
  );
});

test("a workspace that another Hive owns gives a blocked state", () => {
  installWindow({ ok: false, folder: "/busy", pid: 4321 });
  const state = store.createInitialState();
  assert.deepEqual(state.workspaceBlocked, { folder: "/busy", pid: 4321 });
  assert.equal(state.selectedFolder, "/busy");
  assert.equal(state.themeName, "Dracula");
});

test("a change reaches the listeners until they unsubscribe", () => {
  // Arrange
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });

  // Act
  store.setState({ query: "one" });
  store.setState((current) => ({ query: `${current.query}!` }));
  unsubscribe();
  store.setState({ query: "two" });

  // Assert
  assert.equal(calls, 2);
  assert.equal(store.getState().query, "two");
});

test("changes are saved after a short delay, and only what changed", (t) => {
  // Arrange
  t.mock.timers.enable({ apis: ["setTimeout"] });
  store.flushSave();
  saved.settings.length = 0;
  saved.tabs.length = 0;
  saved.global.length = 0;

  // Act: a drag makes many small changes
  store.setState({ splitX: 0.41 });
  store.setState({ splitX: 0.42, includeSubfolders: false });
  assert.equal(saved.settings.length, 0, "nothing is saved at once");
  t.mock.timers.tick(300);

  // Assert
  assert.equal(saved.settings.length, 1);
  assert.equal(saved.settings[0]?.[0], "/work");
  assert.equal(saved.settings[0]?.[1].splitX, 0.42);
  assert.equal(saved.settings[0]?.[1].includeSubfolders, false);
  assert.equal("folder" in (saved.settings[0]?.[1] ?? {}), false);
  assert.equal(saved.tabs.length, 0, "the tabs did not change");
  assert.equal(saved.global.length, 0);
});

test("a changed tab list and a dismissed update are saved too", (t) => {
  // Arrange
  t.mock.timers.enable({ apis: ["setTimeout"] });
  store.flushSave();
  saved.settings.length = 0;
  saved.tabs.length = 0;
  saved.global.length = 0;

  // Act
  store.setState({
    tabs: [{ id: "x", folder: "/work", title: "X", resume: true }],
    dismissedUpdate: "2.0.0",
  });
  t.mock.timers.tick(300);

  // Assert
  assert.equal(saved.tabs.length, 1);
  assert.equal(saved.tabs[0]?.[0], "/work");
  assert.deepEqual(saved.global, [{ dismissedUpdate: "2.0.0" }]);
  assert.equal(saved.settings.length, 0);
});

test("after a switch of the workspace the same settings are saved again", () => {
  // Arrange
  store.flushSave();
  saved.settings.length = 0;
  saved.tabs.length = 0;

  // Act
  store.forgetSavedText();
  store.flushSave();

  // Assert
  assert.equal(saved.settings.length, 1);
  assert.equal(saved.tabs.length, 1);
});

test("a blocked workspace saves nothing", () => {
  // Arrange
  store.setState({ workspaceBlocked: { folder: "/busy", pid: 1 } });
  store.forgetSavedText();
  saved.settings.length = 0;
  saved.tabs.length = 0;

  // Act
  store.flushSave();

  // Assert
  assert.equal(saved.settings.length, 0);
  assert.equal(saved.tabs.length, 0);
  store.setState({ workspaceBlocked: null });
});

test("a window that is not read only does not follow the other windows", () => {
  const unchanged = store.getState();
  store.followOtherWindows();
  assert.equal(store.getState(), unchanged);
});
