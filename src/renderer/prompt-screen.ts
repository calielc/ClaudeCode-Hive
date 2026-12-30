/** The parts of a terminal cell, line and buffer of xterm that the check reads. */
interface Cell {
  getChars(): string;
  isDim(): number;
}
interface Line {
  readonly length: number;
  getCell(x: number): Cell | undefined;
  translateToString(trimRight?: boolean): string;
}
export interface ScreenBuffer {
  readonly baseY: number;
  readonly cursorX: number;
  readonly cursorY: number;
  getLine(y: number): Line | undefined;
}

/** The column of the first character that the user types, after the mark and a space. */
const TEXT_COLUMN = 2;
const RULE = /^─{10}/;

/**
 * True when the screen shows the prompt of Claude Code with nothing typed in it: a line that starts with "❯", between
 * two rules, with the cursor at the start of the text. A hint such as `Try "fix typecheck errors"` is dim and does not
 * count. False means that the screen does not prove it, for example because a panel or a question is open.
 */
export function showsEmptyPrompt(buffer: ScreenBuffer): boolean {
  const row = buffer.baseY + buffer.cursorY;
  const line = buffer.getLine(row);
  if (
    buffer.cursorX !== TEXT_COLUMN ||
    line?.getCell(0)?.getChars() !== "❯" ||
    !RULE.test(buffer.getLine(row - 1)?.translateToString(true) ?? "") ||
    !RULE.test(buffer.getLine(row + 1)?.translateToString(true) ?? "")
  ) {
    return false;
  }
  for (let x = 1; x < line.length; x += 1) {
    const cell = line.getCell(x);
    if (cell?.getChars().trim() && !cell.isDim()) {
      return false;
    }
  }
  return true;
}
