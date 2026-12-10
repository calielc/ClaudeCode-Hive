import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  checkPluginPaths,
  existingPluginDirs,
  legacyPluginPaths,
  parsePluginPaths,
  pluginFlags,
  readLegacyPluginConfig,
  serializePluginPaths,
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
  assert.deepEqual(legacyPluginPaths(config, join(home, "work/proj"), home), [
    join(home, "a"),
    join(home, "b"),
  ]);
});

test("a key also applies to the folders inside it", () => {
  const home = setup();
  const config = { [join(home, "work/proj")]: ["~/a"] };
  assert.deepEqual(
    legacyPluginPaths(config, join(home, "work/proj/sub"), home),
    [join(home, "a")],
  );
});

test("a key does not apply to another folder or to a folder with the same prefix", () => {
  const home = setup();
  mkdirSync(join(home, "work/proj2"));
  const config = { [join(home, "work/proj")]: ["~/a"] };
  assert.deepEqual(
    legacyPluginPaths(config, join(home, "work/proj2"), home),
    [],
  );
  assert.deepEqual(legacyPluginPaths(config, home, home), []);
});

test("star applies everywhere and comes first, then the specific keys", () => {
  const home = setup();
  const config = {
    [join(home, "work/proj")]: ["~/b"],
    "*": ["~/a"],
    [join(home, "work")]: ["~/c"],
  };
  assert.deepEqual(
    legacyPluginPaths(config, join(home, "work/proj/sub"), home),
    [join(home, "a"), join(home, "c"), join(home, "b")],
  );
});

test("a single text value, a zip file and a duplicate work", () => {
  const home = setup();
  const config = { "*": "~/a", [home]: ["~/a", "~/p.zip"] };
  assert.deepEqual(legacyPluginPaths(config, home, home), [
    join(home, "a"),
    join(home, "p.zip"),
  ]);
});

test("a relative path starts in the folder of its key", () => {
  const home = setup();
  const config = { [join(home, "work")]: ["proj"] };
  assert.deepEqual(legacyPluginPaths(config, join(home, "work"), home), [
    join(home, "work/proj"),
  ]);
});

test("a path that does not exist stays in the import, and a wrong value is left out", () => {
  const home = setup();
  const config = { "*": ["~/missing", 5, null, "~/a"], [home]: 7 };
  assert.deepEqual(legacyPluginPaths(config, home, home), [
    join(home, "missing"),
    join(home, "a"),
  ]);
});

test("a config that is not an object gives nothing", () => {
  const home = setup();
  for (const config of [null, [], "x", 3, undefined]) {
    assert.deepEqual(legacyPluginPaths(config, home, home), []);
  }
});

test("a missing or broken file reads as an empty config", () => {
  const home = setup();
  assert.deepEqual(readLegacyPluginConfig(join(home, "none.json")), {});
  writeFileSync(join(home, "bad.json"), "{ nope");
  assert.deepEqual(readLegacyPluginConfig(join(home, "bad.json")), {});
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

test("existingPluginDirs keeps the paths that exist and starts a relative path in the workspace", () => {
  const home = setup();
  const folder = join(home, "work");
  assert.deepEqual(
    existingPluginDirs(
      ["~/a", "~/missing", "", "proj", "~/p.zip", "~/a", "/nope"],
      folder,
      home,
    ),
    [join(home, "a"), join(folder, "proj"), join(home, "p.zip")],
  );
});

test("checkPluginPaths tells which paths exist, in order", () => {
  const home = setup();
  assert.deepEqual(
    checkPluginPaths(
      ["~/a", "~/missing", "", "proj", "~/p.zip"],
      join(home, "work"),
      home,
    ),
    [true, false, false, true, true],
  );
});

test("parsePluginPaths keeps the text values and reads one text as a list", () => {
  assert.deepEqual(parsePluginPaths(["/a", 1, "/b"]), ["/a", "/b"]);
  assert.deepEqual(parsePluginPaths("/a"), ["/a"]);
  assert.deepEqual(parsePluginPaths(null), []);
  assert.deepEqual(parsePluginPaths({}), []);
});

test("serializePluginPaths writes a list without empty lines and duplicates", () => {
  const text = serializePluginPaths([" /a ", "", "/b", "/a", "  "]);
  assert.equal(text.endsWith("]\n"), true);
  assert.deepEqual(JSON.parse(text), ["/a", "/b"]);
  assert.deepEqual(JSON.parse(serializePluginPaths([])), []);
});
