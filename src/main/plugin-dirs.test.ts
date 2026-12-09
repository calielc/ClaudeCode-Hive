import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  checkPluginEntries,
  ensurePluginConfig,
  parsePluginEntries,
  pluginDirsFor,
  pluginFlags,
  readPluginConfig,
  serializePluginEntries,
} from "./plugin-dirs";
import { sessionCommand } from "./pty";

function setup() {
  const home = mkdtempSync(join(tmpdir(), "hive-plugins-"));
  for (const name of ["a", "b", "c", "work/proj/sub"]) {
    mkdirSync(join(home, name), { recursive: true });
  }
  writeFileSync(join(home, "p.zip"), "");
  return home;
}

test("a key gives its plugin directories to its folder", () => {
  const home = setup();
  const config = { "~/work/proj": ["~/a", "~/b"] };
  assert.deepEqual(pluginDirsFor(config, join(home, "work/proj"), home), [
    join(home, "a"),
    join(home, "b"),
  ]);
});

test("a key also applies to the folders inside it", () => {
  const home = setup();
  const config = { [join(home, "work/proj")]: ["~/a"] };
  assert.deepEqual(pluginDirsFor(config, join(home, "work/proj/sub"), home), [
    join(home, "a"),
  ]);
});

test("a key does not apply to another folder or to a folder with the same prefix", () => {
  const home = setup();
  mkdirSync(join(home, "work/proj2"));
  const config = { [join(home, "work/proj")]: ["~/a"] };
  assert.deepEqual(pluginDirsFor(config, join(home, "work/proj2"), home), []);
  assert.deepEqual(pluginDirsFor(config, home, home), []);
});

test("star applies everywhere and comes first, then the specific keys", () => {
  const home = setup();
  const config = {
    [join(home, "work/proj")]: ["~/b"],
    "*": ["~/a"],
    [join(home, "work")]: ["~/c"],
  };
  assert.deepEqual(pluginDirsFor(config, join(home, "work/proj/sub"), home), [
    join(home, "a"),
    join(home, "c"),
    join(home, "b"),
  ]);
});

test("a single text value, a zip file and a duplicate work", () => {
  const home = setup();
  const config = { "*": "~/a", [home]: ["~/a", "~/p.zip"] };
  assert.deepEqual(pluginDirsFor(config, home, home), [
    join(home, "a"),
    join(home, "p.zip"),
  ]);
});

test("a relative path starts in the folder of its key", () => {
  const home = setup();
  const config = { [join(home, "work")]: ["proj"] };
  assert.deepEqual(pluginDirsFor(config, join(home, "work"), home), [
    join(home, "work/proj"),
  ]);
});

test("a path that does not exist and a wrong value are left out", () => {
  const home = setup();
  const config = { "*": ["~/missing", 5, null, "~/a"], [home]: 7 };
  assert.deepEqual(pluginDirsFor(config, home, home), [join(home, "a")]);
});

test("a config that is not an object gives nothing", () => {
  const home = setup();
  for (const config of [null, [], "x", 3, undefined]) {
    assert.deepEqual(pluginDirsFor(config, home, home), []);
  }
});

test("a missing or broken file reads as an empty config", () => {
  const home = setup();
  assert.deepEqual(readPluginConfig(join(home, "none.json")), {});
  writeFileSync(join(home, "bad.json"), "{ nope");
  assert.deepEqual(readPluginConfig(join(home, "bad.json")), {});
});

test("ensurePluginConfig makes the example once and keeps an existing file", () => {
  const home = setup();
  const file = join(home, "sub/plugins.json");
  assert.equal(ensurePluginConfig(file), file);
  assert.deepEqual(Object.keys(readPluginConfig(file) as object), [
    "*",
    "~/code/my-project",
  ]);
  writeFileSync(file, "{}");
  ensurePluginConfig(file);
  assert.equal(readFileSync(file, "utf8"), "{}");
});

test("pluginFlags quotes each path for the shell", () => {
  assert.equal(
    pluginFlags(["/a b", "/it's"], false),
    `--plugin-dir '/a b' --plugin-dir '/it'\\''s'`,
  );
  assert.equal(pluginFlags(["C:\\a b"], true), `--plugin-dir "C:\\a b"`);
  assert.equal(pluginFlags([], false), "");
});

test("sessionCommand adds the plugin flags to a new and a resumed session", () => {
  assert.equal(sessionCommand("x", false), "claude --session-id x");
  if (process.platform !== "win32") {
    assert.equal(
      sessionCommand("x", false, ["/p"]),
      "claude --session-id x --plugin-dir '/p'",
    );
    assert.equal(
      sessionCommand("x", true, ["/p", "/q"]),
      "claude --resume x --plugin-dir '/p' --plugin-dir '/q'",
    );
  }
});

test("parsePluginEntries lists the keys in order and drops values that are not text", () => {
  assert.deepEqual(
    parsePluginEntries({ "*": ["/a", 1], "~/x": "/b", "~/y": 5 }),
    [
      { folder: "*", plugins: ["/a"] },
      { folder: "~/x", plugins: ["/b"] },
      { folder: "~/y", plugins: [] },
    ],
  );
  assert.deepEqual(parsePluginEntries(null), []);
  assert.deepEqual(parsePluginEntries([1]), []);
});

test("serializePluginEntries writes one key for each folder and drops empty lines", () => {
  const text = serializePluginEntries([
    { folder: " ~/x ", plugins: ["/a", "  ", " /b "] },
    { folder: "", plugins: ["/skipped"] },
    { folder: "~/x", plugins: ["/c"] },
    { folder: "*", plugins: [] },
  ]);
  assert.equal(text.endsWith("}\n"), true);
  assert.deepEqual(JSON.parse(text), { "~/x": ["/a", "/b", "/c"], "*": [] });
});

test("the file keeps its meaning through parse and serialize", () => {
  const config = { "*": ["~/a"], "~/work": ["~/b", "~/p.zip"] };
  assert.deepEqual(
    JSON.parse(serializePluginEntries(parsePluginEntries(config))),
    config,
  );
});

test("checkPluginEntries tells which paths exist", () => {
  const home = setup();
  const checks = checkPluginEntries(
    [
      { folder: "*", plugins: ["~/a", "~/missing", ""] },
      { folder: "~/work", plugins: ["proj", "~/p.zip", "/nope"] },
      { folder: "~/gone", plugins: ["~/a"] },
      { folder: "~/p.zip", plugins: [] },
    ],
    home,
  );
  assert.deepEqual(checks, [
    { folderOk: true, pluginsOk: [true, false, false] },
    { folderOk: true, pluginsOk: [true, true, false] },
    { folderOk: false, pluginsOk: [true] },
    { folderOk: false, pluginsOk: [] },
  ]);
});
