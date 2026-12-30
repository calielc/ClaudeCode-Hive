import assert from "node:assert/strict";
import { test } from "node:test";
import { type ScreenBuffer, showsEmptyPrompt } from "./prompt-screen.ts";

const RULE = "─".repeat(40);

/** A screen with these lines. The text after a "~" is dim. The "~" itself does not show. */
function screen(
  lines: string[],
  cursorX: number,
  cursorY: number,
): ScreenBuffer {
  return {
    // Some lines have scrolled away, so the rows of the screen do not start at 0.
    baseY: 5,
    cursorX,
    cursorY,
    getLine: (y) => {
      const source = lines[y - 5];
      if (source === undefined) {
        return undefined;
      }
      const dimFrom = source.includes("~") ? source.indexOf("~") : 999;
      const text = source.replace("~", "").padEnd(60);
      return {
        length: 60,
        getCell: (x) => ({
          getChars: () => text[x] ?? "",
          isDim: () => (x >= dimFrom ? 1 : 0),
        }),
        translateToString: () => text.trimEnd(),
      };
    },
  };
}

test("an empty prompt is empty, also with a dim hint", () => {
  assert.equal(showsEmptyPrompt(screen(["", RULE, "❯", RULE], 2, 2)), true);
  assert.equal(
    showsEmptyPrompt(screen([RULE, '❯ ~Try "fix it"', RULE], 2, 1)),
    true,
  );
});

test("a typed text is not empty, wherever the cursor is", () => {
  assert.equal(showsEmptyPrompt(screen([RULE, "❯ hi", RULE], 4, 1)), false);
  assert.equal(showsEmptyPrompt(screen([RULE, "❯ hi", RULE], 2, 1)), false);
});

test("a prompt with a second line is not empty", () => {
  assert.equal(
    showsEmptyPrompt(screen([RULE, "❯", "  more", RULE], 2, 1)),
    false,
  );
});

test("a panel, a list with the same mark and an unknown screen prove nothing", () => {
  assert.equal(showsEmptyPrompt(screen(["Usage", "", "50%"], 2, 1)), false);
  assert.equal(
    showsEmptyPrompt(screen(["Switch model?", "❯ 1. Yes", "  2. No"], 2, 1)),
    false,
  );
  assert.equal(showsEmptyPrompt(screen([], 0, 0)), false);
});
