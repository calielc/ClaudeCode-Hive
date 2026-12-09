import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Reminder } from "@shared/types";
import { hiveDirectory } from "./paths";

/** The file that keeps the reminders, so they survive a restart of Hive. */
export function remindersFile(): string {
  return join(hiveDirectory(), "reminders.json");
}

/** True for a value with the shape of a reminder that the page may send. */
export function isReminderInput(
  value: unknown,
): value is Omit<Reminder, "firedAt"> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    item.id !== "" &&
    typeof item.folder === "string" &&
    typeof item.title === "string" &&
    typeof item.at === "number" &&
    Number.isFinite(item.at)
  );
}

/** The reminders of the file. A value that is not valid is dropped. A session keeps its last reminder. */
export function parseReminders(value: unknown): Reminder[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const byId = new Map<string, Reminder>();
  for (const item of value) {
    if (!isReminderInput(item)) {
      continue;
    }
    const firedAt = (item as { firedAt?: unknown }).firedAt;
    byId.set(item.id, {
      id: item.id,
      folder: item.folder,
      title: item.title,
      at: item.at,
      ...(typeof firedAt === "number" && Number.isFinite(firedAt)
        ? { firedAt }
        : {}),
    });
  }
  return [...byId.values()];
}

/** Sets the reminder of a session. A new time replaces the old reminder, also one that fired. */
export function withReminder(
  list: Reminder[],
  reminder: Omit<Reminder, "firedAt">,
): Reminder[] {
  return [
    ...list.filter((item) => item.id !== reminder.id),
    {
      id: reminder.id,
      folder: reminder.folder,
      title: reminder.title,
      at: reminder.at,
    },
  ];
}

export function withoutReminder(list: Reminder[], id: string): Reminder[] {
  return list.filter((item) => item.id !== id);
}

/** Marks every reminder that is due and has not fired yet. Gives back the new list and the reminders that just fired. */
export function fireDue(
  list: Reminder[],
  now: number,
): { list: Reminder[]; fired: Reminder[] } {
  const fired: Reminder[] = [];
  const next = list.map((item) => {
    if (item.firedAt === undefined && item.at <= now) {
      const done = { ...item, firedAt: now };
      fired.push(done);
      return done;
    }
    return item;
  });
  return { list: next, fired };
}

export function readReminders(file = remindersFile()): Reminder[] {
  try {
    return parseReminders(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return [];
  }
}

export function writeReminders(list: Reminder[], file = remindersFile()): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);
}

/**
 * The reminders of the user. A timer looks for due reminders, and it also finds the ones that came due while Hive was
 * closed or the computer slept. `onFire` gets the reminders that just fired. `onChange` gets the new list.
 */
export class ReminderStore {
  private list: Reminder[];
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly onFire: (fired: Reminder[]) => void,
    private readonly onChange: (list: Reminder[]) => void,
    private readonly tickMs = 15_000,
    private readonly file = remindersFile(),
  ) {
    this.list = readReminders(file);
  }

  start(): void {
    this.tick();
    this.timer ??= setInterval(() => this.tick(), this.tickMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  all(): Reminder[] {
    return this.list;
  }

  set(reminder: Omit<Reminder, "firedAt">): void {
    this.replace(withReminder(this.list, reminder));
    this.tick();
  }

  remove(id: string): void {
    this.replace(withoutReminder(this.list, id));
  }

  tick(now = Date.now()): void {
    const { list, fired } = fireDue(this.list, now);
    if (fired.length === 0) {
      return;
    }
    this.replace(list);
    this.onFire(fired);
  }

  private replace(list: Reminder[]): void {
    this.list = list;
    writeReminders(list, this.file);
    this.onChange(list);
  }
}
