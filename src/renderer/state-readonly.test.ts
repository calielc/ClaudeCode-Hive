import assert from "node:assert/strict";
import { before, test } from "node:test";

type Saved = {
  theme?: string;
  fontSize?: number;
  tags?: Record<string, string>;
};

let follow: ((saved: Saved) => void) | undefined;
const saves: unknown[] = [];

type Store = typeof import("./state.ts");
let store: Store;

before(async () => {
  // An undocked window has this hash. It follows the main window and never saves.
  (globalThis as unknown as { window: unknown }).window = {
    location: { hash: "#/terminal/abc" },
    hive: {
      workspace: {
        init: {
          global: { defaultTheme: "Dracula", dismissedUpdate: "" },
          open: {
            ok: true,
            folder: "/work",
            data: { settings: { fontSize: 14 }, tabs: null },
          },
        },
        saveSettings: (...args: unknown[]) => saves.push(args),
        saveTabs: (...args: unknown[]) => saves.push(args),
        saveGlobal: (...args: unknown[]) => saves.push(args),
        onSettings: (listener: (saved: Saved) => void) => {
          follow = listener;
        },
      },
    },
  };
  store = await import("./state.ts");
});

test("an undocked window never saves", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  store.setState({ splitX: 0.2 });
  t.mock.timers.tick(1000);
  store.flushSave();
  assert.deepEqual(saves, []);
});

test("an undocked window follows the theme, the font size and the tags of the main window", () => {
  // Arrange
  store.followOtherWindows();
  let calls = 0;
  store.subscribe(() => {
    calls += 1;
  });

  // Act and assert
  follow?.({ themeName: "Nord", fontSize: 99, tags: { s: "red" } } as Saved);
  assert.equal(store.getState().themeName, "Nord");
  assert.equal(store.getState().fontSize, 32, "the size stays in its limits");
  assert.deepEqual(store.getState().tags, { s: "red" });

  follow?.({} as Saved);
  assert.equal(
    store.getState().themeName,
    "Dracula",
    "no theme gives the default",
  );
  assert.equal(store.getState().fontSize, 32, "no size keeps the size");
  assert.deepEqual(store.getState().tags, { s: "red" });
  assert.equal(calls, 2);
});
