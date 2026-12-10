/** The hour of "tomorrow morning", in the local time zone. */
export const MORNING_HOUR = 9;

const MINUTE = 60_000;

export interface ReminderPreset {
  id: string;
  label: string;
  /** The time of the reminder, in milliseconds since 1970. */
  at(now: number): number;
}

/** The next calendar day at 09:00 in the local time zone. */
export function tomorrowMorning(now: number): number {
  const day = new Date(now);
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate() + 1,
    MORNING_HOUR,
  ).getTime();
}

export const PRESETS: ReminderPreset[] = [
  { id: "30m", label: "In 30 minutes", at: (now) => now + 30 * MINUTE },
  { id: "1h", label: "In 1 hour", at: (now) => now + 60 * MINUTE },
  { id: "3h", label: "In 3 hours", at: (now) => now + 180 * MINUTE },
  {
    id: "tomorrow",
    label: `Tomorrow at ${String(MORNING_HOUR).padStart(2, "0")}:00`,
    at: tomorrowMorning,
  },
];

/** The snooze of a reminder that fired. */
export const SNOOZE_MS = 30 * MINUTE;

function two(value: number): string {
  return String(value).padStart(2, "0");
}

/** The text for a field of type datetime-local: the local date and time, to the minute. */
export function toLocalInput(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The time of the text of a field of type datetime-local, or null when it is empty or wrong. */
export function parseLocalInput(text: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(text);
  if (!match) {
    return null;
  }
  const [, year, month, day, hour, minute] = match.map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const date = new Date(year, month - 1, day, hour, minute);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

/** A short time for a mark: only the clock time for today, and the weekday with it for a later day. */
export function formatReminder(at: number, now: number): string {
  const date = new Date(at);
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;
  const today = new Date(now);
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  if (sameDay) {
    return clock;
  }
  const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
  return `${weekday} ${clock}`;
}
