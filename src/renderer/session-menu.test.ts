import assert from "node:assert/strict";
import { test } from "node:test";
import type { MenuEntry, SessionSettings } from "@shared/types";
import { commandLine } from "../shared/session-commands.ts";
import { sessionMenu } from "./session-menu.ts";

const NOW = new Date(2026, 0, 5, 8, 0).getTime();

const labels = (entries: MenuEntry[]): string[] =>
  entries.map((entry) => ("separator" in entry ? "-" : entry.label));

function items(entries: MenuEntry[], label: string): MenuEntry[] {
  const found = entries.find(
    (entry) => "label" in entry && entry.label === label,
  );
  assert.ok(found && "items" in found && found.items, `${label} has items`);
  return found.items;
}

test("an open session has the items of a tab", () => {
  const menu = sessionMenu({ tab: {}, detached: false }, NOW);
  assert.deepEqual(labels(menu), [
    "Go to tab",
    "Undock into its own window",
    "-",
    "Color",
    "Set reminder",
    "Claude commands",
    "-",
    "Make temporary",
    "Close tab",
  ]);
});

test("Rename is the first Claude command of an open session", () => {
  const menu = sessionMenu({ tab: {}, detached: false }, NOW);
  assert.equal(labels(items(menu, "Claude commands"))[0], "Rename…");
});

test("a session in its own window docks, and a temporary one can stay", () => {
  const menu = labels(
    sessionMenu({ tab: { temporary: true }, detached: true }, NOW),
  );
  assert.ok(menu.includes("Dock into the main window"));
  assert.ok(!menu.includes("Undock into its own window"));
  assert.ok(menu.includes("Keep this session"));
});

test("a closed session has no commands, and it can go", () => {
  assert.deepEqual(labels(sessionMenu({ detached: false }, NOW)), [
    "Rename…",
    "Color",
    "Set reminder",
    "-",
    "Delete session…",
  ]);
});

test("the mark is on the current color only", () => {
  const marked = (tag?: string) =>
    items(sessionMenu({ detached: false, tag }, NOW), "Color").flatMap(
      (entry) => ("marked" in entry && entry.marked ? [entry.action] : []),
    );
  assert.deepEqual(marked("teal"), ["color:teal"]);
  assert.deepEqual(marked(), []);
});

test("a set reminder shows its time and can be cancelled", () => {
  const at = new Date(2026, 0, 5, 9, 30).getTime();
  const menu = sessionMenu({ detached: false, reminderAt: at }, NOW);
  assert.ok(
    labels(items(menu, "Reminder at 09:30")).includes("Cancel reminder"),
  );
  const without = sessionMenu({ detached: false }, NOW);
  assert.ok(
    !labels(items(without, "Set reminder")).includes("Cancel reminder"),
  );
});

test("the current model and effort have a check mark", () => {
  const marked = (label: string, settings?: SessionSettings) =>
    items(
      items(
        sessionMenu({ tab: {}, detached: false, settings }, NOW),
        "Claude commands",
      ),
      label,
    ).flatMap((entry) =>
      "checked" in entry && entry.checked ? [entry.label] : [],
    );
  assert.deepEqual(marked("Model", { model: "claude-opus-5-6" }), ["Opus"]);
  assert.deepEqual(marked("Model", { model: "Haiku 5.5" }), ["Haiku"]);
  // "high" is a part of "xhigh", and only one of them can have the mark.
  assert.deepEqual(marked("Effort", { effort: "xhigh" }), ["Extra high"]);
  assert.deepEqual(marked("Effort", { effort: "auto" }), ["Auto"]);
  assert.deepEqual(marked("Model"), []);
});

test("each Claude command of the menu is a line that Hive can type", () => {
  const menu = sessionMenu({ tab: {}, detached: false }, NOW);
  const actions = (entries: MenuEntry[]): string[] =>
    entries.flatMap((entry) =>
      "separator" in entry
        ? []
        : [
            ...(entry.action ? [entry.action] : []),
            ...actions(entry.items ?? []),
          ],
    );
  const commands = actions(items(menu, "Claude commands")).filter((action) =>
    action.startsWith("command:"),
  );
  assert.ok(commands.includes("command:model:opus"));
  for (const command of commands) {
    assert.ok(commandLine(command.slice("command:".length)), command);
  }
});
