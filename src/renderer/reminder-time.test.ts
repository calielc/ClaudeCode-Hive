import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatReminder,
  PRESETS,
  parseLocalInput,
  toLocalInput,
  tomorrowMorning,
} from "./reminder-time";

const NOW = new Date(2026, 11, 9, 14, 20).getTime();

test("the presets add 30 minutes, 1 hour and 3 hours", () => {
  const at = (id: string) => PRESETS.find((item) => item.id === id)?.at(NOW);
  assert.equal(at("30m"), NOW + 30 * 60_000);
  assert.equal(at("1h"), NOW + 60 * 60_000);
  assert.equal(at("3h"), NOW + 180 * 60_000);
});

test("tomorrow morning is the next day at 09:00 in the local time zone", () => {
  assert.equal(tomorrowMorning(NOW), new Date(2026, 11, 10, 9).getTime());
  const lateNight = new Date(2026, 11, 9, 23, 59).getTime();
  assert.equal(tomorrowMorning(lateNight), new Date(2026, 11, 10, 9).getTime());
  const earlyMorning = new Date(2026, 11, 9, 6).getTime();
  assert.equal(
    tomorrowMorning(earlyMorning),
    new Date(2026, 11, 10, 9).getTime(),
  );
});

test("tomorrow morning crosses the end of a month and a year", () => {
  const newYearsEve = new Date(2026, 11, 31, 20).getTime();
  assert.equal(tomorrowMorning(newYearsEve), new Date(2027, 0, 1, 9).getTime());
});

test("the field text and the time convert both ways", () => {
  const text = toLocalInput(NOW);
  assert.equal(text, "2026-12-09T14:20");
  assert.equal(parseLocalInput(text), NOW);
  assert.equal(parseLocalInput(""), null);
  assert.equal(parseLocalInput("tomorrow"), null);
  assert.equal(parseLocalInput("2026-12-09"), null);
});

test("a mark shows the clock time for today and adds the weekday for another day", () => {
  assert.equal(
    formatReminder(new Date(2026, 11, 9, 16, 5).getTime(), NOW),
    "16:05",
  );
  const later = formatReminder(new Date(2026, 11, 10, 9).getTime(), NOW);
  assert.match(later, /09:00$/);
  assert.notEqual(later, "09:00");
});
