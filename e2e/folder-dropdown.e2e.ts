import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { eventually, type Hive, launchHive } from "./app";

/** One item of the open list, as the page shows it. */
interface ListItem {
  id: string;
  role: string | null;
  text: string;
  title: string | null;
  selected: string | null;
  active: boolean;
  pick: boolean;
}

type PickerAnswer = { canceled: boolean; filePaths: string[] };

const PICK_TEXT = "Select a new folder…";

describe("the list of visited folders", () => {
  let hive: Hive;
  let page: Page;
  let field: Locator;
  let toggle: Locator;
  let list: Locator;
  const folders = {
    alpha: "",
    beta: "",
    gamma: "",
    delta: "",
    epsilon: "",
  };

  before(async () => {
    hive = await launchHive();
    page = hive.page;
    // A missing element fails a test after 10 seconds, not after 30.
    page.setDefaultTimeout(10_000);
    field = page.locator(".folder-row #folder-field");
    toggle = page.locator(".folder-row .folder-toggle");
    list = page.locator(".folder-row #folder-list");
    folders.alpha = join(hive.fixture.home, "alpha-api");
    folders.beta = join(hive.fixture.home, "beta-web");
    folders.gamma = join(hive.fixture.home, "gamma-docs");
    folders.delta = join(hive.fixture.home, "projects", "delta-picked");
    folders.epsilon = join(hive.fixture.home, "epsilon-typed");
    for (const folder of Object.values(folders)) {
      mkdirSync(folder, { recursive: true });
    }
  });
  after(async () => {
    await hive.close();
  });

  /** The text that the field shows for a folder: the name of the home folder, or a path that starts with "~". */
  function labelOf(folder: string): string {
    const home = hive.fixture.home;
    return folder === home ? basename(home) : `~${folder.slice(home.length)}`;
  }

  function items(): Promise<ListItem[]> {
    return list.locator("li").evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: node.id,
        role: node.getAttribute("role"),
        text: (node.textContent ?? "").trim(),
        title: node.getAttribute("title"),
        selected: node.getAttribute("aria-selected"),
        active: node.classList.contains("active"),
        pick: node.classList.contains("folder-pick"),
      })),
    );
  }

  async function workspaceItems(): Promise<ListItem[]> {
    return (await items()).filter((item) => !item.pick);
  }

  /** The folders that the main process lists, newest first. */
  async function visited(): Promise<string[]> {
    const listed = await page.evaluate(() =>
      (
        window as unknown as {
          hive: { workspace: { list(): Promise<{ folder: string }[]> } };
        }
      ).hive.workspace.list(),
    );
    return listed.map((item) => item.folder);
  }

  async function openTyped(folder: string): Promise<void> {
    await field.click();
    await field.fill(folder);
    await field.press("Enter");
    await eventually(async () =>
      assert.equal((await hive.state()).selectedFolder, folder),
    );
  }

  async function openList(): Promise<void> {
    if ((await list.count()) === 0) {
      await toggle.click();
    }
    await list.waitFor();
  }

  /** A pointer press outside the folder row closes the list. It hits the empty pane area, which the list cannot cover. */
  async function pressOutside(): Promise<void> {
    await page.locator(".main").click({ position: { x: 40, y: 200 } });
    await eventually(async () => assert.equal(await list.count(), 0));
  }

  /** Replaces the folder picker of the system with one that gives this answer at once, and counts its calls. */
  async function stubPicker(answer: PickerAnswer): Promise<void> {
    await hive.app.evaluate(({ dialog }, result) => {
      const seam = globalThis as unknown as { pickerCalls: number };
      seam.pickerCalls = 0;
      dialog.showOpenDialog = () => {
        seam.pickerCalls += 1;
        return Promise.resolve(result);
      };
    }, answer);
  }

  function pickerCalls(): Promise<number> {
    return hive.app.evaluate(
      () => (globalThis as unknown as { pickerCalls: number }).pickerCalls,
    );
  }

  async function activeTitle(): Promise<string | null | undefined> {
    const active = (await items()).filter((item) => item.active);
    assert.equal(active.length, 1);
    assert.equal(
      await field.getAttribute("aria-activedescendant"),
      active[0]?.id,
    );
    return active[0]?.pick ? PICK_TEXT : active[0]?.title;
  }

  test("is a closed combobox with a toggle and without the old folder button", async () => {
    assert.equal(await field.inputValue(), basename(hive.fixture.home));
    assert.equal(
      await page.locator('.folder-row label[for="folder-field"]').textContent(),
      "Folder",
    );
    assert.equal(await field.getAttribute("role"), "combobox");
    assert.equal(await field.getAttribute("aria-autocomplete"), "none");
    assert.equal(await field.getAttribute("aria-controls"), "folder-list");
    assert.equal(await field.getAttribute("aria-expanded"), "false");
    assert.equal(await field.getAttribute("aria-activedescendant"), null);
    assert.equal(
      await toggle.getAttribute("aria-label"),
      "Show visited folders",
    );
    assert.equal(await toggle.getAttribute("aria-haspopup"), "listbox");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await page.locator(".folder-row .icon-button").count(), 0);
    assert.equal(await page.locator("#folder-list").count(), 0);
  });

  test("the toggle lists the visited workspaces newest first, marks the current one and ends with the picker item", async () => {
    await openTyped(folders.alpha);
    await openTyped(folders.beta);
    await openList();

    assert.equal(await list.getAttribute("role"), "listbox");
    assert.equal(
      await page
        .locator('.folder-row ul#folder-list.folder-list[role="listbox"]')
        .count(),
      1,
    );
    assert.equal(await field.getAttribute("aria-expanded"), "true");
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");

    const all = await items();
    const workspaces = all.filter((item) => !item.pick);
    const expected = [folders.beta, folders.alpha, hive.fixture.home];
    assert.deepEqual(
      workspaces.map((item) => item.title),
      expected,
    );
    assert.deepEqual(await visited(), expected);
    assert.deepEqual(
      workspaces.map((item) => item.text),
      expected.map(labelOf),
    );
    assert.deepEqual(
      workspaces.map((item) => item.selected),
      ["true", "false", "false"],
    );
    for (const item of all) {
      assert.equal(item.role, "option");
      assert.notEqual(item.id, "");
      assert.equal(item.active, false);
    }
    assert.equal(new Set(all.map((item) => item.id)).size, all.length);
    assert.equal(all.length, 4);
    const last = all[all.length - 1];
    assert.equal(last?.pick, true);
    assert.equal(last?.text, PICK_TEXT);
    assert.notEqual(last?.selected, "true");
    assert.equal(await list.locator("li.folder-option").count(), all.length);

    await pressOutside();
    assert.equal(await field.getAttribute("aria-expanded"), "false");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  });

  test("reads the list again each time it opens", async () => {
    await openList();
    const earlier = (await workspaceItems()).map((item) => item.title);
    assert.equal(earlier.includes(folders.gamma), false);
    assert.equal(earlier.length, 3);
    await pressOutside();

    await openTyped(folders.gamma);
    await openList();
    const now = await workspaceItems();
    assert.deepEqual(
      now.map((item) => item.title),
      [folders.gamma, folders.beta, folders.alpha, hive.fixture.home],
    );
    assert.equal(now[0]?.text, labelOf(folders.gamma));
    assert.deepEqual(
      now.map((item) => item.selected),
      ["true", "false", "false", "false"],
    );
    await pressOutside();
  });

  test("a click on a workspace switches to it and closes the list", async () => {
    assert.notEqual((await hive.state()).selectedFolder, folders.alpha);
    await openList();
    await list.getByTitle(folders.alpha, { exact: true }).click();

    await eventually(async () =>
      assert.equal((await hive.state()).selectedFolder, folders.alpha),
    );
    await eventually(async () => assert.equal(await list.count(), 0));
    assert.equal(await field.getAttribute("aria-expanded"), "false");
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal(await field.inputValue(), labelOf(folders.alpha));
  });

  test("the picker item opens the folder that the picker gives, and that folder is then in the list", async () => {
    await stubPicker({ canceled: false, filePaths: [folders.delta] });
    await openList();
    await list.locator("li.folder-option.folder-pick").click();

    await eventually(async () =>
      assert.equal((await hive.state()).selectedFolder, folders.delta),
    );
    assert.equal(await pickerCalls(), 1);
    await eventually(async () => assert.equal(await list.count(), 0));
    assert.equal(await field.inputValue(), labelOf(folders.delta));

    await openList();
    const now = await workspaceItems();
    assert.equal(now[0]?.title, folders.delta);
    assert.equal(now[0]?.text, labelOf(folders.delta));
    assert.equal(now[0]?.selected, "true");
    assert.equal(now.length, 5);
    await pressOutside();
  });

  test("a cancelled picker changes nothing and closes the list", async () => {
    await stubPicker({ canceled: true, filePaths: [] });
    await openList();
    const shown = async (): Promise<(string | null)[][]> =>
      (await workspaceItems()).map((item) => [item.title, item.selected]);
    const earlier = await shown();
    assert.equal(earlier.length, 5);
    await list.locator("li.folder-option.folder-pick").click();

    await eventually(async () => assert.equal(await pickerCalls(), 1));
    await eventually(async () => assert.equal(await list.count(), 0));
    assert.equal((await hive.state()).selectedFolder, folders.delta);
    assert.equal(await field.inputValue(), labelOf(folders.delta));

    await openList();
    assert.deepEqual(await shown(), earlier);
    await pressOutside();
  });

  test("ArrowDown on the field opens the list, the arrows move the active option without a wrap, and Enter picks it", async () => {
    await field.click();
    await field.press("ArrowDown");
    await list.waitFor();
    assert.equal(await field.getAttribute("aria-expanded"), "true");
    const workspaces = await workspaceItems();
    const titles = workspaces.map((item) => item.title);
    assert.deepEqual(titles, await visited());
    assert.equal(titles.length, 5);
    assert.equal(titles[0], folders.delta);
    assert.equal(await activeTitle(), titles[0]);

    await field.press("ArrowDown");
    assert.equal(await activeTitle(), titles[1]);
    await field.press("ArrowUp");
    assert.equal(await activeTitle(), titles[0]);
    // ArrowUp on the first option keeps it active.
    await field.press("ArrowUp");
    assert.equal(await activeTitle(), titles[0]);

    // ArrowDown past the last item keeps the picker item active.
    for (let step = 0; step < workspaces.length + 2; step += 1) {
      await field.press("ArrowDown");
    }
    assert.equal(await activeTitle(), PICK_TEXT);
    await field.press("ArrowUp");
    assert.equal(await activeTitle(), titles[4]);
    await field.press("ArrowUp");
    const target = titles[3];
    assert.equal(await activeTitle(), target);
    assert.ok(target && target !== folders.delta);

    await field.press("Enter");
    await eventually(async () =>
      assert.equal((await hive.state()).selectedFolder, target),
    );
    await eventually(async () => assert.equal(await list.count(), 0));
    assert.equal(await field.getAttribute("aria-activedescendant"), null);
    assert.equal(await field.inputValue(), labelOf(target));
  });

  test("ArrowDown on the toggle opens the list with the first option active, and a press outside closes it", async () => {
    const current = (await hive.state()).selectedFolder;
    await toggle.focus();
    await toggle.press("ArrowDown");
    await list.waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    const first = (await workspaceItems())[0];
    assert.equal(first?.active, true);
    assert.equal(await activeTitle(), first?.title);

    await pressOutside();
    assert.equal(await field.getAttribute("aria-activedescendant"), null);
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    assert.equal((await hive.state()).selectedFolder, current);
  });

  test("Escape closes the list and keeps the typed text, and a second Escape drops the text", async () => {
    const current = (await hive.state()).selectedFolder;
    const typed = "~/not-a-folder-31";
    await field.click();
    await field.fill(typed);
    await field.press("ArrowDown");
    await list.waitFor();

    await field.press("Escape");
    await eventually(async () => assert.equal(await list.count(), 0));
    assert.equal(await field.getAttribute("aria-expanded"), "false");
    assert.equal(await field.inputValue(), typed);

    await field.press("Escape");
    await eventually(async () =>
      assert.equal(await field.inputValue(), labelOf(current)),
    );
    assert.equal((await hive.state()).selectedFolder, current);
  });

  test("Enter without an active option opens the typed path, also while the list is open", async () => {
    await openList();
    await field.click();
    await field.fill(folders.epsilon);
    assert.equal(await field.getAttribute("aria-activedescendant"), null);
    assert.equal(await list.count(), 1);
    await field.press("Enter");

    await eventually(async () =>
      assert.equal((await hive.state()).selectedFolder, folders.epsilon),
    );
    assert.equal(await field.getAttribute("aria-invalid"), "false");
    assert.equal(await field.inputValue(), labelOf(folders.epsilon));
    await eventually(async () => assert.equal(await list.count(), 0));
  });

  test("a path that is not a folder is marked and keeps the list open", async () => {
    await openList();
    await field.click();
    await field.fill(join(hive.fixture.home, "no-such-folder"));
    await field.press("Enter");

    await eventually(async () =>
      assert.equal(await field.getAttribute("aria-invalid"), "true"),
    );
    assert.equal(await list.count(), 1);
    assert.equal((await hive.state()).selectedFolder, folders.epsilon);
    await pressOutside();
  });

  test("the arrow button closes an open list", async () => {
    await openList();
    await toggle.click();

    await eventually(async () => assert.equal(await list.count(), 0));
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  });

  test("the list closes when the keyboard focus leaves the row", async () => {
    await openList();
    await toggle.focus();
    await page.keyboard.press("Tab");

    await eventually(async () => assert.equal(await list.count(), 0));
  });

  test("Enter on the picker item, reached with the keys, opens the folder that the picker gives", async () => {
    await stubPicker({ canceled: false, filePaths: [folders.gamma] });
    await field.click();
    await field.press("ArrowDown");
    await list.waitFor();
    const shown = await items();
    for (let step = 1; step < shown.length; step += 1) {
      await field.press("ArrowDown");
    }
    const last = (await items()).at(-1);
    assert.equal(last?.text, PICK_TEXT);
    assert.equal(last?.active, true);
    await field.press("Enter");

    await eventually(async () =>
      assert.equal((await hive.state()).selectedFolder, folders.gamma),
    );
    assert.equal(await pickerCalls(), 1);
    await eventually(async () => assert.equal(await list.count(), 0));
  });
});
