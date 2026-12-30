import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  card,
  eventually,
  type Hive,
  launchHive,
  type MenuSeam,
  row,
  settleFocus,
  tab,
} from "./app";
import { IDS } from "./fixture";

describe("the keyboard and the right-click menu", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
  });
  after(async () => {
    await hive.close();
  });

  test("the File menu has the items that open the settings folders", async () => {
    const labels = await hive.app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()
        ?.items.find((item) => item.label === "File")
        ?.submenu?.items.map((item) => item.label),
    );
    assert.ok(labels?.includes("Open Settings Folder"));
    assert.ok(labels?.includes("Open Workspace Settings Folder"));
  });

  /** The labels of a menu of the menu bar. */
  const menuBar = (name: string) =>
    hive.app.evaluate(
      ({ Menu }, label) =>
        Menu.getApplicationMenu()
          ?.items.find((item) => item.label === label)
          ?.submenu?.items.filter((item) => item.type !== "separator")
          .map((item) => item.label),
      name,
    );

  test("the Workspace menu has the layouts, the themes and the plugins, after the Session menu", async () => {
    assert.deepEqual(await menuBar("Workspace"), [
      "Layout",
      "Theme",
      "Plugin Directories…",
    ]);
    const names = await hive.app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()?.items.map((item) => item.label),
    );
    assert.equal(
      names?.indexOf("Session"),
      (names?.indexOf("Workspace") ?? 0) - 1,
    );
    assert.deepEqual(await menuBar("Session"), ["No session selected"]);
  });

  test("opens a session from the list with the keyboard", async () => {
    const target = row(hive.page, "Write release notes");
    await target.focus();
    await hive.page.keyboard.press("Enter");
    await tab(hive.page, "Write release notes").waitFor();
    assert.equal((await hive.state()).selectedTabId, IDS.plain);
    await settleFocus(hive.page);
  });

  test("selects a tab with Enter or Space on its card", async () => {
    const { page } = hive;
    await row(page, "Fix login flow").click();
    await tab(page, "Fix login flow").waitFor();
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.login),
    );
    await settleFocus(page);

    await card(page, "Write release notes").focus();
    await page.keyboard.press("Enter");
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.plain),
    );
    await settleFocus(page);

    await card(page, "Fix login flow").focus();
    await page.keyboard.press("Space");
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.login),
    );
  });

  test("lets the tab key reach the cards and the tabs", async () => {
    const { page } = hive;
    const focusable = await page
      .locator(".card, .tab, .row")
      .evaluateAll((elements) =>
        elements.map((element) => (element as HTMLElement).tabIndex),
      );
    assert.ok(focusable.length >= 4);
    assert.ok(
      focusable.every((index) => index === 0),
      focusable.join(","),
    );
  });

  test("hides and shows the left panel with the button and with the key", async () => {
    const { page } = hive;
    const sidebar = page.locator(".sidebar");
    const toggle = page.locator(".sidebar-toggle");
    const key = process.platform === "darwin" ? "Meta+B" : "Control+B";
    assert.equal(await sidebar.isVisible(), true);

    await toggle.click();
    await eventually(async () =>
      assert.equal(await sidebar.isVisible(), false),
    );
    assert.equal((await hive.state()).sidebarHidden, true);
    // The main area fills the window.
    const widths = await page.evaluate(() => ({
      main: document.querySelector(".main")?.getBoundingClientRect().width ?? 0,
      window: window.innerWidth,
    }));
    assert.ok(widths.main >= widths.window - 1, JSON.stringify(widths));

    await page.keyboard.press(key);
    await eventually(async () => assert.equal(await sidebar.isVisible(), true));
    assert.equal((await hive.state()).sidebarHidden, false);

    await page.keyboard.press(key);
    await eventually(async () =>
      assert.equal(await sidebar.isVisible(), false),
    );
    // The search key brings the panel back and focuses the field.
    await page.keyboard.press(
      process.platform === "darwin" ? "Meta+F" : "Control+F",
    );
    await eventually(async () => assert.equal(await sidebar.isVisible(), true));
    await eventually(async () =>
      assert.equal(
        await page
          .locator(".search input")
          .evaluate((el) => el === document.activeElement),
        true,
      ),
    );
  });

  test("the search key focuses the field of a hidden panel, also when the page is slow", async () => {
    const { page } = hive;
    const sidebar = page.locator(".sidebar");
    const searchKey = process.platform === "darwin" ? "Meta+F" : "Control+F";
    // A slow page makes the panel show later. The focus must wait for it.
    const client = await page.context().newCDPSession(page);
    await client.send("Emulation.setCPUThrottlingRate", { rate: 10 });
    try {
      for (let round = 0; round < 3; round += 1) {
        await page.locator(".sidebar-toggle").click();
        await eventually(async () =>
          assert.equal(await sidebar.isVisible(), false),
        );
        await page.locator(".search input").evaluate((el) => el.blur());
        await page.keyboard.press(searchKey);
        await eventually(async () =>
          assert.equal(
            await page
              .locator(".search input")
              .evaluate((el) => el === document.activeElement),
            true,
          ),
        );
      }
    } finally {
      await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    assert.equal(await sidebar.isVisible(), true);
  });

  test("sets a color from the right-click menu and removes it again", async () => {
    const { page } = hive;
    const open = () =>
      hive.openMenu(() =>
        row(page, "Refactor search").click({ button: "right" }),
      );
    await open();
    await hive.pickMenu("Color", "Orange");
    await eventually(async () =>
      assert.equal((await hive.state()).tags[IDS.search], "orange"),
    );
    // The row gets a tint and a stripe in the color of the tag.
    await eventually(async () =>
      assert.ok(
        (
          (await row(page, "Refactor search").getAttribute("style")) ?? ""
        ).includes("box-shadow"),
      ),
    );

    await open();
    await hive.pickMenu("Color", "No color");
    await eventually(async () =>
      assert.equal((await hive.state()).tags[IDS.search], undefined),
    );
  });

  test("opens the same menu from the button in the title band of a card", async () => {
    const { page } = hive;
    const labels = await hive.openMenu(() =>
      card(page, "Fix login flow").locator(".card-menu").click(),
    );
    assert.ok(labels.includes("Color"));
    assert.ok(labels.includes("Close tab"));
  });

  test("offers go to tab, undock and close tab for an open session", async () => {
    const labels = await hive.openMenu(() =>
      tab(hive.page, "Fix login flow").click({ button: "right" }),
    );
    assert.deepEqual(labels, [
      "Go to tab",
      "Undock into its own window",
      "Color",
      "Set reminder",
      "Claude commands",
      "Make temporary",
      "Close tab",
    ]);
  });

  test("the Session menu has the items of the selected session and acts on it", async () => {
    const labels = await hive.openMenu(() =>
      tab(hive.page, "Fix login flow").click({ button: "right" }),
    );
    await tab(hive.page, "Fix login flow").click();
    await eventually(async () =>
      assert.deepEqual(await menuBar("Session"), labels),
    );
    const pickColor = (color: string) =>
      hive.app.evaluate(
        ({ Menu }, label) =>
          Menu.getApplicationMenu()
            ?.items.find((item) => item.label === "Session")
            ?.submenu?.items.find((item) => item.label === "Color")
            ?.submenu?.items.find((item) => item.label === label)
            ?.click(),
        color,
      );
    await pickColor("Teal");
    await eventually(async () =>
      assert.equal((await hive.state()).tags[IDS.login], "teal"),
    );

    // Another selected session gets the menu.
    await tab(hive.page, "Write release notes").click();
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.plain),
    );
    await eventually(async () => {
      await pickColor("Pink");
      assert.equal((await hive.state()).tags[IDS.plain], "pink");
    });
    await tab(hive.page, "Fix login flow").click();
  });

  test("the system shows the menu", async () => {
    await hive.openMenu(() =>
      tab(hive.page, "Fix login flow").click({ button: "right" }),
    );
    // The real menu opens here, and it closes as soon as it reports that it shows.
    const shown = await hive.app.evaluate(
      ({ BrowserWindow }) =>
        new Promise<boolean>((resolve) => {
          const { lastMenu, realPopup } = globalThis as unknown as MenuSeam;
          const window = BrowserWindow.getAllWindows()[0];
          if (!lastMenu || !realPopup || !window) {
            resolve(false);
            return;
          }
          const timer = setTimeout(() => resolve(false), 10_000);
          lastMenu.once("menu-will-show", () => {
            setTimeout(() => lastMenu.closePopup(window), 200);
          });
          lastMenu.once("menu-will-close", () => {
            clearTimeout(timer);
            resolve(true);
          });
          realPopup.call(lastMenu, { window, x: 100, y: 100 });
        }),
    );
    assert.equal(shown, true);
  });

  test("opens the search field with the keyboard shortcut", async () => {
    const { page } = hive;
    await page.keyboard.press(
      `${process.platform === "darwin" ? "Meta" : "Control"}+F`,
    );
    await eventually(async () =>
      assert.equal(
        await page
          .locator(".search input")
          .evaluate((input) => input === document.activeElement),
        true,
      ),
    );
  });
});

describe("the temporary session key", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
  });
  after(async () => {
    await hive.close();
  });

  test("Ctrl or Cmd with Shift and N opens a temporary session", async () => {
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await hive.page.keyboard.press(`${modifier}+Shift+N`);
    await hive.page.locator(".tab.temporary").waitFor();
    assert.equal((await hive.state()).tabs.length, 1);
    assert.equal(await hive.page.locator(".tab.temporary").count(), 1);
  });
});
