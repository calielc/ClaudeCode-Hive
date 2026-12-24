import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  claimProfile,
  instanceArguments,
  workspaceArgument,
  workspaceLabel,
} from "./instance";

const makeRoot = (): string => mkdtempSync(join(tmpdir(), "hive-instance-"));

test("the workspace argument gives a folder that exists, and the last one wins", () => {
  const home = makeRoot();
  const shop = join(home, "my shop");
  mkdirSync(shop);
  assert.equal(workspaceArgument(["hive", `--workspace=${shop}`], home), shop);
  assert.equal(workspaceArgument(["--workspace=~/my shop"], home), shop);
  assert.equal(
    workspaceArgument([`--workspace=${home}`, `--workspace=${shop}`], home),
    shop,
  );
});

test("no argument, an empty one or a missing folder gives null", () => {
  const home = makeRoot();
  assert.equal(workspaceArgument(["hive", "."], home), null);
  assert.equal(workspaceArgument(["--workspace="], home), null);
  assert.equal(workspaceArgument(["--workspace=~/missing"], home), null);
});

test("another Hive gets the folder, and the path of the app only when it is not packaged", () => {
  assert.deepEqual(instanceArguments("/work/a b"), ["--workspace=/work/a b"]);
  assert.deepEqual(
    instanceArguments("/work", { appPath: "/hive", noSandbox: true }),
    ["/hive", "--workspace=/work", "--no-sandbox"],
  );
});

test("a menu label shortens the home folder and keeps an ampersand", () => {
  assert.equal(workspaceLabel("/home/me/a & b", "/home/me"), "~/a && b");
  assert.equal(workspaceLabel("/home/me", "/home/me"), "/home/me");
  assert.equal(workspaceLabel("/home/meg/x", "/home/me"), "/home/meg/x");
});

test("each running Hive gets its own place for the browser data", () => {
  const root = makeRoot();
  const alive = (): boolean => true;
  const first = claimProfile(true, root, 101, alive);
  const second = claimProfile(true, root, 102, alive);
  const third = claimProfile(false, root, 103, alive);
  assert.equal(first.directory, undefined);
  assert.equal(second.directory, join(root, "instances", "1"));
  assert.equal(third.directory, join(root, "instances", "2"));
});

test("a Hive with a folder leaves the normal place free, and a dead one gives its place back", () => {
  const root = makeRoot();
  const folder = join(root, "instances", "1");
  assert.equal(claimProfile(false, root, 101).directory, folder);
  assert.equal(claimProfile(false, root, 102, () => false).directory, folder);
  assert.equal(claimProfile(true, root, 103, () => true).directory, undefined);
});
