import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type BranchRequest,
  emptyLine,
  feed,
  type LineState,
  parseBranchLine,
} from "./branch-command.ts";

/** Types the keys one by one, like a terminal does. Gives back the last state and the branch that the Enter started. */
function type(
  keys: string[],
  from: LineState = emptyLine(),
): { state: LineState; branch?: BranchRequest; forward: string } {
  let state = from;
  let branch: BranchRequest | undefined;
  let forward = "";
  for (const key of keys) {
    const result = feed(state, key);
    state = result.state;
    forward += result.forward;
    branch = result.branch ?? branch;
  }
  return { state, branch, forward };
}

const chars = (text: string): string[] => [...text];

describe("the /branch line", () => {
  test("the bare command and the command with a name match", () => {
    assert.deepEqual(parseBranchLine("/branch"), { name: "" });
    assert.deepEqual(parseBranchLine("/branch try redis"), {
      name: "try redis",
    });
    assert.deepEqual(parseBranchLine("  /branch   spaced name  "), {
      name: "spaced name",
    });
  });

  test("another line does not match, and the match is case sensitive", () => {
    for (const line of [
      "",
      "/Branch",
      "/BRANCH x",
      "/branches",
      "/branchx",
      "branch",
      "say /branch",
      "/branch\nmore",
    ]) {
      assert.equal(parseBranchLine(line), undefined, line);
    }
  });

  test("a long name is cut", () => {
    assert.equal(
      parseBranchLine(`/branch ${"a".repeat(300)}`)?.name.length,
      100,
    );
  });
});

describe("following the keys", () => {
  test("typing the command and Enter starts a branch and holds back the Enter", () => {
    const result = type([...chars("/branch"), "\r"]);
    assert.deepEqual(result.branch, { name: "" });
    assert.equal(result.forward, "/branch");
    assert.equal(result.state.text, "");
  });

  test("the name after the command goes into the request", () => {
    const result = type([...chars("/branch try redis"), "\r"]);
    assert.deepEqual(result.branch, { name: "try redis" });
  });

  test("a backspace removes the last character", () => {
    const result = type([...chars("/branchx"), "\x7f", "\r"]);
    assert.deepEqual(result.branch, { name: "" });
  });

  test("Ctrl+U clears the line, so an earlier text does not count", () => {
    const result = type([...chars("hello"), "\x15", ...chars("/branch"), "\r"]);
    assert.deepEqual(result.branch, { name: "" });
    assert.equal(type([...chars("/branch"), "\x15", "\r"]).branch, undefined);
  });

  test("Ctrl+C clears the line", () => {
    assert.equal(type([...chars("/branch"), "\x03", "\r"]).branch, undefined);
  });

  test("another line is not a branch, and the next line starts clean", () => {
    const result = type([...chars("hello"), "\r", ...chars("/branch"), "\r"]);
    assert.deepEqual(result.branch, { name: "" });
    assert.equal(type([...chars("/bran"), "\r"]).branch, undefined);
  });

  test("a line that is not complete does not forward less than what was typed", () => {
    const result = feed(emptyLine(), "a");
    assert.equal(result.forward, "a");
    assert.equal(result.branch, undefined);
  });

  test("an arrow key makes the line uncertain until the next Enter", () => {
    const first = type([...chars("/branch"), "\x1b[A", "\r"]);
    assert.equal(first.branch, undefined);
    assert.equal(first.state.uncertain, false);
    assert.equal(first.state.mode, "text");
    const second = type([...chars("/branch"), "\r"], first.state);
    assert.deepEqual(second.branch, { name: "" });
  });

  test("a history recall (Up, then Enter) does not branch", () => {
    assert.equal(type(["\x1b[A", "\r"]).branch, undefined);
    assert.equal(type(["\x1bOA", "\r"]).branch, undefined);
  });

  test("an escape sequence that comes in two writes still ends cleanly", () => {
    const result = type(["\x1b[", "1;5", "D", ...chars("/branch")]);
    assert.equal(result.state.uncertain, true);
    assert.equal(result.state.mode, "text");
    assert.equal(type(["\r"], result.state).branch, undefined);
  });

  test("a focus report does not change the line", () => {
    const result = type([...chars("/branch"), "\x1b[I", "\x1b[O", "\r"]);
    assert.deepEqual(result.branch, { name: "" });
    assert.equal(
      type([...chars("/bra"), "\x1b[I", ...chars("nch"), "\r"]).branch?.name,
      "",
    );
  });

  test("mouse reports do not change the line", () => {
    // Claude Code turns on the mouse, so each move of the pointer sends a report like these.
    const move = "\x1b[<35;57;28M";
    const click = "\x1b[<0;10;5M";
    const release = "\x1b[<0;10;5m";
    const result = type([
      move,
      ...chars("/br"),
      move,
      click,
      release,
      ...chars("anch"),
      move,
      "\r",
    ]);
    assert.deepEqual(result.branch, { name: "" });
    assert.equal(
      type([...chars("/branch my name"), move, "\r"]).branch?.name,
      "my name",
    );
  });

  test("answers of the terminal do not change the line", () => {
    const answers = [
      "\x1b[?1;2c", // device attributes
      "\x1b[>0;276;0c", // secondary device attributes
      "\x1b[24;80R", // cursor position
      "\x1b]11;rgb:1a1b/1b26/2626\x1b\\", // background color, ends with ESC \
      "\x1b]10;rgb:c0c0/caca/f5f5\x07", // foreground color, ends with Bell
      "\x1bP>|xterm.js(6.0)\x1b\\", // terminal name
    ];
    for (const answer of answers) {
      const result = type([...chars("/bra"), answer, ...chars("nch"), "\r"]);
      assert.deepEqual(result.branch, { name: "" }, answer);
    }
  });

  test("Alt+P and Alt+] do not start a string that never ends", () => {
    for (const key of ["\x1bP", "\x1b]", "\x1b_", "\x1b^"]) {
      const result = type([...chars("/branch"), key, "\r"]);
      assert.equal(result.branch, undefined, key);
      assert.equal(result.state.mode, "text", key);
      // The next Enter cleared the doubt, so the next line can branch.
      assert.equal(result.state.uncertain, false, key);
      assert.deepEqual(
        type([...chars("/branch"), "\r"], result.state).branch,
        { name: "" },
        key,
      );
    }
  });

  test("an arrow key still makes the line uncertain after a mouse report", () => {
    const result = type([...chars("/branch"), "\x1b[<35;1;1M", "\x1b[A", "\r"]);
    assert.equal(result.branch, undefined);
  });

  test("an Escape key that ends a write makes the line uncertain", () => {
    const result = type([...chars("/branch"), "\x1b", "\r"]);
    assert.equal(result.branch, undefined);
    assert.equal(result.state.mode, "text");
    assert.equal(result.state.uncertain, false);
  });

  test("the Tab key makes the line uncertain", () => {
    assert.equal(
      type([...chars("/bra"), "\t", ...chars("nch"), "\r"]).branch,
      undefined,
    );
  });

  test("other control keys that move the cursor make the line uncertain", () => {
    assert.equal(type([...chars("/branch"), "\x01", "\r"]).branch, undefined);
    assert.equal(type([...chars("/branch"), "\x0b", "\r"]).branch, undefined);
  });

  test("a write with several characters is a paste", () => {
    assert.equal(feed(emptyLine(), "/branch").state.uncertain, true);
    assert.equal(feed(emptyLine(), "/branch\r").branch, undefined);
    assert.equal(type(["/branch", "\r"]).branch, undefined);
  });

  test("a bracketed paste is skipped, also its line breaks", () => {
    const pasted = type(["\x1b[200~", "line one\rline two", "\x1b[201~"]);
    assert.equal(pasted.state.uncertain, true);
    assert.equal(pasted.state.mode, "text");
    assert.equal(pasted.state.text, "");
    const single = feed(emptyLine(), "\x1b[200~/branch\x1b[201~");
    assert.equal(single.state.uncertain, true);
    assert.equal(type(["\r"], single.state).branch, undefined);
  });

  test("a bracketed paste with a line break inside does not clear the doubt", () => {
    const state = feed(emptyLine(), "\x1b[200~a\rb").state;
    assert.equal(state.mode, "paste");
    assert.equal(feed(state, "\r").state.mode, "paste");
  });

  test("Escape with Enter adds a line to the prompt, so the prompt holds more than the last line", () => {
    const result = type([
      ...chars("hello"),
      "\x1b\r",
      ...chars("/branch"),
      "\r",
    ]);
    assert.equal(result.branch, undefined);
  });

  test("on Windows a backslash with Enter adds a line, so the next line does not branch", () => {
    const result = type([...chars("hello\\"), "\r", ...chars("/branch"), "\r"]);
    assert.equal(result.branch, undefined);
    // The Enter that follows ends the prompt, so the next prompt is clean.
    assert.equal(result.state.uncertain, false);
    assert.deepEqual(type([...chars("/branch"), "\r"], result.state).branch, {
      name: "",
    });
  });

  test("a line feed is a new line in the prompt, so it makes the line uncertain", () => {
    assert.equal(
      type([...chars("a"), "\n", ...chars("/branch"), "\r"]).branch,
      undefined,
    );
  });

  test("a character outside the basic plane counts as one key", () => {
    const result = type([...chars("/branch \u{1F600}x"), "\x7f", "\r"]);
    assert.deepEqual(result.branch, { name: "\u{1F600}" });
  });

  test("a backspace on an empty line does nothing", () => {
    const result = type(["\x7f", ...chars("/branch"), "\r"]);
    assert.deepEqual(result.branch, { name: "" });
  });

  test("the keys before the Enter are forwarded when both come in one write", () => {
    const ready = type(chars("/branchx")).state;
    const done = feed(ready, "\x7f\r");
    assert.deepEqual(done.branch, { name: "" });
    assert.equal(done.forward, "\x7f");
  });
});
