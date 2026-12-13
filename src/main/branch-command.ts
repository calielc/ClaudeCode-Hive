/**
 * Finds the `/branch` command in what the user types into a terminal. The main process cannot read the screen of
 * Claude Code, so it follows the keys. It keeps a copy of the input line. If anything makes the copy doubtful, such as an
 * arrow key, the Tab key or a paste, it stops matching until the next Enter. Then Claude Code gets the line as typed.
 */

export interface LineState {
  /** The text of the input line, as far as the keys tell. */
  text: string;
  /** True if the keys cannot tell what the line holds. The next Enter clears this. */
  uncertain: boolean;
  /** Where the parser is inside an escape sequence or a bracketed paste. */
  mode: "text" | "escape" | "csi" | "ss3" | "paste" | "string";
  /** The parameters of the escape sequence that is in progress, or the last characters of a paste. */
  tail: string;
}

export interface BranchRequest {
  /** The name after `/branch`, or an empty text. */
  name: string;
}

export interface FeedResult {
  state: LineState;
  /** What to send to the process. It ends before the Enter that starts a branch. */
  forward: string;
  /** Set when the Enter of this input ends a `/branch` line. The caller must not send that Enter. */
  branch?: BranchRequest;
}

export function emptyLine(): LineState {
  return { text: "", uncertain: false, mode: "text", tail: "" };
}

const ESCAPE = "\x1b";
const PASTE_START = "200~";
/** The reports of a terminal that has the focus mode on: the window got the focus, or lost it. */
const FOCUS_EVENTS = ["I", "O"];
/**
 * The reports that the terminal sends by itself, not the keys of the user. A program such as Claude Code turns on the
 * mouse, so each move of the pointer sends `ESC [ < 35 ; x ; y M`. Answers to its questions also come this way: the
 * device attributes (`ESC [ ? ... c`) and the cursor position (`ESC [ row ; column R`). They do not change the line.
 */
const TERMINAL_REPORT = /^(?:[<?>=].*|\d+;\d+R)$/;
const PASTE_END = `${ESCAPE}[201~`;
const NAME_LIMIT = 100;

/** The request that a finished input line holds, or undefined if it is another line. The match is case sensitive. */
export function parseBranchLine(text: string): BranchRequest | undefined {
  const match = /^\/branch(?:[ \t]+(\S.*))?$/.exec(text.trim());
  if (!match) {
    return undefined;
  }
  return { name: (match[1] ?? "").trim().slice(0, NAME_LIMIT) };
}

/** Follows the keys that one write brings. The state goes in and comes out, so the function has no side effects. */
export function feed(previous: LineState, data: string): FeedResult {
  const state = { ...previous };
  // A single key is one character. Several printable characters in one write mean a paste or an input method.
  let typed = 0;
  let forwardEnd = data.length;
  let branch: BranchRequest | undefined;
  let index = 0;
  for (const char of data) {
    const at = index;
    index += char.length;
    if (state.mode === "paste") {
      state.tail = (state.tail + char).slice(-PASTE_END.length);
      if (state.tail === PASTE_END) {
        state.mode = "text";
        state.tail = "";
      }
    } else if (state.mode === "escape") {
      if (char === "[") {
        state.mode = "csi";
        state.tail = "";
      } else if (char === "O") {
        state.mode = "ss3";
      } else if (char === "]" || char === "P" || char === "_" || char === "^") {
        // A string that the terminal sends as an answer, such as the color of the background. It ends with Bell or ESC \.
        state.mode = "string";
        state.tail = "";
      } else {
        // An Escape with a key, such as Alt+Enter, which adds a line to the prompt.
        state.mode = "text";
        state.uncertain = true;
      }
    } else if (state.mode === "string") {
      if (char === "\x07" || (char === "\\" && state.tail === ESCAPE)) {
        state.mode = "text";
        state.tail = "";
      } else {
        state.tail = char;
      }
    } else if (state.mode === "ss3") {
      state.mode = "text";
      state.uncertain = true;
    } else if (state.mode === "csi") {
      state.tail += char;
      if (char >= "@" && char <= "~") {
        state.mode = state.tail === PASTE_START ? "paste" : "text";
        // The window gained or lost the focus. The line does not change.
        state.uncertain ||=
          !FOCUS_EVENTS.includes(state.tail) &&
          !TERMINAL_REPORT.test(state.tail);
        state.tail = "";
      }
    } else if (char === ESCAPE) {
      state.mode = "escape";
    } else if (char === "\r") {
      const request = state.uncertain ? undefined : parseBranchLine(state.text);
      if (request) {
        branch = request;
        forwardEnd = at;
        state.text = "";
        break;
      }
      // A backslash before Enter adds a line to the prompt in Claude Code. The prompt then holds more than this line.
      state.uncertain = !state.uncertain && state.text.endsWith("\\");
      state.text = "";
    } else if (char === "\x15" || char === "\x03") {
      state.text = "";
    } else if (char === "\x7f" || char === "\b") {
      state.text = [...state.text].slice(0, -1).join("");
    } else if (char < " ") {
      // Tab, a line feed and the other control keys move the cursor or change the line in ways that the keys do not tell.
      state.uncertain = true;
    } else {
      typed += 1;
      if (typed > 1) {
        state.uncertain = true;
      }
      if (!state.uncertain) {
        state.text += char;
      }
    }
  }
  // A terminal writes a whole escape sequence at once. An Escape key that ends a write is a key on its own.
  if (state.mode === "escape") {
    state.mode = "text";
    state.uncertain = true;
  }
  // The same holds for a string that does not end in this write. An answer comes whole, so this is the key Alt+P or
  // Alt+], and the keys after it must not vanish into a string that never ends.
  if (state.mode === "string") {
    state.mode = "text";
    state.tail = "";
    state.uncertain = true;
  }
  return {
    state,
    forward: branch ? data.slice(0, forwardEnd) : data,
    branch,
  };
}
