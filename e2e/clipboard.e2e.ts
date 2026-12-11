import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eventually, type Hive, launchHive, row, tab } from "./app";
import { IDS } from "./fixture";

type Seam = {
  pointOf(id: string, needle: string): { x: number; y: number } | null;
};

describe("copy and paste in a terminal", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
    await row(hive.page, "Fix login flow").click();
    await tab(hive.page, "Fix login flow").waitFor();
    await eventually(async () =>
      assert.match(await hive.terminalText(IDS.login), /HIVE-E2E-READY/),
    );
  });
  after(async () => {
    await hive.close();
  });

  const readClipboard = (): Promise<string> =>
    hive.app.evaluate(({ clipboard }) => clipboard.readText());

  test("Ctrl+C puts the selected text on the system clipboard", async () => {
    const { page, app } = hive;
    await app.evaluate(({ clipboard }) => clipboard.writeText("BEFORE"));
    const point = await page.evaluate(
      (id) =>
        (window as unknown as { __hive: Seam }).__hive.pointOf(
          id,
          "HIVE-E2E-READY",
        ),
      IDS.login,
    );
    assert.ok(point, "the ready text is on the screen");
    await page.mouse.dblclick(point.x, point.y);
    await page.keyboard.press("Control+C");
    await eventually(async () =>
      assert.notEqual(await readClipboard(), "BEFORE"),
    );
    assert.match(await readClipboard(), /HIVE|E2E|READY/);
  });

  test("Ctrl+V pastes the clipboard text into the terminal", async () => {
    const { page, app } = hive;
    await app.evaluate(({ clipboard }) =>
      clipboard.writeText("pasted-text-123"),
    );
    await page.keyboard.press("Control+V");
    await eventually(async () =>
      assert.match(await hive.terminalText(IDS.login), /pasted-text-123/),
    );
  });
});
