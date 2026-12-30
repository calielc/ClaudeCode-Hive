import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { card, eventually, type Hive, launchHive, row, tab } from "./app";
import { IDS } from "./fixture";

const script = join(process.cwd(), "e2e", "fake-claude.cjs").replace(
  /\\/g,
  "/",
);
// The fake command prints its arguments, so a test sees the id and the parent that Hive puts into the command.
// The argument "raw" gives each key at once, like the real prompt.
const COMMAND = `node ${script} raw id={id} parent={parent}`;
const modifier = process.platform === "darwin" ? "Meta" : "Control";

// The line that the fake prints for each input. Enter shows as a carriage return, and Ctrl+U shows as \u0015.
const ENTER = /\\r"/;
const CLEAR_LINE = /\\u0015/;

describe("the /branch command", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive({ env: { HIVE_PTY_COMMAND: COMMAND } });
    await row(hive.page, "Fix login flow").click();
    await card(hive.page, "Fix login flow").waitFor();
    await eventually(async () =>
      assert.match(await hive.terminalText(IDS.login), /HIVE-E2E-READY/),
    );
    await hive.page.locator(".pane .terminal-container").click();
  });
  after(async () => {
    await hive.close();
  });

  /** The id of the newest tab, which is the one that a branch just opened. */
  async function newestTab(): Promise<string> {
    const { tabs } = await hive.state();
    const last = tabs[tabs.length - 1];
    assert.ok(last, "a tab exists");
    return last.id;
  }

  test("typing /branch and Enter opens a second tab and keeps the first one", async () => {
    const { page } = hive;
    await page.keyboard.type("/branch");
    await page.keyboard.press("Enter");

    await tab(page, "Branch of Fix login flow").waitFor();
    await card(page, "Branch of Fix login flow").waitFor();
    // Both are listed and open.
    await tab(page, "Fix login flow").first().waitFor();
    const state = await hive.state();
    assert.equal(state.tabs.length, 2);
    assert.ok(state.tabs.some((item) => item.id === IDS.login));
    const branchId = await newestTab();
    assert.notEqual(branchId, IDS.login);
    assert.equal(state.selectedTabId, branchId);

    // The new process resumes the parent under the new id.
    // A narrow terminal wraps the line, so the check ignores the white space.
    await eventually(async () =>
      assert.match(
        (await hive.terminalText(branchId)).replace(/\s+/g, ""),
        new RegExp(`args:rawid=${branchId}parent=${IDS.login}`),
      ),
    );
    // The original process got a Ctrl+U and no Enter, so it did not run the command.
    await eventually(async () =>
      assert.match(await hive.terminalText(IDS.login), CLEAR_LINE),
    );
    assert.doesNotMatch(await hive.terminalText(IDS.login), ENTER);
    assert.match(await hive.terminalText(IDS.login), /HIVE-E2E-READY/);
  });

  test("a name after /branch gives the title of the new tab", async () => {
    const { page } = hive;
    await tab(page, "Fix login flow").first().click();
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.login),
    );
    await page.locator(".pane .terminal-container").click();
    await page.keyboard.type("/branch try redis");
    await page.keyboard.press("Enter");

    await tab(page, "try redis").waitFor();
    assert.equal((await hive.state()).tabs.length, 3);
  });

  test("the right-click menu has a Branch session item", async () => {
    const { page } = hive;
    await tab(page, "Fix login flow").first().click({ button: "right" });
    await page.locator(".menu-item", { hasText: "Claude commands" }).click();
    await page.locator(".menu-item", { hasText: "Branch session" }).click();

    await eventually(async () =>
      assert.equal((await hive.state()).tabs.length, 4),
    );
    await tab(page, "Branch of Fix login flow").nth(1).waitFor();
  });

  test("a line that the keys do not explain goes to Claude Code as typed", async () => {
    const { page } = hive;
    await tab(page, "Fix login flow").first().click();
    await eventually(async () =>
      assert.equal((await hive.state()).selectedTabId, IDS.login),
    );
    await page.locator(".pane .terminal-container").click();
    const earlier = await hive.terminalText(IDS.login);
    const enters = (earlier.match(/\\r"/g) ?? []).length;

    // The arrow key makes the line uncertain, so Enter is not a command.
    await page.keyboard.press("ArrowUp");
    await page.keyboard.type("/branch");
    await page.keyboard.press("Enter");

    await eventually(async () =>
      assert.equal(
        ((await hive.terminalText(IDS.login)).match(/\\r"/g) ?? []).length,
        enters + 1,
      ),
    );
    assert.equal((await hive.state()).tabs.length, 4);
  });

  test("a new session without a transcript goes to Claude Code as typed", async () => {
    const { page } = hive;
    await page.keyboard.press(`${modifier}+N`);
    await eventually(async () =>
      assert.equal((await hive.state()).tabs.length, 5),
    );
    const id = await newestTab();
    await eventually(async () =>
      assert.match(await hive.terminalText(id), /HIVE-E2E-READY/),
    );
    await page.locator(".pane .terminal-container").click();
    await page.keyboard.type("/branch");
    await page.keyboard.press("Enter");

    await eventually(async () =>
      assert.match(await hive.terminalText(id), ENTER),
    );
    assert.equal((await hive.state()).tabs.length, 5);
    assert.doesNotMatch(await hive.terminalText(id), CLEAR_LINE);
  });
});
