import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { eventually, type Hive, launchHive, workspaceFolder } from "./app";

describe("change the kind of a session", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
  });
  after(async () => {
    await hive.close();
  });

  test("Keep this session and Make temporary change the tab and its mark without a question", async () => {
    const { page } = hive;
    await page.evaluate("window.__hive.newTemporarySession()");
    const tab = page.locator(".tab.temporary");
    await tab.waitFor();
    const id = await page.evaluate(
      "window.__hive.getState().tabs.find((tab) => tab.temporary).id",
    );
    const mark = join(
      workspaceFolder(hive.fixture, hive.fixture.home),
      "temporary",
      `${id}.json`,
    );
    await eventually(async () => assert.equal(existsSync(mark), true));

    await hive.openMenu(() =>
      page.locator(".card").first().click({ button: "right" }),
    );
    await hive.pickMenu("Keep this session");
    await eventually(async () =>
      assert.equal(await page.locator(".tab.temporary").count(), 0),
    );
    assert.equal(existsSync(mark), false);

    // The other direction: a dialog would block here, so the test counts the dialogs and cancels them.
    await hive.app.evaluate(({ dialog }) => {
      const state = globalThis as { dialogs?: number };
      state.dialogs = 0;
      dialog.showMessageBox = (() => {
        state.dialogs = (state.dialogs ?? 0) + 1;
        return Promise.resolve({ response: 1, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    });
    await hive.openMenu(() =>
      page.locator(".card").first().click({ button: "right" }),
    );
    await hive.pickMenu("Make temporary");
    await page.locator(".tab.temporary").waitFor();
    assert.equal(existsSync(mark), true);
    assert.equal(
      await hive.app.evaluate(
        () => (globalThis as { dialogs?: number }).dialogs,
      ),
      0,
    );
  });
});
