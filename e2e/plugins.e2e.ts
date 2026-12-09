import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { eventually, type Hive, launchHive } from "./app";

describe("the plugin settings dialog", () => {
  let hive: Hive;
  let file: string;
  let plugin: string;

  /** Clicks the menu item, because the native menu has no page to click. */
  const openFromMenu = (): Promise<void> =>
    hive.app.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu()?.items.find(
        (item) => item.label === "Plugins",
      );
      menu?.submenu?.items
        .find((item) => item.label === "Plugin Directories…")
        ?.click();
    });

  before(async () => {
    hive = await launchHive();
    file = join(hive.fixture.home, ".claude-sessions", "plugins.json");
    plugin = join(hive.fixture.home, "my-plugin");
    mkdirSync(plugin);
  });
  after(async () => {
    await hive.close();
  });

  test("opens from the Plugins menu and closes with Escape", async () => {
    const { page } = hive;
    await openFromMenu();
    await page.getByRole("dialog", { name: "Plugin directories" }).waitFor();
    await page.getByText("No folder has plugins yet.").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".plugins-dialog").waitFor({ state: "detached" });
  });

  test("marks a path that does not exist and saves the file", async () => {
    const { page } = hive;
    await openFromMenu();
    await page.getByRole("button", { name: "+ Add folder" }).click();
    await page
      .locator(".plugins-dialog")
      .getByLabel("Folder", { exact: true })
      .fill(hive.fixture.home);
    const pluginField = page.getByLabel("Plugin directory", { exact: true });
    await pluginField.fill(join(hive.fixture.home, "missing"));
    await eventually(async () =>
      assert.match((await pluginField.getAttribute("class")) ?? "", /invalid/),
    );
    await pluginField.fill(plugin);
    await eventually(async () =>
      assert.doesNotMatch(
        (await pluginField.getAttribute("class")) ?? "",
        /invalid/,
      ),
    );
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator(".plugins-dialog").waitFor({ state: "detached" });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      [hive.fixture.home]: [plugin],
    });
  });

  test("shows the saved file again, and Cancel keeps it as it is", async () => {
    const { page } = hive;
    await openFromMenu();
    await eventually(async () =>
      assert.equal(
        await page.getByLabel("Plugin directory", { exact: true }).inputValue(),
        plugin,
      ),
    );
    await page.getByRole("button", { name: "+ All folders" }).click();
    await page.getByText("All folders", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "+ All folders" }).count(),
      0,
    );
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.locator(".plugins-dialog").waitFor({ state: "detached" });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      [hive.fixture.home]: [plugin],
    });
  });

  test("removes a plugin directory and a folder", async () => {
    const { page } = hive;
    await openFromMenu();
    await page.getByLabel("Plugin directory", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Remove this plugin directory" })
      .click();
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator(".plugins-dialog").waitFor({ state: "detached" });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
      [hive.fixture.home]: [],
    });
    await openFromMenu();
    await page.getByRole("button", { name: "Remove this folder" }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator(".plugins-dialog").waitFor({ state: "detached" });
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {});
  });
});
