import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import {
  card,
  eventually,
  type Hive,
  launchHive,
  row,
  tab,
  workspaceFolder,
} from "./app";
import { createFixture, folderName, writeSession } from "./fixture";

const SHOP = "55555555-5555-4555-8555-555555555555";
const TAKEN = "66666666-6666-4666-8666-666666666666";
const CLEARED = "77777777-7777-4777-8777-777777777777";
const OLD_CART = "88888888-8888-4888-8888-888888888888";
const LATER = "99999999-9999-4999-8999-999999999999";

describe("the sessions of sub folders", () => {
  let hive: Hive;
  let shop: string;
  let takenFile: string;
  let oldCartFile: string;

  before(async () => {
    const fixture = createFixture();
    shop = join(fixture.home, "work", "shop");
    mkdirSync(shop, { recursive: true });
    const below = {
      ...fixture,
      home: shop,
      projectDirectory: join(
        dirname(fixture.projectDirectory),
        folderName(shop),
      ),
    };
    mkdirSync(below.projectDirectory);
    takenFile = join(below.projectDirectory, `${TAKEN}.jsonl`);
    const common = {
      branch: "main",
      model: "claude-opus-5-5",
      prompt: "Add a cart",
    };
    writeSession(below, {
      ...common,
      id: SHOP,
      title: "Shop cart",
      note: "The marker maple-cart-4410 is in this conversation only.",
    });
    writeSession(below, { ...common, id: TAKEN, title: "Taken session" });
    writeSession(below, { ...common, id: CLEARED, title: "After the clear" });
    writeSession(below, { ...common, id: OLD_CART, title: "Old cart" });
    writeSession(below, { ...common, id: LATER, title: "Later order" });
    oldCartFile = join(below.projectDirectory, `${OLD_CART}.jsonl`);
    // The process of the taken tab moved to a new session with /clear.
    const processes = join(fixture.home, ".claude", "sessions");
    mkdirSync(processes, { recursive: true });
    writeFileSync(
      join(processes, `${process.pid}.json`),
      JSON.stringify({
        pid: process.pid,
        sessionId: CLEARED,
        formerNames: [{ sessionId: TAKEN }],
      }),
    );
    // The test run is a live process, so its number in the lock file stands for another Hive.
    const other = workspaceFolder(fixture, shop);
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "lock"), JSON.stringify({ pid: process.pid }));
    writeFileSync(
      join(other, "tabs.json"),
      JSON.stringify({ tabs: [{ id: TAKEN, folder: shop, title: "Taken" }] }),
    );
    hive = await launchHive({ fixture });
    // The first button answers each dialog, and "Delete" is the first one.
    await hive.app.evaluate(({ dialog }) => {
      const seen = globalThis as unknown as { messages: string[] };
      seen.messages = [];
      dialog.showMessageBox = ((...args: unknown[]) => {
        const options = args.at(-1) as { message: string };
        seen.messages.push(options.message);
        return Promise.resolve({ response: 0, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    });
  });
  after(async () => {
    await hive.close();
  });

  test("show with their path after a click on the checkbox", async () => {
    const { page } = hive;
    await row(page, "Write release notes").waitFor();
    assert.equal(await row(page, "Shop cart").count(), 0);
    await page.getByLabel("Include subfolders").check();
    await row(page, "Shop cart").waitFor();
    assert.equal(
      await row(page, "Shop cart").locator(".subfolder").textContent(),
      join("work", "shop"),
    );
    assert.equal(
      await row(page, "Write release notes").locator(".subfolder").count(),
      0,
    );
  });

  test("are found by the text of the conversation", async () => {
    const { page } = hive;
    const search = page.getByPlaceholder("Search sessions");
    await search.fill("maple-cart-4410");
    await row(page, "Shop cart")
      .getByText("found in the conversation")
      .waitFor();
    await search.fill("");
  });

  test("do not open or go away when another Hive has them open", async () => {
    const { app, page } = hive;
    const messages = () =>
      app.evaluate(
        () => (globalThis as unknown as { messages: string[] }).messages,
      );
    const refusal = "This session is open in another Hive";
    await row(page, "Taken session").click();
    await eventually(async () => assert.deepEqual(await messages(), [refusal]));
    assert.equal((await hive.state()).tabs.length, 0);

    // Only the refusal keeps the transcript, because the fake dialog answers "Delete".
    await hive.openMenu(() =>
      row(page, "Taken session").click({ button: "right" }),
    );
    await hive.pickMenu("Delete session…");
    await eventually(async () =>
      assert.deepEqual(await messages(), [refusal, refusal]),
    );
    assert.ok(existsSync(takenFile));

    await row(page, "After the clear").click();
    await eventually(async () =>
      assert.deepEqual(await messages(), [refusal, refusal, refusal]),
    );
    assert.equal((await hive.state()).tabs.length, 0);
  });

  test("go away from their own folder with Delete", async () => {
    const { page } = hive;
    await hive.openMenu(() => row(page, "Old cart").click({ button: "right" }));
    await hive.pickMenu("Delete session…");
    await eventually(async () => {
      assert.equal(existsSync(oldCartFile), false);
      assert.equal(await row(page, "Old cart").count(), 0);
    });
  });

  test("open in their own folder", async () => {
    const { page } = hive;
    await row(page, "Shop cart").click();
    await tab(page, "Shop cart").waitFor();
    const tabs = (await hive.state()).tabs as { id: string; folder?: string }[];
    assert.deepEqual(
      tabs.map((item) => [item.id, item.folder]),
      [[SHOP, shop]],
    );
    await card(page, "Shop cart").locator(".subfolder").waitFor();
  });

  test("leave the list when the checkbox is off, but an open one keeps its tab", async () => {
    const { page } = hive;
    await page.getByLabel("Include subfolders").uncheck();
    await eventually(async () =>
      assert.equal(await row(page, "Taken session").count(), 0),
    );
    await tab(page, "Shop cart").waitFor();
  });

  test("open from a reminder in the workspace where it was set, also when they are not on the list", async () => {
    const { page } = hive;
    const workspace = (await hive.state()).selectedFolder;
    await page.getByLabel("Include subfolders").check();
    await row(page, "Later order").waitFor();
    await page.evaluate(
      `window.__hive.setReminder("${LATER}", Date.now() - 1)`,
    );
    // Another Hive owns the folder of the session, but the reminder was set here. So it fires here.
    const toast = page.locator(".toast", { hasText: "Later order" });
    await toast.getByRole("button", { name: "Snooze 30 min" }).click();
    await eventually(async () => {
      const [reminder] = (await hive.state()).reminders;
      assert.equal(reminder?.folder, shop);
      assert.equal(reminder?.workspace, workspace);
      assert.equal(reminder?.firedAt, undefined);
    });
    await page.getByLabel("Include subfolders").uncheck();
    await eventually(async () =>
      assert.equal(await row(page, "Later order").count(), 0),
    );
    await page.evaluate(
      "window.__hive.openReminder(window.__hive.getState().reminders[0])",
    );
    await tab(page, "Later order").waitFor();
    const state = await hive.state();
    assert.equal(state.selectedFolder, workspace);
    assert.equal(state.workspaceBlocked, null);
    assert.equal(state.reminders.length, 0);
  });
});
