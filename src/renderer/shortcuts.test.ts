import assert from "node:assert/strict";
import { before, test } from "node:test";

type ShortcutFor = typeof import("./shortcuts.ts").shortcutFor;
let shortcutFor: ShortcutFor;

// The module reads the platform when it loads, so the fake window comes first.
before(async () => {
  (globalThis as unknown as { window: unknown }).window = {
    hive: { platform: "win32" },
  };
  shortcutFor = (await import("./shortcuts.ts")).shortcutFor;
});

function press(
  key: string,
  modifiers: Partial<
    Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">
  > = {},
): KeyboardEvent {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...modifiers,
  } as KeyboardEvent;
}

test("Ctrl+Tab and Ctrl+Shift+Tab cycle the tabs forward and backward", () => {
  assert.deepEqual(shortcutFor(press("Tab", { ctrlKey: true })), {
    type: "cycle",
    backwards: false,
  });
  assert.deepEqual(
    shortcutFor(press("Tab", { ctrlKey: true, shiftKey: true })),
    {
      type: "cycle",
      backwards: true,
    },
  );
});

test("Tab with Cmd or Alt is not a cycle key", () => {
  assert.equal(
    shortcutFor(press("Tab", { ctrlKey: true, metaKey: true })),
    undefined,
  );
  assert.equal(
    shortcutFor(press("Tab", { ctrlKey: true, altKey: true })),
    undefined,
  );
  assert.equal(shortcutFor(press("Tab")), undefined);
});

test("Ctrl+N, Ctrl+F and Ctrl+B are new session, search and the side panel", () => {
  assert.deepEqual(shortcutFor(press("n", { ctrlKey: true })), {
    type: "newSession",
  });
  assert.deepEqual(shortcutFor(press("N", { ctrlKey: true })), {
    type: "newSession",
  });
  assert.deepEqual(shortcutFor(press("f", { ctrlKey: true })), {
    type: "search",
  });
  assert.deepEqual(shortcutFor(press("b", { ctrlKey: true })), {
    type: "toggleSidebar",
  });
});

test("Ctrl+Shift+N starts a temporary session", () => {
  assert.deepEqual(shortcutFor(press("N", { ctrlKey: true, shiftKey: true })), {
    type: "newTemporarySession",
  });
});

test("Ctrl+W closes the selected tab, as in Chrome", () => {
  assert.deepEqual(shortcutFor(press("w", { ctrlKey: true })), {
    type: "closeTab",
  });
  assert.deepEqual(shortcutFor(press("W", { ctrlKey: true })), {
    type: "closeTab",
  });
});

test("Ctrl+W with other modifiers goes to the terminal", () => {
  assert.equal(
    shortcutFor(press("w", { ctrlKey: true, shiftKey: true })),
    undefined,
  );
  assert.equal(
    shortcutFor(press("w", { ctrlKey: true, altKey: true })),
    undefined,
  );
  assert.equal(
    shortcutFor(press("w", { ctrlKey: true, metaKey: true })),
    undefined,
  );
});

test("keys with other modifiers go to the terminal", () => {
  assert.equal(shortcutFor(press("n")), undefined);
  assert.equal(
    shortcutFor(press("n", { ctrlKey: true, altKey: true })),
    undefined,
  );
  assert.equal(
    shortcutFor(press("n", { ctrlKey: true, metaKey: true })),
    undefined,
  );
  assert.equal(
    shortcutFor(press("f", { ctrlKey: true, shiftKey: true })),
    undefined,
  );
  assert.equal(shortcutFor(press("n", { metaKey: true })), undefined);
  assert.equal(shortcutFor(press("c", { ctrlKey: true })), undefined);
});
