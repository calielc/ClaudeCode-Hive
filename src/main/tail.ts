import { open } from "node:fs/promises";

/**
 * The end of a text file, at most `bytes` long. Only that part is read, because a transcript can be very large. A cut
 * file starts at a full line. `complete` is true when the text is the whole file.
 */
export async function readTail(
  file: string,
  bytes: number,
): Promise<{ text: string; complete: boolean }> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    // One byte more than the limit, so a cut that falls on a line start keeps that line.
    const length = Math.min(size, bytes + 1);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, size - length);
    const read = buffer.subarray(0, bytesRead);
    if (size <= bytes) {
      return { text: read.toString("utf8"), complete: true };
    }
    const newline = read.indexOf(0x0a);
    return {
      text: newline < 0 ? "" : read.subarray(newline + 1).toString("utf8"),
      complete: false,
    };
  } finally {
    await handle.close();
  }
}
