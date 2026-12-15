import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Page } from "playwright-core";
import {
  eventually,
  type Hive,
  launchHive,
  row,
  tab,
  workspaceFolder,
} from "./app";
import { createFixture } from "./fixture";

const json = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

const switchTo = (page: Page, folder: string): Promise<boolean> =>
  page.evaluate(
    (path) =>
      (
        window as unknown as {
          __hive: { switchWorkspace(folder: string): Promise<boolean> };
        }
      ).__hive.switchWorkspace(path),
    folder,
  );

describe("workspaces", () => {
  let hive: Hive;
  let other: string;
  let globalFile: string;

  before(async () => {
    hive = await launchHive();
    other = join(hive.fixture.home, "other-project");
    mkdirSync(other);
    globalFile = join(hive.fixture.home, ".claude-sessions", "settings.json");
  });
  after(async () => {
    await hive.close();
  });

  test("a workspace keeps its settings in its own folder, and the global file names the last workspace", async () => {
    const { page } = hive;
    await page.evaluate("window.__hive.setLayout('sideBySide')");
    const file = join(
      workspaceFolder(hive.fixture, hive.fixture.home),
      "settings.json",
    );
    await eventually(() => assert.equal(json(file).layout, "sideBySide"));
    assert.equal(json(file).folder, hive.fixture.home);
    assert.equal(json(globalFile).lastWorkspace, hive.fixture.home);
  });

  test("the tabs of a workspace go to tabs.json", async () => {
    const { page } = hive;
    await row(page, "Fix login flow").click();
    await tab(page, "Fix login flow").waitFor();
    const file = join(
      workspaceFolder(hive.fixture, hive.fixture.home),
      "tabs.json",
    );
    await eventually(() =>
      assert.equal((json(file).tabs as unknown[]).length, 1),
    );
  });

  test("another workspace starts empty, and the first one keeps its tab and its layout when it comes back", async () => {
    const { page } = hive;
    assert.equal(await switchTo(page, other), true);
    await eventually(async () => {
      const state = await hive.state();
      assert.equal(state.selectedFolder, other);
      assert.equal(state.tabs.length, 0);
      assert.equal(state.layout, "single");
    });
    assert.equal(json(globalFile).lastWorkspace, other);
    assert.equal(await tab(page, "Fix login flow").count(), 0);
    // The sessions of the workspace that was left have ended, so its lock is gone.
    assert.equal(
      existsSync(
        join(workspaceFolder(hive.fixture, hive.fixture.home), "lock"),
      ),
      false,
    );

    assert.equal(await switchTo(page, hive.fixture.home), true);
    await eventually(async () => {
      const state = await hive.state();
      assert.equal(state.layout, "sideBySide");
      assert.equal(state.tabs.length, 1);
    });
    await tab(page, "Fix login flow").waitFor();
  });

  test("the plugins of a workspace are not the plugins of another", async () => {
    const { page } = hive;
    await switchTo(page, other);
    await page.evaluate(
      (folder) => window.hive.plugins.write(folder, ["~/only-here"]),
      other,
    );
    assert.deepEqual(
      json(
        join(workspaceFolder(hive.fixture, other), "plugins.json"),
      ) as unknown,
      ["~/only-here"],
    );
    assert.equal(
      existsSync(
        join(workspaceFolder(hive.fixture, hive.fixture.home), "plugins.json"),
      ),
      false,
    );
    await switchTo(page, hive.fixture.home);
  });
});

describe("a workspace that another Hive owns", () => {
  let blocked: Hive;

  before(async () => {
    const fixture = createFixture();
    // The test run is a live process, so its number in the lock file stands for another Hive.
    const dir = workspaceFolder(fixture, fixture.home);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "lock"), JSON.stringify({ pid: process.pid }));
    blocked = await launchHive({ fixture });
  });
  after(async () => {
    await blocked.close();
  });

  test("is blocked with a notice that gives the whole path", async () => {
    const { page } = blocked;
    const dialog = page.getByRole("alertdialog", {
      name: "This workspace is open in another Hive",
    });
    await dialog.waitFor();
    await dialog.getByText(blocked.fixture.home).first().waitFor();
    assert.notEqual((await blocked.state()).workspaceBlocked, null);
  });

  test("offers the list of workspaces and the folder picker in the notice", async () => {
    const { page } = blocked;
    const dialog = page.getByRole("alertdialog");
    const field = dialog.getByRole("combobox");
    assert.equal(await field.textContent(), blocked.fixture.home);
    await field.click();
    await dialog
      .getByRole("option", { name: "Select a new folder…" })
      .waitFor();
    await field.click();
    await dialog.getByRole("listbox").waitFor({ state: "detached" });
  });

  test("works after the owner is gone and the user opens a free folder", async () => {
    const { page } = blocked;
    const free = join(blocked.fixture.home, "free");
    mkdirSync(free);
    assert.equal(await switchTo(page, free), true);
    await page.getByRole("alertdialog").waitFor({ state: "detached" });
    assert.equal((await blocked.state()).workspaceBlocked, null);
  });
});
