import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  acquireLock,
  importLegacy,
  normalizeFolder,
  openWorkspace,
  readGlobal,
  readWorkspacePlugins,
  readWorkspaceSettings,
  readWorkspaceTabs,
  releaseAll,
  releaseLock,
  releaseWorkspace,
  restorableTabs,
  sanitizeSettings,
  saveGlobal,
  saveWorkspacePlugins,
  saveWorkspaceSettings,
  saveWorkspaceTabs,
  workspaceDirectories,
  workspaceDirectory,
  workspaceName,
} from "./workspaces";

function setup(): string {
  const root = mkdtempSync(join(tmpdir(), "hive-workspaces-"));
  process.env.CLAUDE_CONFIG_DIR = join(root, ".claude");
  return join(root, "hive");
}

const none = { running: new Set<string>(), undocked: new Set<string>() };

test("a workspace name has the prefix, the folder name and a short hash of the path", () => {
  const name = workspaceName("/work/my shop");
  assert.match(name, /^workspace-my-shop-[0-9a-f]{6}$/);
  assert.equal(workspaceName("/work/my shop/"), name);
  assert.notEqual(workspaceName("/other/my shop"), name);
  assert.match(workspaceName("/"), /^workspace-root-[0-9a-f]{6}$/);
});

test("the folder of a workspace lists with the other workspaces and no other entry", () => {
  const root = setup();
  mkdirSync(join(root, "status"), { recursive: true });
  saveWorkspaceSettings("/a/one", {}, root);
  saveWorkspaceSettings("/b/two", {}, root);
  assert.deepEqual(
    workspaceDirectories(root)
      .map((path) => path.slice(root.length + 1))
      .sort(),
    [workspaceName("/a/one"), workspaceName("/b/two")].sort(),
  );
});

test("settings keep their valid fields, merge a patch and write the folder", () => {
  const root = setup();
  saveWorkspaceSettings(
    "/a/one",
    { layout: "grid", fontSize: 15, tags: { x: "red" } },
    root,
  );
  const saved = saveWorkspaceSettings(
    "/a/one",
    { splitX: 0.4, sidebarHidden: true },
    root,
  );
  assert.deepEqual(saved, {
    folder: "/a/one",
    layout: "grid",
    fontSize: 15,
    tags: { x: "red" },
    splitX: 0.4,
    sidebarHidden: true,
  });
  assert.deepEqual(readWorkspaceSettings("/a/one", root), saved);
  assert.deepEqual(readWorkspaceSettings("/never", root), {});
});

test("a wrong value in the settings is dropped", () => {
  assert.deepEqual(
    sanitizeSettings({
      layout: 4,
      splitX: "1",
      fontSize: Number.NaN,
      themeName: "",
      tags: { a: "red", b: 3 },
      sidebarHidden: "yes",
      sidebarWidth: 300,
    }),
    { tags: { a: "red" }, sidebarWidth: 300 },
  );
  assert.deepEqual(sanitizeSettings(null), {});
  assert.deepEqual(sanitizeSettings([]), {});
});

test("tabs and plugins are separate files of the workspace", () => {
  const root = setup();
  saveWorkspaceTabs("/a/one", { tabs: [{ id: "x" }] }, root);
  saveWorkspaceTabs("/a/one", "not an object", root);
  assert.deepEqual(readWorkspaceTabs("/a/one", root), { tabs: [{ id: "x" }] });
  assert.equal(readWorkspaceTabs("/a/two", root), null);
  saveWorkspacePlugins("/a/one", [" ~/p ", "", "~/q"], root);
  assert.deepEqual(readWorkspacePlugins("/a/one", root), ["~/p", "~/q"]);
  assert.equal(
    existsSync(join(workspaceDirectory("/a/one", root), "settings.json")),
    false,
  );
});

test("the global settings have defaults and merge a patch", () => {
  const root = setup();
  assert.deepEqual(readGlobal(root), {
    lastWorkspace: "",
    defaultTheme: "Tokyo Night",
    dismissedUpdate: "",
  });
  saveGlobal({ lastWorkspace: "/a/one" }, root);
  saveGlobal({ defaultTheme: "Nord" }, root);
  assert.deepEqual(readGlobal(root), {
    lastWorkspace: "/a/one",
    defaultTheme: "Nord",
    dismissedUpdate: "",
  });
});

test("the import of the former settings fills the global file once", () => {
  const root = setup();
  const legacy = JSON.stringify({
    selectedFolder: "/a/one",
    themeName: "Dracula",
    dismissedUpdate: "2.1.0",
  });
  importLegacy("{ nope", root);
  assert.equal(existsSync(join(root, "settings.json")), false);
  importLegacy(legacy, root);
  assert.deepEqual(readGlobal(root), {
    lastWorkspace: "/a/one",
    defaultTheme: "Dracula",
    dismissedUpdate: "2.1.0",
  });
  importLegacy(
    JSON.stringify({ selectedFolder: "/b", themeName: "Nord" }),
    root,
  );
  assert.equal(readGlobal(root).lastWorkspace, "/a/one");
});

test("a workspace takes the former settings for its folder, and other workspaces take only the tags", () => {
  const root = setup();
  importLegacy(
    JSON.stringify({
      selectedFolder: "/a/one",
      layout: "grid",
      fontSize: 16,
      tags: { s1: "teal" },
      sidebarWidth: 280,
    }),
    root,
  );
  const first = openWorkspace("/a/one", none, root);
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.deepEqual(first.data.settings, {
      folder: "/a/one",
      layout: "grid",
      fontSize: 16,
      tags: { s1: "teal" },
      sidebarWidth: 280,
    });
  }
  const second = openWorkspace("/b/two", none, root);
  if (second.ok) {
    assert.deepEqual(second.data.settings, {
      folder: "/b/two",
      tags: { s1: "teal" },
    });
  }
  releaseAll(root);
});

test("a workspace imports the plugins of the former file that apply to its folder, once", () => {
  const root = setup();
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "plugins.json"),
    JSON.stringify({ "*": ["/p/all"], "/a/one": ["/p/one"], "/b": ["/p/b"] }),
  );
  openWorkspace("/a/one", none, root);
  assert.deepEqual(readWorkspacePlugins("/a/one", root), ["/p/all", "/p/one"]);
  saveWorkspacePlugins("/a/one", [], root);
  releaseWorkspace("/a/one", root);
  openWorkspace("/a/one", none, root);
  assert.deepEqual(readWorkspacePlugins("/a/one", root), []);
  releaseAll(root);
});

test("a second Hive cannot open a workspace that a running Hive owns", () => {
  const root = setup();
  assert.deepEqual(
    acquireLock("/a/one", root, 111, () => true),
    { ok: true },
  );
  assert.deepEqual(
    acquireLock("/a/one", root, 222, () => true),
    { ok: false, pid: 111 },
  );
  assert.deepEqual(
    acquireLock("/a/one", root, 111, () => true),
    { ok: true },
  );
  releaseLock("/a/one", root, 222);
  assert.deepEqual(
    acquireLock("/a/one", root, 222, () => true),
    { ok: false, pid: 111 },
  );
  releaseLock("/a/one", root, 111);
  assert.deepEqual(
    acquireLock("/a/one", root, 222, () => true),
    { ok: true },
  );
});

test("a lock of a Hive that no longer runs is taken over", () => {
  const root = setup();
  acquireLock("/a/one", root, 111, () => true);
  assert.deepEqual(
    acquireLock("/a/one", root, 222, (pid) => pid !== 111),
    { ok: true },
  );
  assert.equal(
    JSON.parse(
      readFileSync(join(workspaceDirectory("/a/one", root), "lock"), "utf8"),
    ).pid,
    222,
  );
});

test("opening a workspace takes its lock, and giving it back frees it", () => {
  const root = setup();
  const opened = openWorkspace("/a/one", none, root);
  assert.equal(opened.ok, true);
  assert.deepEqual(
    acquireLock("/a/one", root, 999, () => true),
    { ok: false, pid: process.pid },
  );
  releaseWorkspace("/a/one", root);
  assert.deepEqual(
    acquireLock("/a/one", root, 999, () => true),
    { ok: true },
  );
  releaseLock("/a/one", root, 999);
  const blocked = (() => {
    acquireLock("/c/three", root, process.ppid, () => true);
    return openWorkspace("/c/three", none, root);
  })();
  assert.deepEqual(blocked, {
    ok: false,
    folder: "/c/three",
    pid: process.ppid,
  });
  releaseAll(root);
});

test("a tab comes back when its process runs or its session has a transcript", () => {
  const root = setup();
  const projects = join(
    process.env.CLAUDE_CONFIG_DIR ?? "",
    "projects",
    "-a-one",
  );
  mkdirSync(projects, { recursive: true });
  writeFileSync(join(projects, "s2.jsonl"), "{}\n");
  const saved = {
    tabs: [
      { id: "s1", folder: "/a/one", title: "A", resume: false },
      { id: "s2", folder: "/a/one", title: "B", resume: false },
      { id: "s3", folder: "/a/one", title: "C", resume: true },
      { nope: true },
    ],
    detached: ["s1", "s2"],
    slots: ["s1", "s2"],
  };
  const result = restorableTabs(saved, {
    running: new Set(["s1"]),
    undocked: new Set(["s1"]),
  }) as typeof saved;
  assert.deepEqual(result.tabs, [
    { id: "s1", folder: "/a/one", title: "A", resume: false },
    { id: "s2", folder: "/a/one", title: "B", resume: true },
  ]);
  assert.deepEqual(result.detached, ["s1"]);
  assert.equal(restorableTabs(null, none), null);
  assert.equal(restorableTabs({ tabs: "x" }, none), null);
  void root;
});

test("normalizeFolder removes a closing separator and keeps the root", () => {
  assert.equal(normalizeFolder("/a/b/"), "/a/b");
  assert.equal(normalizeFolder("/"), "/");
});
