import assert from "node:assert/strict";
import { before, test } from "node:test";

type ShortcutFor = typeof import("./shortcuts.ts").shortcutFor;
let shortcutFor: ShortcutFor;

// The module reads the platform when it loads, so the fake window comes first.
before(async () => {
  (globalThis as unknown as { window: unknown }).window = {
    hive: { platform: "darwin" },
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

test("on macOS, Cmd+N, Cmd+F and Cmd+B are new session, search and the side panel", () => {
  assert.deepEqual(shortcutFor(press("n", { metaKey: true })), {
    type: "newSession",
  });
  assert.deepEqual(shortcutFor(press("f", { metaKey: true })), {
    type: "search",
  });
  assert.deepEqual(shortcutFor(press("B", { metaKey: true })), {
    type: "toggleSidebar",
  });
});

test("on macOS, Cmd+Shift+N starts a temporary session", () => {
  assert.deepEqual(shortcutFor(press("N", { metaKey: true, shiftKey: true })), {
    type: "newTemporarySession",
  });
});

test("on macOS, Cmd+W is left to the menu's close item, and Ctrl+W is not a Hive key", () => {
  assert.equal(shortcutFor(press("w", { metaKey: true })), undefined);
  assert.equal(shortcutFor(press("w", { ctrlKey: true })), undefined);
});

test("on macOS, Ctrl+N is not a Hive key, and Ctrl+Tab still cycles", () => {
  assert.equal(shortcutFor(press("n", { ctrlKey: true })), undefined);
  assert.equal(
    shortcutFor(press("n", { ctrlKey: true, metaKey: true })),
    undefined,
  );
  assert.equal(
    shortcutFor(press("f", { metaKey: true, shiftKey: true })),
    undefined,
  );
  assert.equal(shortcutFor(press("c", { metaKey: true })), undefined);
  assert.deepEqual(shortcutFor(press("Tab", { ctrlKey: true })), {
    type: "cycle",
    backwards: false,
  });
});
