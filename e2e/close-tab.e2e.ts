import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { card, eventually, type Hive, launchHive, row, tab } from "./app";
import { IDS } from "./fixture";

// On macOS, Cmd+W is the Close item of the menu, so these tests cover Windows and Linux.
const isMac = process.platform === "darwin";

describe("closing a tab with Ctrl+W", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
  });
  after(async () => {
    await hive.close();
  });

  test("the Close item of the Window menu has no accelerator, so Ctrl+W reaches the page", {
    skip: isMac,
  }, async () => {
    // The Close item must not be the role `close`, because that role binds Ctrl+W to close the window.
    const items = await hive.app.evaluate(({ Menu }) => {
      const found: string[] = [];
      for (const item of Menu.getApplicationMenu()?.items ?? []) {
        if (item.label !== "Window") {
          continue;
        }
        for (const sub of item.submenu?.items ?? []) {
          if (sub.label === "Close") {
            found.push(
              `${sub.role ?? "no-role"}:${String(sub.accelerator ?? "none")}`,
            );
          }
        }
      }
      return found;
    });
    assert.deepEqual(items, ["no-role:none"]);
  });

  test("a held key does not close one tab after another", {
    skip: isMac,
  }, async () => {
    const { page } = hive;
    await row(page, "Fix login flow").click();
    await tab(page, "Fix login flow").waitFor();

    // A key repeat is a keydown with repeat set. Playwright cannot send one, so the test dispatches it.
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "w",
          ctrlKey: true,
          repeat: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await page.waitForTimeout(300);
    assert.equal(await tab(page, "Fix login flow").count(), 1);
  });

  test("Ctrl+W in a dialog does not close the tab behind it", {
    skip: isMac,
  }, async () => {
    const { page } = hive;
    await hive.openMenu(() =>
      tab(page, "Fix login flow").click({ button: "right" }),
    );
    await hive.pickMenu("Claude commands", "Rename…");
    const field = page.getByLabel("Session name");
    await field.waitFor();

    await field.press("Control+w");
    assert.equal(await tab(page, "Fix login flow").count(), 1);
    assert.equal(await field.count(), 1);
    await field.press("Escape");
    await field.waitFor({ state: "detached" });
  });

  test("Ctrl+W in an undocked window closes nothing", {
    skip: isMac,
  }, async () => {
    const { page, app } = hive;
    await tab(page, "Fix login flow")
      .locator('.tab-close[title="Undock into its own window"]')
      .click();
    await eventually(async () => assert.equal(app.windows().length, 2));
    const other = app.windows().find((window) => window !== page);
    assert.ok(other);

    await other.bringToFront();
    await other.keyboard.press("Control+w");
    await other.waitForTimeout(300);
    assert.equal(app.windows().length, 2);
    assert.deepEqual((await hive.state()).detached, [IDS.login]);

    // Dock the session back for the next test. The click closes the window, so Playwright may report it closed.
    await other
      .getByRole("button", { name: "Dock", exact: true })
      .click()
      .catch((error: unknown) => {
        if (!String(error).includes("has been closed")) {
          throw error;
        }
      });
    await eventually(async () => {
      assert.equal(app.windows().length, 1);
      assert.deepEqual((await hive.state()).detached, []);
    });
    await tab(page, "Fix login flow").waitFor();
  });

  test("Ctrl+W does nothing when the selected session is in its own window", {
    skip: isMac,
  }, async () => {
    const { page, app } = hive;
    await tab(page, "Fix login flow")
      .locator('.tab-close[title="Undock into its own window"]')
      .click();
    await eventually(async () => {
      assert.equal(app.windows().length, 2);
      assert.deepEqual((await hive.state()).detached, [IDS.login]);
    });
    // Undocking clears the selection. A click on the card selects the session in its own window, so the
    // guard applies to it.
    await card(page, "Fix login flow").click();
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.login),
    );

    await page.bringToFront();
    await page.keyboard.press("Control+w");
    await page.waitForTimeout(300);
    assert.equal(app.windows().length, 2);
    assert.deepEqual((await hive.state()).detached, [IDS.login]);
    await card(page, "Fix login flow").locator(".window-mark").waitFor();

    const other = app.windows().find((window) => window !== page);
    assert.ok(other);
    await other
      .getByRole("button", { name: "Dock", exact: true })
      .click()
      .catch((error: unknown) => {
        if (!String(error).includes("has been closed")) {
          throw error;
        }
      });
    await eventually(async () => {
      assert.equal(app.windows().length, 1);
      assert.deepEqual((await hive.state()).detached, []);
    });
    await tab(page, "Fix login flow").waitFor();
  });

  test("Ctrl+W closes the selected docked tab, and the session moves back to the list", {
    skip: isMac,
  }, async () => {
    const { page } = hive;
    await page.locator(".pane .terminal-container").click();
    await page.keyboard.press("Control+w");

    await eventually(async () =>
      assert.equal(await tab(page, "Fix login flow").count(), 0),
    );
    assert.equal((await hive.state()).tabs.length, 0);
    // A closed session returns to the list, as the close button does.
    await eventually(async () =>
      assert.equal(await row(page, "Fix login flow").count(), 1),
    );
  });
});
