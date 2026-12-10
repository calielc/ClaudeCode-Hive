import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { eventually, type Hive, launchHive, workspaceFolder } from "./app";

describe("keep a temporary session", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
  });
  after(async () => {
    await hive.close();
  });

  test("Keep this session turns a temporary tab into a normal one and removes its mark", async () => {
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

    await page.locator(".card").first().click({ button: "right" });
    await page.getByRole("button", { name: "Keep this session" }).click();
    await eventually(async () =>
      assert.equal(await page.locator(".tab.temporary").count(), 0),
    );
    assert.equal(existsSync(mark), false);

    // The menu now offers the other direction.
    await page.locator(".card").first().click({ button: "right" });
    await page.getByRole("button", { name: "Make temporary…" }).waitFor();
  });
});
