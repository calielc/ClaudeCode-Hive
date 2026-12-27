import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Reminder } from "@shared/types";
import {
  fireDue,
  isReminderInput,
  parseReminders,
  ReminderStore,
  readReminders,
  withoutReminder,
  withReminder,
} from "./reminders";

const base = { id: "a", folder: "/f", title: "T", at: 1000 };

test("a valid reminder passes and a wrong shape does not", () => {
  assert.equal(isReminderInput(base), true);
  for (const bad of [
    null,
    "x",
    { ...base, id: "" },
    { ...base, id: 1 },
    { ...base, at: "soon" },
    { ...base, at: Number.NaN },
    { ...base, folder: undefined },
    { ...base, workspace: 3 },
  ]) {
    assert.equal(isReminderInput(bad), false);
  }
});

test("parseReminders drops bad items and keeps the last one of a session", () => {
  const list = parseReminders([
    base,
    { ...base, at: 2000 },
    { nope: true },
    { ...base, id: "b", firedAt: 5 },
    { ...base, id: "c", firedAt: "x" },
  ]);
  assert.deepEqual(list, [
    { ...base, at: 2000 },
    { ...base, id: "b", firedAt: 5 },
    { ...base, id: "c" },
  ]);
  assert.deepEqual(parseReminders({}), []);
});

test("a reminder keeps the workspace where the user set it", () => {
  const item = { ...base, workspace: "/w" };
  assert.deepEqual(parseReminders([item]), [item]);
  assert.deepEqual(withReminder([], item), [item]);
});

test("a new time replaces the reminder of a session, also one that fired", () => {
  const fired: Reminder[] = [{ ...base, firedAt: 1500 }];
  const next = withReminder(fired, { ...base, at: 9000 });
  assert.deepEqual(next, [{ ...base, at: 9000 }]);
  assert.deepEqual(withoutReminder(next, "a"), []);
  assert.deepEqual(withoutReminder(next, "zzz"), next);
});

test("fireDue marks only the due reminders that have not fired", () => {
  const list: Reminder[] = [
    { ...base, id: "due", at: 1000 },
    { ...base, id: "later", at: 5000 },
    { ...base, id: "done", at: 100, firedAt: 200 },
  ];
  const result = fireDue(list, 2000);
  assert.deepEqual(
    result.fired.map((item) => item.id),
    ["due"],
  );
  assert.equal(result.list.find((item) => item.id === "due")?.firedAt, 2000);
  assert.equal(
    result.list.find((item) => item.id === "later")?.firedAt,
    undefined,
  );
  assert.equal(result.list.find((item) => item.id === "done")?.firedAt, 200);
  assert.deepEqual(fireDue(result.list, 2000).fired, []);
});

test("a reminder that is due exactly now fires", () => {
  assert.equal(fireDue([base], 1000).fired.length, 1);
  assert.equal(fireDue([base], 999).fired.length, 0);
});

test("the store saves to the file, fires once and loads again", () => {
  const dir = mkdtempSync(join(tmpdir(), "hive-reminders-"));
  const file = join(dir, "reminders.json");
  const fires: string[] = [];
  const changes: number[] = [];
  const store = new ReminderStore(
    (fired) => fires.push(...fired.map((item) => item.id)),
    (list) => changes.push(list.length),
    60_000,
    file,
  );
  store.set({ ...base, at: Date.now() + 60_000 });
  assert.deepEqual(fires, []);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).length, 1);

  store.tick(Date.now() + 120_000);
  store.tick(Date.now() + 240_000);
  assert.deepEqual(fires, ["a"]);

  const again = new ReminderStore(
    () => undefined,
    () => undefined,
    60_000,
    file,
  );
  assert.equal(again.all()[0]?.firedAt !== undefined, true);

  store.remove("a");
  assert.deepEqual(readReminders(file), []);
  assert.equal(changes.length >= 3, true);
});

test("a reminder in the past fires when it is set, and a broken file reads as empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "hive-reminders-"));
  const file = join(dir, "reminders.json");
  writeFileSync(file, "{ nope");
  assert.deepEqual(readReminders(file), []);
  const fires: string[] = [];
  const store = new ReminderStore(
    (fired) => fires.push(...fired.map((item) => item.id)),
    () => undefined,
    60_000,
    file,
  );
  store.set({ ...base, at: Date.now() - 1000 });
  assert.deepEqual(fires, ["a"]);
});

test("the store checks at the start and at each tick, and it stops when it is told to", async (t) => {
  // Arrange
  t.mock.timers.enable({ apis: ["setInterval"] });
  const dir = mkdtempSync(join(tmpdir(), "hive-reminders-"));
  const file = join(dir, "reminders.json");
  const fires: string[] = [];
  const store = new ReminderStore(
    (fired) => fires.push(...fired.map((item) => item.id)),
    () => undefined,
    1000,
    file,
  );
  const settle = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 60));

  // Act and assert: one reminder is due only after a short time
  store.set({ ...base, id: "soon", at: Date.now() + 30 });
  store.start();
  assert.deepEqual(fires, []);
  await settle();
  t.mock.timers.tick(1000);
  assert.deepEqual(fires, ["soon"]);

  store.stop();
  store.set({ ...base, id: "later", at: Date.now() + 30 });
  await settle();
  t.mock.timers.tick(5000);
  assert.deepEqual(fires, ["soon"], "a stopped store does not tick");
});

test("two running Hives share the file: no reminder is lost, and each one fires once", () => {
  const file = join(
    mkdtempSync(join(tmpdir(), "hive-reminders-")),
    "reminders.json",
  );
  const fires: string[] = [];
  const makeStore = (name: string): ReminderStore =>
    new ReminderStore(
      (fired) => fires.push(...fired.map((item) => `${name}:${item.id}`)),
      () => undefined,
      60_000,
      file,
    );
  const one = makeStore("one");
  const two = makeStore("two");
  const at = Date.now() + 60_000;
  one.set({ ...base, id: "a", at });
  two.set({ ...base, id: "b", at });
  assert.deepEqual(
    readReminders(file).map((item) => item.id),
    ["a", "b"],
  );

  one.tick(at + 1);
  two.tick(at + 1);
  assert.deepEqual(fires, ["one:a", "one:b"]);
});

test("a reminder of a workspace that another Hive owns fires and shows only there", () => {
  const file = join(
    mkdtempSync(join(tmpdir(), "hive-reminders-")),
    "reminders.json",
  );
  const fires: string[] = [];
  const makeStore = (name: string, foreign: boolean): ReminderStore =>
    new ReminderStore(
      () => fires.push(name),
      () => undefined,
      60_000,
      file,
      () => foreign,
    );
  const other = makeStore("other", true);
  const owner = makeStore("owner", false);
  const at = Date.now() + 60_000;
  other.set({ ...base, at });
  assert.equal(other.all().length, 1, "a reminder that waits shows everywhere");

  other.tick(at + 1);
  assert.deepEqual(fires, []);
  owner.tick(at + 1);
  other.tick(at + 2);
  assert.deepEqual(fires, ["owner"]);
  assert.equal(owner.all().length, 1);
  assert.deepEqual(other.all(), []);
});

test("a tick does nothing while another process holds the lock, and the next one fires", () => {
  const file = join(
    mkdtempSync(join(tmpdir(), "hive-reminders-")),
    "reminders.json",
  );
  const fires: string[] = [];
  const store = new ReminderStore(
    (fired) => fires.push(...fired.map((item) => item.id)),
    () => undefined,
    60_000,
    file,
  );
  const at = Date.now() + 60_000;
  store.set({ ...base, at });
  const before = readFileSync(file, "utf8");
  // The parent of the test run is a live process that is not this one.
  writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.ppid }));
  store.tick(at + 1);
  assert.deepEqual(fires, []);
  assert.equal(readFileSync(file, "utf8"), before);

  rmSync(`${file}.lock`);
  store.tick(at + 2);
  assert.deepEqual(fires, ["a"]);
});

test("a change fails with a message while another process holds the lock", () => {
  const file = join(
    mkdtempSync(join(tmpdir(), "hive-reminders-")),
    "reminders.json",
  );
  const store = new ReminderStore(
    () => undefined,
    () => undefined,
    60_000,
    file,
  );
  // The parent of the test run is a live process that is not this one.
  writeFileSync(`${file}.lock`, JSON.stringify({ pid: process.ppid }));
  assert.throws(() => store.set({ ...base, at: 1 }), /Another Hive/);
  assert.deepEqual(readReminders(file), []);
});
