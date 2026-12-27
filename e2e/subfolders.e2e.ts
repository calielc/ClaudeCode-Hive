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

describe("the sessions of sub folders", () => {
  let hive: Hive;
  let shop: string;
  let takenFile: string;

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
    // The test run is a live process, so its number in the lock file stands for another Hive.
    const other = workspaceFolder(fixture, shop);
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "lock"), JSON.stringify({ pid: process.pid }));
    writeFileSync(
      join(other, "tabs.json"),
      JSON.stringify({ tabs: [{ id: TAKEN, folder: shop, title: "Taken" }] }),
    );
    hive = await launchHive({ fixture });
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
    await app.evaluate(({ dialog }) => {
      const seen = globalThis as unknown as { messages: string[] };
      seen.messages = [];
      dialog.showMessageBox = ((...args: unknown[]) => {
        const options = args.at(-1) as { message: string };
        seen.messages.push(options.message);
        return Promise.resolve({ response: 0, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    });
    const messages = () =>
      app.evaluate(
        () => (globalThis as unknown as { messages: string[] }).messages,
      );
    const refusal = "This session is open in another Hive";
    await row(page, "Taken session").click();
    await eventually(async () => assert.deepEqual(await messages(), [refusal]));
    assert.equal((await hive.state()).tabs.length, 0);

    // The fake dialog answers "Delete", so only the refusal keeps the transcript.
    await row(page, "Taken session").click({ button: "right" });
    await page.getByText("Delete session…").click();
    await eventually(async () =>
      assert.deepEqual(await messages(), [refusal, refusal]),
    );
    assert.ok(existsSync(takenFile));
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
});
