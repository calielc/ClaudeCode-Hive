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

  const openTabMenu = () =>
    hive.openMenu(() =>
      tab(hive.page, "Fix login flow").click({ button: "right" }),
    );
  test("Rename on a tab types /rename into the session", async () => {
    await openTabMenu();
    await hive.pickMenu("Claude commands", "Rename…");
    const field = hive.page.getByLabel("Session name");
    // The field starts with the current name, and typing replaces it.
    assert.equal(await field.inputValue(), "Fix login flow");
    await field.fill("New name");
    await field.press("Enter");
    await field.waitFor({ state: "detached" });

    await eventually(async () =>
      assert.match(
        (await hive.terminalText(IDS.login)).replace(/\s+/g, ""),
        /\/renameNewname\\r/,
      ),
    );
  });

  test("Escape closes the dialog without a new name", async () => {
    await openTabMenu();
    await hive.pickMenu("Claude commands", "Rename…");
    const field = hive.page.getByLabel("Session name");
    await field.fill("Not this one");
    await field.press("Escape");
    await field.waitFor({ state: "detached" });
    assert.doesNotMatch(
      (await hive.terminalText(IDS.login)).replace(/\s+/g, ""),
      /Notthisone/,
    );
  });

  test("a model in the menu types /model with its name", async () => {
    await openTabMenu();
    await hive.pickMenu("Claude commands", "Model", "Opus");

    await eventually(async () =>
      assert.match(
        (await hive.terminalText(IDS.login)).replace(/\s+/g, ""),
        /\/modelopus\\r/,
      ),
    );
  });

  test("Rename on a closed session changes its name in the list", async () => {
    const labels = await hive.openMenu(() =>
      row(hive.page, "Write release notes").click({ button: "right" }),
    );
    assert.ok(!labels.includes("Claude commands"));
    await hive.pickMenu("Rename…");
    await hive.page.getByLabel("Session name").fill("Better notes");
    await hive.page.getByLabel("Session name").press("Enter");

    await row(hive.page, "Better notes").waitFor();
  });
});

describe("the Claude commands menu with the prompt of Claude Code on the screen", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive({
      env: { HIVE_PTY_COMMAND: `node ${script} raw prompt` },
    });
    await row(hive.page, "Fix login flow").click();
    await eventually(async () =>
      assert.match(await hive.terminalText(IDS.login), /❯/),
    );
    await hive.app.evaluate(({ dialog }) => {
      const seam = globalThis as unknown as { asked: number };
      seam.asked = 0;
      dialog.showMessageBox = (() => {
        seam.asked += 1;
        return Promise.resolve({ response: 0, checkboxChecked: false });
      }) as typeof dialog.showMessageBox;
    });
  });
  after(async () => {
    await hive.close();
  });

  const run = async (...path: string[]) => {
    await hive.openMenu(() =>
      tab(hive.page, "Fix login flow").click({ button: "right" }),
    );
    await hive.pickMenu("Claude commands", ...path);
  };
  const shows = (pattern: RegExp) =>
    eventually(async () =>
      assert.match(
        (await hive.terminalText(IDS.login)).replace(/\s+/g, ""),
        pattern,
      ),
    );
  const asked = () =>
    hive.app.evaluate(() => (globalThis as unknown as { asked: number }).asked);

  test("a command runs right after a model change and after Escape", async () => {
    await run("Model", "Opus");
    await shows(/\/modelopus\\r/);
    await run("Model", "Haiku");
    await shows(/\/modelhaiku\\r/);

    await hive.page.locator(".pane .terminal-container").click();
    await hive.page.keyboard.press("Escape");
    await shows(/u001b"/);
    await run("Recap");
    await shows(/\/recap\\r/);
    assert.equal(await asked(), 0);
  });

  test("a text in the prompt still stops the command", async () => {
    await hive.page.locator(".pane .terminal-container").click();
    await hive.page.keyboard.press("x");
    await shows(/❯x/);
    await run("Show context use");
    await eventually(async () => assert.equal(await asked(), 1));
    assert.doesNotMatch(await hive.terminalText(IDS.login), /\/context/);
  });
});
