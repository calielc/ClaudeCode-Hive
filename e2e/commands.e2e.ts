import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { card, eventually, type Hive, launchHive, row, tab } from "./app";
import { IDS } from "./fixture";

const script = join(process.cwd(), "e2e", "fake-claude.cjs").replace(
  /\\/g,
  "/",
);

describe("the Claude commands menu", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive({
      env: { HIVE_PTY_COMMAND: `node ${script} raw` },
    });
    await row(hive.page, "Fix login flow").click();
    await card(hive.page, "Fix login flow").waitFor();
    await eventually(async () =>
      assert.match(await hive.terminalText(IDS.login), /HIVE-E2E-READY/),
    );
  });
  after(async () => {
    await hive.close();
  });

  const item = (text: string) =>
    hive.page.locator(".menu-item", { hasText: text });

  test("Rename on a tab types /rename into the session", async () => {
    await tab(hive.page, "Fix login flow").click({ button: "right" });
    await item("Claude commands").click();
    await item("Rename…").click();
    await hive.page.getByLabel("Session name").fill("New name");
    await hive.page.getByLabel("Session name").press("Enter");

    await eventually(async () =>
      assert.match(
        (await hive.terminalText(IDS.login)).replace(/\s+/g, ""),
        /\/renameNewname\\r/,
      ),
    );
  });

  test("a model in the menu types /model with its name", async () => {
    await tab(hive.page, "Fix login flow").click({ button: "right" });
    await item("Claude commands").click();
    await item("Model").click();
    await item("Opus").click();

    await eventually(async () =>
      assert.match(
        (await hive.terminalText(IDS.login)).replace(/\s+/g, ""),
        /\/modelopus\\r/,
      ),
    );
  });

  test("Rename on a closed session changes its name in the list", async () => {
    await row(hive.page, "Write release notes").click({ button: "right" });
    await item("Claude commands").click();
    assert.equal(await item("Compact conversation").count(), 0);
    await item("Rename…").click();
    await hive.page.getByLabel("Session name").fill("Better notes");
    await hive.page.getByLabel("Session name").press("Enter");

    await row(hive.page, "Better notes").waitFor();
  });
});
