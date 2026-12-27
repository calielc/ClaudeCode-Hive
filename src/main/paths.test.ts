import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  isSubfolder,
  maybeSubfolderProject,
  projectDirectory,
  repoName,
  sessionStartFolder,
} from "./paths.ts";

test("a project folder is named like Claude Code names it", () => {
  process.env.CLAUDE_CONFIG_DIR = "/config";
  assert.equal(
    projectDirectory("/Users/me/code"),
    join("/config", "projects", "-Users-me-code"),
  );
  assert.equal(
    projectDirectory("/Users/me/.hidden/app"),
    join("/config", "projects", "-Users-me--hidden-app"),
  );
  assert.equal(
    projectDirectory("C:\\Users\\me\\code"),
    join("/config", "projects", "C--Users-me-code"),
  );
});

test("the repo name is the folder that has .git, found from a sub folder", () => {
  const root = mkdtempSync(join(tmpdir(), "hive-repo-"));
  mkdirSync(join(root, "my-repo", ".git"), { recursive: true });
  mkdirSync(join(root, "my-repo", "src", "deep"), { recursive: true });
  mkdirSync(join(root, "plain"), { recursive: true });
  assert.equal(repoName(join(root, "my-repo", "src", "deep")), "my-repo");
  assert.equal(repoName(join(root, "plain")), "plain");
  writeFileSync(join(root, "my-repo", "file"), "");
});

test("a project directory can belong to a sub folder when its name starts with the name of the folder", () => {
  assert.equal(maybeSubfolderProject("/a/code", "-a-code-shop"), true);
  assert.equal(maybeSubfolderProject("/a/code", "-a-code"), false);
  assert.equal(maybeSubfolderProject("/a/code", "-a-codes"), false);
  assert.equal(maybeSubfolderProject("/", "-a"), true);
});

test("the case of a project directory matters, but not on Windows", () => {
  const windows = process.platform === "win32";
  assert.equal(maybeSubfolderProject("/a/code", "-A-Code-shop"), windows);
  assert.equal(
    sessionStartFolder("/a/code/x", "-A-Code-x"),
    windows ? "/a/code/x" : undefined,
  );
});

test("a folder is below its parent at any depth, and a similar name is not", () => {
  const parent = join(tmpdir(), "code");
  assert.equal(isSubfolder(parent, join(parent, "shop", "api")), true);
  assert.equal(isSubfolder(parent, join(parent, "..hidden")), true);
  assert.equal(isSubfolder(parent, parent), false);
  assert.equal(isSubfolder(parent, `${parent}-diff`), false);
  assert.equal(isSubfolder(parent, tmpdir()), false);
});

test("the start folder of a session is found above its working directory", () => {
  assert.equal(sessionStartFolder("/a/code-x/src", "-a-code-x"), "/a/code-x");
  assert.equal(sessionStartFolder("/a/code/x", "-a-code-x"), "/a/code/x");
  assert.equal(sessionStartFolder("/b", "-a-code-x"), undefined);
});
