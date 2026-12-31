import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eventually, type Hive, launchHive, row, tab } from "./app";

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

  test("Ctrl+W closes the selected tab, and the session moves back to the list", {
    skip: isMac,
  }, async () => {
    const { page } = hive;
    await row(page, "Fix login flow").click();
    await tab(page, "Fix login flow").waitFor();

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

  test("Ctrl+W closes only the selected tab when two sessions are open", {
    skip: isMac,
  }, async () => {
    const { page } = hive;
    await row(page, "Fix login flow").click();
    await tab(page, "Fix login flow").waitFor();
    await row(page, "Write release notes").click();
    await tab(page, "Write release notes").waitFor();

    await page.locator(".pane .terminal-container").click();
    await page.keyboard.press("Control+w");

    await eventually(async () =>
      assert.equal(await tab(page, "Write release notes").count(), 0),
    );
    // The other session keeps its tab. Only the selected one closes.
    await tab(page, "Fix login flow").waitFor();
    assert.equal((await hive.state()).tabs.length, 1);
  });

  test("the Close item of the Window menu has no accelerator, so Ctrl+W reaches the page", {
    skip: isMac,
  }, async () => {
    const accelerators = await hive.app.evaluate(({ Menu }) => {
      const found: string[] = [];
      for (const item of Menu.getApplicationMenu()?.items ?? []) {
        if (item.label !== "Window") {
          continue;
        }
        for (const sub of item.submenu?.items ?? []) {
          if (sub.label === "Close") {
            found.push(String(sub.accelerator ?? "none"));
          }
        }
      }
      return found;
    });
    assert.deepEqual(accelerators, ["none"]);
  });
});
