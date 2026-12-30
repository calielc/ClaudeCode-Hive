import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import { eventually, type Hive, launchHive, row } from "./app";
import { IDS } from "./fixture";

describe("reminders to come back to a session", () => {
  let hive: Hive;
  let file: string;

  before(async () => {
    // A short tick, so a reminder fires without a wait of 15 seconds.
    hive = await launchHive({ env: { HIVE_REMINDER_TICK_MS: "200" } });
    file = join(hive.fixture.home, ".claude-sessions", "reminders.json");
  });
  after(async () => {
    await hive.close();
  });

  const reminders = async () => (await hive.state()).reminders;
  const callSeam = (page: Page, call: string): Promise<void> =>
    page.evaluate(call) as Promise<void>;
  const openMenu = async (title: string) => {
    await row(hive.page, title).click({ button: "right" });
    await hive.page.locator(".menu").waitFor();
    // The options of a reminder are a part of the menu. Its title changes when a reminder is set.
    await hive.page
      .locator(".menu-item", { hasText: /Set reminder|Reminder at/ })
      .click();
  };

  test("a preset in the right-click menu of a closed session sets a reminder", async () => {
    const started = Date.now();
    await openMenu("Write release notes");
    await hive.page.getByRole("button", { name: "In 1 hour" }).click();
    await eventually(async () => assert.equal((await reminders()).length, 1));
    const [reminder] = await reminders();
    assert.equal(reminder?.id, IDS.plain);
    assert.equal(reminder?.title, "Write release notes");
    assert.ok(
      (reminder?.at ?? 0) >= started + 3_600_000 &&
        (reminder?.at ?? 0) <= Date.now() + 3_600_000,
    );
    assert.equal(JSON.parse(readFileSync(file, "utf8")).length, 1);
    await row(hive.page, "Write release notes")
      .locator(".reminder-mark")
      .waitFor();
  });

  test("a time of your own replaces the reminder, and Cancel removes it", async () => {
    const { page } = hive;
    await openMenu("Write release notes");
    await page.getByRole("button", { name: "Pick a time…" }).click();
    await page.getByLabel("Reminder time").fill("2099-01-01T09:00");
    await page.getByRole("button", { name: "Set", exact: true }).click();
    await eventually(async () =>
      assert.equal(
        (await reminders())[0]?.at,
        new Date(2099, 0, 1, 9).getTime(),
      ),
    );
    assert.equal((await reminders()).length, 1);

    await openMenu("Write release notes");
    await page.getByRole("button", { name: "Cancel reminder" }).click();
    await eventually(async () => assert.equal((await reminders()).length, 0));
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), []);
  });

  test("a reminder that comes due shows a toast without taking the focus, and Open resumes the session", async () => {
    const { page } = hive;
    assert.equal((await hive.state()).tabs.length, 0);
    await callSeam(
      page,
      `window.__hive.setReminder("${IDS.plain}", Date.now() + 1000)`,
    );
    const toast = page.locator(".toast");
    await toast.waitFor();
    assert.equal(
      await toast.locator(".toast-title").textContent(),
      "Write release notes",
    );
    // The toast takes no keyboard focus.
    assert.equal(
      await page.evaluate(
        () => document.activeElement?.closest(".toasts") === null,
      ),
      true,
    );
    assert.equal((await hive.state()).tabs.length, 0);

    await toast.getByRole("button", { name: "Open" }).click();
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.plain),
    );
    await toast.waitFor({ state: "detached" });
    await eventually(async () => assert.equal((await reminders()).length, 0));
  });

  test("Snooze moves a fired reminder 30 minutes ahead, and the close button drops it", async () => {
    const { page } = hive;
    await callSeam(
      page,
      `window.__hive.setReminder("${IDS.login}", Date.now() + 500)`,
    );
    const toast = page.locator(".toast");
    await toast.waitFor();
    await toast.getByRole("button", { name: "Snooze 30 min" }).click();
    await toast.waitFor({ state: "detached" });
    await eventually(async () => {
      const [reminder] = await reminders();
      assert.equal(reminder?.firedAt, undefined);
      assert.ok((reminder?.at ?? 0) > Date.now() + 25 * 60_000);
    });

    await callSeam(
      page,
      `window.__hive.setReminder("${IDS.login}", Date.now() + 500)`,
    );
    await toast.waitFor();
    await toast.getByRole("button", { name: "Dismiss" }).click();
    await toast.waitFor({ state: "detached" });
    await eventually(async () => assert.equal((await reminders()).length, 0));
  });

  test("a reminder that fired is saved in the file with its time", async () => {
    await callSeam(
      hive.page,
      `window.__hive.setReminder("${IDS.old}", Date.now() + 500)`,
    );
    await hive.page.locator(".toast").waitFor();
    assert.equal(existsSync(file), true);
    const saved = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(saved.length, 1);
    assert.equal(typeof saved[0].firedAt, "number");
  });
});
