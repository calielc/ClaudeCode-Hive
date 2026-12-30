import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { claudeDirectory, projectDirectory } from "./paths";
import {
  acquireLock,
  formerWorkspaceName,
  importLegacy,
  listWorkspaces,
  normalizeFolder,
  openWorkspace,
  ownedByAnother,
  readGlobal,
  readWorkspacePlugins,
  readWorkspaceSettings,
  readWorkspaceTabs,
  releaseAll,
  releaseLock,
  releaseWorkspace,
  renameFormerWorkspaces,
  restorableTabs,
  sanitizeSettings,
  saveGlobal,
  saveWorkspacePlugins,
  saveWorkspaceSettings,
  saveWorkspaceTabs,
  sessionsOpenElsewhere,
  workspaceDirectories,
  workspaceDirectory,
  workspaceName,
  writeFileAtomic,
} from "./workspaces";

function setup(): string {
  const root = mkdtempSync(join(tmpdir(), "hive-workspaces-"));
  process.env.CLAUDE_CONFIG_DIR = join(root, ".claude");
  return join(root, "hive");
}

const ONE = resolve("/a/one");
const TWO = resolve("/a/two");
const B_TWO = resolve("/b/two");
const THREE = resolve("/c/three");
const NEVER = resolve("/never");
const B = resolve("/b");
const P_ALL = resolve("/p/all");
const P_ONE = resolve("/p/one");
const P_B = resolve("/p/b");

const none = { running: new Set<string>(), undocked: new Set<string>() };

test("a workspace name has the prefix, a short hash of the path and the whole path", () => {
  const name = workspaceName("/work/my shop");
  assert.match(name, /^workspace-[0-9a-f]{6}-(?:[A-Z]-)?work-my-shop$/);
  assert.equal(workspaceName("/work/my shop/"), name);
  assert.notEqual(workspaceName("/other/my shop"), name);
  assert.match(workspaceName("/"), /^workspace-[0-9a-f]{6}-(?:root|[A-Z])$/);
});

test("two paths with the same readable part have different names, and a long path keeps its end", () => {
  assert.notEqual(workspaceName("/code/diff"), workspaceName("/code-diff"));
  const long = workspaceName(`/${"deep/".repeat(60)}shop`);
  assert.match(long, /^workspace-[0-9a-f]{6}-.*-deep-shop$/);
  assert.ok(long.length <= "workspace-".length + 100 + 7);
});

/** Saves a workspace and gives its folder the name of a former version. */
function formerWorkspace(folder: string, root: string): string {
  saveWorkspaceSettings(folder, { themeName: "Nord" }, root);
  const former = join(root, formerWorkspaceName(folder));
  renameSync(join(root, workspaceName(folder)), former);
  return former;
}

test("a workspace folder with the former name gets the new name and keeps its data", () => {
  // Arrange
  const root = setup();
  const former = formerWorkspace(ONE, root);

  // Act and assert
  assert.equal(workspaceDirectory(ONE, root), former);
  assert.equal(readWorkspaceSettings(ONE, root).themeName, "Nord");
  renameFormerWorkspaces(root);
  assert.equal(existsSync(former), false);
  assert.equal(workspaceDirectory(ONE, root), join(root, workspaceName(ONE)));
  assert.equal(readWorkspaceSettings(ONE, root).themeName, "Nord");
});

test("a former workspace folder that another running Hive owns keeps its name and its lock", () => {
  // Arrange
  const root = setup();
  const former = formerWorkspace(ONE, root);
  writeFileSync(join(former, "lock"), JSON.stringify({ pid: 4242 }));

  // Act and assert
  renameFormerWorkspaces(root, process.pid, () => true);
  assert.equal(workspaceDirectory(ONE, root), former);
  assert.deepEqual(
    acquireLock(ONE, root, process.pid, () => true),
    {
      ok: false,
      pid: 4242,
    },
  );
  renameFormerWorkspaces(root, process.pid, () => false);
  assert.equal(existsSync(former), false);
});

test("a former workspace folder never replaces one that has the new name", () => {
  // Arrange
  const root = setup();
  const former = formerWorkspace(ONE, root);
  saveWorkspaceSettings(TWO, {}, root);
  mkdirSync(join(root, workspaceName(ONE)));

  // Act and assert
  renameFormerWorkspaces(root);
  assert.equal(existsSync(former), true);
  assert.equal(workspaceDirectory(ONE, root), join(root, workspaceName(ONE)));
});

test("the folder of a workspace lists with the other workspaces and no other entry", () => {
  const root = setup();
  mkdirSync(join(root, "status"), { recursive: true });
  saveWorkspaceSettings(ONE, {}, root);
  saveWorkspaceSettings(B_TWO, {}, root);
  assert.deepEqual(
    workspaceDirectories(root)
      .map((path) => path.slice(root.length + 1))
      .sort(),
    [workspaceName(ONE), workspaceName(B_TWO)].sort(),
  );
});

test("settings keep their valid fields, merge a patch and write the folder", () => {
  const root = setup();
  saveWorkspaceSettings(
    ONE,
    { layout: "grid", fontSize: 15, tags: { x: "red" } },
    root,
  );
  const saved = saveWorkspaceSettings(
    ONE,
    { splitX: 0.4, sidebarHidden: true },
    root,
  );
  assert.deepEqual(saved, {
    folder: ONE,
    layout: "grid",
    fontSize: 15,
    tags: { x: "red" },
    splitX: 0.4,
    sidebarHidden: true,
  });
  assert.deepEqual(readWorkspaceSettings(ONE, root), saved);
  assert.deepEqual(readWorkspaceSettings(NEVER, root), {});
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
      includeSubfolders: "yes",
    }),
    { tags: { a: "red" }, sidebarWidth: 300 },
  );
  assert.deepEqual(sanitizeSettings({ includeSubfolders: true }), {
    includeSubfolders: true,
  });
  assert.deepEqual(sanitizeSettings(null), {});
  assert.deepEqual(sanitizeSettings([]), {});
});

test("tabs and plugins are separate files of the workspace", () => {
  const root = setup();
  saveWorkspaceTabs(ONE, { tabs: [{ id: "x" }] }, root);
  saveWorkspaceTabs(ONE, "not an object", root);
  assert.deepEqual(readWorkspaceTabs(ONE, root), { tabs: [{ id: "x" }] });
  assert.equal(readWorkspaceTabs(TWO, root), null);
  saveWorkspacePlugins(ONE, [" ~/p ", "", "~/q"], root);
  assert.deepEqual(readWorkspacePlugins(ONE, root), ["~/p", "~/q"]);
  assert.equal(
    existsSync(join(workspaceDirectory(ONE, root), "settings.json")),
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
  saveGlobal({ lastWorkspace: ONE }, root);
  saveGlobal({ defaultTheme: "Nord" }, root);
  assert.deepEqual(readGlobal(root), {
    lastWorkspace: ONE,
    defaultTheme: "Nord",
    dismissedUpdate: "",
  });
});

test("the import of the former settings fills the global file once", () => {
  const root = setup();
  const legacy = JSON.stringify({
    selectedFolder: ONE,
    themeName: "Dracula",
    dismissedUpdate: "2.1.0",
  });
  importLegacy("{ nope", root);
  assert.equal(existsSync(join(root, "settings.json")), false);
  importLegacy(legacy, root);
  assert.deepEqual(readGlobal(root), {
    lastWorkspace: ONE,
    defaultTheme: "Dracula",
    dismissedUpdate: "2.1.0",
  });
  importLegacy(JSON.stringify({ selectedFolder: B, themeName: "Nord" }), root);
  assert.equal(readGlobal(root).lastWorkspace, ONE);
});

test("a workspace takes the former settings for its folder, and other workspaces take only the tags", () => {
  const root = setup();
  importLegacy(
    JSON.stringify({
      selectedFolder: ONE,
      layout: "grid",
      fontSize: 16,
      tags: { s1: "teal" },
      sidebarWidth: 280,
    }),
    root,
  );
  const first = openWorkspace(ONE, none, root);
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.deepEqual(first.data.settings, {
      folder: ONE,
      layout: "grid",
      fontSize: 16,
      tags: { s1: "teal" },
      sidebarWidth: 280,
    });
  }
  const second = openWorkspace(B_TWO, none, root);
  if (second.ok) {
    assert.deepEqual(second.data.settings, {
      folder: B_TWO,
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
    JSON.stringify({ "*": [P_ALL], [ONE]: [P_ONE], [B]: [P_B] }),
  );
  openWorkspace(ONE, none, root);
  assert.deepEqual(readWorkspacePlugins(ONE, root), [P_ALL, P_ONE]);
  saveWorkspacePlugins(ONE, [], root);
  releaseWorkspace(ONE, root);
  openWorkspace(ONE, none, root);
  assert.deepEqual(readWorkspacePlugins(ONE, root), []);
  releaseAll(root);
});

test("a second Hive cannot open a workspace that a running Hive owns", () => {
  const root = setup();
  assert.deepEqual(
    acquireLock(ONE, root, 111, () => true),
    { ok: true },
  );
  assert.deepEqual(
    acquireLock(ONE, root, 222, () => true),
    { ok: false, pid: 111 },
  );
  assert.deepEqual(
    acquireLock(ONE, root, 111, () => true),
    { ok: true },
  );
  releaseLock(ONE, root, 222);
  assert.deepEqual(
    acquireLock(ONE, root, 222, () => true),
    { ok: false, pid: 111 },
  );
  releaseLock(ONE, root, 111);
  assert.deepEqual(
    acquireLock(ONE, root, 222, () => true),
    { ok: true },
  );
});

test("a lock of a Hive that no longer runs is taken over", () => {
  const root = setup();
  acquireLock(ONE, root, 111, () => true);
  assert.deepEqual(
    acquireLock(ONE, root, 222, (pid) => pid !== 111),
    { ok: true },
  );
  assert.equal(
    JSON.parse(
      readFileSync(join(workspaceDirectory(ONE, root), "lock"), "utf8"),
    ).pid,
    222,
  );
});

test("a lock without a pid is held while it is new, and taken over when it is old", () => {
  const root = setup();
  const file = join(workspaceDirectory(ONE, root), "lock");
  mkdirSync(workspaceDirectory(ONE, root), { recursive: true });
  writeFileSync(file, "");
  assert.deepEqual(acquireLock(ONE, root, 111), { ok: false, pid: 0 });
  const old = new Date(Date.now() - 60_000);
  utimesSync(file, old, old);
  assert.deepEqual(acquireLock(ONE, root, 111), { ok: true });
});

test("a lock that another Hive took over at the same moment stays with that Hive", () => {
  const root = setup();
  const file = join(workspaceDirectory(ONE, root), "lock");
  acquireLock(ONE, root, 111, () => true);
  // Hive 333 replaces the dead lock while Hive 222 checks it.
  const alive = (pid: number): boolean => {
    if (pid === 111) {
      writeFileSync(file, JSON.stringify({ pid: 333 }));
      return false;
    }
    return true;
  };
  assert.deepEqual(acquireLock(ONE, root, 222, alive), { ok: false, pid: 333 });
  assert.equal(JSON.parse(readFileSync(file, "utf8")).pid, 333);
});

test("a workspace belongs to another Hive only while that Hive runs", () => {
  const root = setup();
  const yes = (): boolean => true;
  assert.equal(ownedByAnother(ONE, root, 111, yes), false);
  acquireLock(ONE, root, 111, yes);
  assert.equal(ownedByAnother(ONE, root, 111, yes), false);
  assert.equal(ownedByAnother(ONE, root, 222, yes), true);
  assert.equal(
    ownedByAnother(ONE, root, 222, () => false),
    false,
  );
});

test("opening a workspace takes its lock, and giving it back frees it", () => {
  const root = setup();
  const opened = openWorkspace(ONE, none, root);
  assert.equal(opened.ok, true);
  assert.deepEqual(
    acquireLock(ONE, root, 999, () => true),
    { ok: false, pid: process.pid },
  );
  releaseWorkspace(ONE, root);
  assert.deepEqual(
    acquireLock(ONE, root, 999, () => true),
    { ok: true },
  );
  releaseLock(ONE, root, 999);
  const blocked = (() => {
    acquireLock(THREE, root, process.ppid, () => true);
    return openWorkspace(THREE, none, root);
  })();
  assert.deepEqual(blocked, {
    ok: false,
    folder: THREE,
    pid: process.ppid,
  });
  releaseAll(root);
});

test("a tab comes back when its process runs or its session has a transcript", () => {
  const root = setup();
  const projects = projectDirectory(ONE);
  mkdirSync(projects, { recursive: true });
  writeFileSync(join(projects, "s2.jsonl"), "{}\n");
  const saved = {
    tabs: [
      { id: "s1", folder: ONE, title: "A", resume: false },
      { id: "s2", folder: ONE, title: "B", resume: false },
      { id: "s3", folder: ONE, title: "C", resume: true },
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
    { id: "s1", folder: ONE, title: "A", resume: false },
    { id: "s2", folder: ONE, title: "B", resume: true },
  ]);
  assert.deepEqual(result.detached, ["s1"]);
  assert.equal(restorableTabs(null, none), null);
  assert.equal(restorableTabs({ tabs: "x" }, none), null);
  void root;
});

test("normalizeFolder removes a closing separator and keeps the root", () => {
  assert.equal(normalizeFolder("/a/b/"), resolve("/a/b"));
  assert.equal(normalizeFolder("/"), resolve("/"));
});

test("an atomic write replaces the file and leaves no temporary file", () => {
  // Arrange
  const folder = join(setup(), "area");
  const file = join(folder, "data.json");

  // Act
  writeFileAtomic(file, "one");
  writeFileAtomic(file, "two");

  // Assert
  assert.equal(readFileSync(file, "utf8"), "two");
  assert.deepEqual(readdirSync(folder), ["data.json"]);
});

test("a lock file that is empty, broken or has no pid is taken over", () => {
  for (const content of ["", "{not json", "{}", '{"pid":"x"}', "[1]"]) {
    // Arrange
    const root = setup();
    const file = join(workspaceDirectory(ONE, root), "lock");
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, content);
    utimesSync(join(workspaceDirectory(ONE, root), "lock"), 1000, 1000);

    // Act
    const result = acquireLock(ONE, root, 222, () => true);

    // Assert
    assert.deepEqual(result, { ok: true }, content);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).pid, 222, content);
  }
});

test("the same Hive can take its own lock again", () => {
  const root = setup();
  assert.deepEqual(
    acquireLock(ONE, root, 111, () => true),
    { ok: true },
  );
  assert.deepEqual(
    acquireLock(ONE, root, 111, () => true),
    { ok: true },
  );
});

test("giving back a lock keeps the lock of another Hive", () => {
  // Arrange
  const root = setup();
  acquireLock(ONE, root, 111, () => true);

  // Act
  releaseLock(ONE, root, 222);

  // Assert
  assert.equal(existsSync(join(workspaceDirectory(ONE, root), "lock")), true);
  releaseLock(ONE, root, 111);
  assert.equal(existsSync(join(workspaceDirectory(ONE, root), "lock")), false);
});

test("giving back a workspace that this Hive does not hold changes nothing", () => {
  const root = setup();
  acquireLock(ONE, root, 111, () => true);
  releaseWorkspace(ONE, root);
  assert.equal(existsSync(join(workspaceDirectory(ONE, root), "lock")), true);
});

test("the list has the visited folders that still exist, the newest first", async () => {
  // Arrange
  const root = setup();
  const base = mkdtempSync(join(tmpdir(), "hive-list-"));
  const [old, recent, tabsOnly, gone, notFolder] = [
    "old",
    "recent",
    "tabs",
    "gone",
    "file",
  ].map((name) => join(base, name)) as [string, string, string, string, string];
  for (const folder of [old, recent, tabsOnly]) {
    mkdirSync(folder);
  }
  writeFileSync(notFolder, "not a folder");
  for (const folder of [old, recent, tabsOnly, gone, notFolder]) {
    saveWorkspaceSettings(folder, { themeName: "Nord" }, root);
  }
  const touch = (folder: string, name: string, seconds: number): void => {
    utimesSync(join(workspaceDirectory(folder, root), name), seconds, seconds);
  };
  touch(old, "settings.json", 1000);
  touch(recent, "settings.json", 3000);
  touch(tabsOnly, "settings.json", 500);
  saveWorkspaceTabs(tabsOnly, { tabs: [] }, root);
  touch(tabsOnly, "tabs.json", 2000);
  touch(gone, "settings.json", 9000);
  touch(notFolder, "settings.json", 8000);

  // Act
  const list = await listWorkspaces(root);

  // Assert
  assert.deepEqual(
    list.map((item) => item.folder),
    [recent, tabsOnly, old],
    "saved tabs count as a visit, and a folder that is gone or is a file is left out",
  );
});

test("the list has a folder once when two workspace folders hold it, with the newer time", async () => {
  // Arrange
  const root = setup();
  const folder = mkdtempSync(join(tmpdir(), "hive-list-"));
  saveWorkspaceSettings(folder, { themeName: "Nord" }, root);
  const first = workspaceDirectory(folder, root);
  const second = join(root, "workspace-copy-000000");
  mkdirSync(second, { recursive: true });
  writeFileSync(
    join(second, "settings.json"),
    readFileSync(join(first, "settings.json")),
  );
  utimesSync(join(first, "settings.json"), 1000, 1000);
  utimesSync(join(second, "settings.json"), 5000, 5000);

  // Act
  const list = await listWorkspaces(root);

  // Assert
  assert.deepEqual(list, [{ folder, modified: 5000000 }]);
});

test("the list skips a workspace without a folder in its settings, and a missing root gives an empty list", async () => {
  // Arrange
  const root = setup();
  const folder = mkdtempSync(join(tmpdir(), "hive-list-"));
  saveWorkspaceSettings(folder, { themeName: "Nord" }, root);
  const broken = workspaceDirectory(resolve("/a/broken"), root);
  mkdirSync(broken, { recursive: true });
  writeFileSync(join(broken, "settings.json"), "{not json");
  mkdirSync(workspaceDirectory(resolve("/a/empty"), root), { recursive: true });

  // Act and assert
  assert.deepEqual(
    (await listWorkspaces(root)).map((item) => item.folder),
    [folder],
  );
  assert.deepEqual(await listWorkspaces(join(root, "missing")), []);
});

test("a session with a tab in another Hive that runs is open elsewhere, and its tab does not come back here", () => {
  // Arrange
  const root = setup();
  mkdirSync(projectDirectory(ONE), { recursive: true });
  writeFileSync(join(projectDirectory(ONE), "s1.jsonl"), "{}\n");
  const tabs = { tabs: [{ id: "s1", folder: ONE, title: "A" }, { no: 1 }] };
  saveWorkspaceTabs(TWO, tabs, root);
  acquireLock(TWO, root, 4242, () => true);

  // Act
  const elsewhere = sessionsOpenElsewhere(root, 1, () => true);

  // Assert
  assert.deepEqual([...elsewhere], ["s1"]);
  assert.equal(sessionsOpenElsewhere(root, 1, () => false).size, 0);
  assert.equal(sessionsOpenElsewhere(root, 4242, () => true).size, 0);
  const restored = restorableTabs(tabs, { ...none, elsewhere }) as typeof tabs;
  assert.deepEqual(restored.tabs, []);
});

test("a workspace opens without the saved tab of a session that another Hive has open", () => {
  // Arrange
  const root = setup();
  mkdirSync(projectDirectory(ONE), { recursive: true });
  for (const id of ["mine", "taken", "cleared"]) {
    writeFileSync(join(projectDirectory(ONE), `${id}.jsonl`), "{}\n");
  }
  const tab = (id: string) => ({ id, folder: ONE, title: id });
  const tabs = [tab("mine"), tab("taken"), tab("cleared")];
  saveWorkspaceTabs(ONE, { tabs }, root);
  saveWorkspaceTabs(TWO, { tabs: [tab("taken")] }, root);
  // The parent process lives, so it stands for another Hive.
  acquireLock(TWO, root, process.ppid);
  // Its tab moved to another session with /clear.
  const processes = join(claudeDirectory(), "sessions");
  mkdirSync(processes, { recursive: true });
  writeFileSync(
    join(processes, "1.json"),
    JSON.stringify({
      pid: process.ppid,
      sessionId: "cleared",
      formerNames: [{ sessionId: "taken" }],
    }),
  );

  // Act
  const opened = openWorkspace(ONE, none, root);

  // Assert
  assert.ok(opened.ok);
  const restored = opened.data.tabs as { tabs: { id: string }[] };
  assert.deepEqual(
    restored.tabs.map((item) => item.id),
    ["mine"],
  );
  releaseAll(root);
});
