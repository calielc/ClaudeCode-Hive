import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Reminder } from "@shared/types";
import { hiveDirectory } from "./paths";
import { withLock, writeJson } from "./workspaces";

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
    (item.workspace === undefined || typeof item.workspace === "string") &&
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
      ...(item.workspace ? { workspace: item.workspace } : {}),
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
      ...(reminder.workspace ? { workspace: reminder.workspace } : {}),
      title: reminder.title,
      at: reminder.at,
    },
  ];
}

export function withoutReminder(list: Reminder[], id: string): Reminder[] {
  return list.filter((item) => item.id !== id);
}

/**
 * Marks every reminder that is due and has not fired yet, but not those that `skip` names. Gives back the new list and
 * the reminders that just fired.
 */
export function fireDue(
  list: Reminder[],
  now: number,
  skip: (reminder: Reminder) => boolean = () => false,
): { list: Reminder[]; fired: Reminder[] } {
  const fired: Reminder[] = [];
  const next = list.map((item) => {
    if (item.firedAt === undefined && item.at <= now && !skip(item)) {
      const done = { ...item, firedAt: now };
      fired.push(done);
      return done;
    }
    return item;
  });
  return { list: next, fired };
}

/** The reminders before a change. A file that exists and cannot be read stops the change, so nothing is overwritten. */
function readForChange(file: string): Reminder[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
  try {
    return parseReminders(JSON.parse(text));
  } catch {
    return [];
  }
}

export function readReminders(file = remindersFile()): Reminder[] {
  try {
    return parseReminders(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return [];
  }
}

export function writeReminders(list: Reminder[], file = remindersFile()): void {
  writeJson(file, list);
}

/** How long a change waits for another Hive that writes the file. */
const LOCK_WAIT_MS = 1000;

/**
 * The reminders of the user. A timer looks for due reminders, and it also finds the ones that came due while Hive was
 * closed or the computer slept. `onFire` gets the reminders that just fired. `onChange` gets the new list.
 *
 * All running Hives share the file. Each change reads it first, under a lock, so no Hive overwrites the reminder of
 * another and a reminder fires once. `foreign` tells that another running Hive owns the workspace of a reminder. That
 * Hive fires it and shows its toast, and this one does not.
 */
export class ReminderStore {
  private list: Reminder[];
  private shown: string;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly onFire: (fired: Reminder[]) => void,
    private readonly onChange: (list: Reminder[]) => void,
    private readonly tickMs = 15_000,
    private readonly file = remindersFile(),
    private readonly foreign: (reminder: Reminder) => boolean = () => false,
  ) {
    this.list = readReminders(file);
    this.shown = JSON.stringify(this.all());
  }

  start(): void {
    this.tick();
    this.timer ??= setInterval(() => this.tick(), this.tickMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** The reminders for the page. One that fired in another Hive has its toast there. */
  all(): Reminder[] {
    return this.list.filter(
      (item) => item.firedAt === undefined || !this.foreign(item),
    );
  }

  set(reminder: Omit<Reminder, "firedAt">): void {
    this.change((list) => withReminder(list, reminder));
    this.tick();
  }

  remove(id: string): void {
    this.change((list) => withoutReminder(list, id));
  }

  tick(now = Date.now()): void {
    let fired: Reminder[] = [];
    try {
      // If another Hive holds the lock, the next tick looks again.
      withLock(`${this.file}.lock`, () => {
        const due = fireDue(readForChange(this.file), now, this.foreign);
        if (due.fired.length > 0) {
          writeReminders(due.list, this.file);
        }
        this.list = due.list;
        fired = due.fired;
      });
    } catch {
      // Windows refuses a file that another program reads at this moment. The next tick tries again.
    }
    this.publish();
    if (fired.length > 0) {
      this.onFire(fired);
    }
  }

  private change(edit: (list: Reminder[]) => Reminder[]): void {
    const done = withLock(
      `${this.file}.lock`,
      () => {
        this.list = edit(readForChange(this.file));
        writeReminders(this.list, this.file);
      },
      LOCK_WAIT_MS,
    );
    if (!done) {
      throw new Error("Another Hive is using the reminders. Try again.");
    }
    this.publish();
  }

  /** Tells the page about the list, only when it changed. */
  private publish(): void {
    const list = this.all();
    const text = JSON.stringify(list);
    if (text !== this.shown) {
      this.shown = text;
      this.onChange(list);
    }
  }
}
