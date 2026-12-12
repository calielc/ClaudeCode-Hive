import assert from "node:assert/strict";
import { test } from "node:test";
import { PtyManager } from "./pty.ts";

const options = { folder: "/", resume: true, cols: 80, rows: 24 };

test("a session id with shell characters is refused before a process starts", () => {
  // Arrange
  const manager = new PtyManager(
    () => undefined,
    () => undefined,
  );

  // Act and assert
  for (const id of ["x; touch pwned", "a b", "$(whoami)", "a&b", "", "../x"]) {
    assert.throws(() => manager.attach(id, options), /not valid/, id);
  }
  assert.deepEqual(manager.runningIds(), []);
});
