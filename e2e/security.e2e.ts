import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { type Hive, launchHive } from "./app";

describe("the security policy of the page", () => {
  let hive: Hive;

  before(async () => {
    hive = await launchHive();
  });
  after(async () => {
    await hive.close();
  });

  test("the built page allows no inline script and no web socket", async () => {
    // Arrange and act
    const policy = await hive.page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute("content");

    // Assert
    assert.ok(policy, "the page has a content security policy");
    const directive = (name: string): string =>
      policy
        .split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${name} `)) ?? "";
    assert.equal(directive("script-src"), "script-src 'self'");
    assert.equal(directive("connect-src"), "connect-src 'self'");
  });
});
