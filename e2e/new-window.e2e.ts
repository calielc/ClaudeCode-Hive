import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { processAlive, saveWorkspaceSettings } from "../src/main/workspaces";
import { eventually, type Hive, launchHive, workspaceFolder } from "./app";
import { createFixture, folderName, writeSession } from "./fixture";

describe("a new window", () => {
  let hive: Hive;
  let other: string;
  let started: number | undefined;

  const lockPid = (folder: string): number | undefined => {
    const file = join(workspaceFolder(hive.fixture, folder), "lock");
    return existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as { pid: number }).pid
      : undefined;
  };

  before(async () => {
    const fixture = createFixture();
    other = join(fixture.home, "other-project");
    mkdirSync(other);
    saveWorkspaceSettings(other, {}, join(fixture.home, ".claude-sessions"));
    hive = await launchHive({ fixture });
  });
  after(async () => {
    if (started !== undefined && processAlive(started)) {
      process.kill(started);
      const pid = started;
      await eventually(() => assert.equal(processAlive(pid), false));
    }
    await hive.close();
  });

  const items = (): Promise<string[] | undefined> =>
    hive.app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()
        ?.items.find((item) => item.label === "File")
        ?.submenu?.items.find(
          (item) => item.label === "Open Workspace in New Window",
        )
        ?.submenu?.items.map((item) => item.label),
    );

  test("the submenu lists the other workspaces and the folder picker", async () => {
    await eventually(async () => {
      const labels = await items();
      assert.equal(labels?.length, 3);
      assert.equal(basename(labels?.[0] ?? ""), "other-project");
      assert.equal(labels?.[2], "Select a new folder…");
    });
  });

  test("the submenu is the first item of the File menu", async () => {
    const first = await hive.app.evaluate(
      ({ Menu }) =>
        Menu.getApplicationMenu()?.items.find((item) => item.label === "File")
          ?.submenu?.items[0]?.label,
    );
    assert.equal(first, "Open Workspace in New Window");
  });

  test("a workspace opens in a separate process, and this Hive keeps its own", async () => {
    const own = lockPid(hive.fixture.home);
    await hive.app.evaluate(({ Menu }) => {
      Menu.getApplicationMenu()
        ?.items.find((item) => item.label === "File")
        ?.submenu?.items.find(
          (item) => item.label === "Open Workspace in New Window",
        )
        ?.submenu?.items[0]?.click();
    });
    await eventually(() => {
      started = lockPid(other);
      assert.notEqual(started, undefined);
    }, 30_000);
    assert.notEqual(started, own);
    assert.equal(processAlive(started ?? 0), true);
    assert.equal(lockPid(hive.fixture.home), own);
    // It has its own place for the browser data.
    const profile = join(hive.fixture.home, ".claude-sessions", "instances");
    assert.equal(existsSync(join(profile, "1.lock")), true);
    await eventually(() =>
      assert.equal(existsSync(join(profile, "1", "Local Storage")), true),
    );
  });

  test("a reload stays in the workspace, also when the other Hive changed the last one", async () => {
    const settings = join(
      hive.fixture.home,
      ".claude-sessions",
      "settings.json",
    );
    await eventually(() =>
      assert.equal(
        JSON.parse(readFileSync(settings, "utf8")).lastWorkspace,
        other,
      ),
    );
    await hive.page.reload();
    await hive.page.locator(".sidebar").waitFor();
    const state = await hive.state();
    assert.equal(state.selectedFolder, hive.fixture.home);
    assert.equal(state.workspaceBlocked, null);
  });
});

describe("a start with a folder", () => {
  let hive: Hive;
  let folder: string;

  before(async () => {
    const fixture = createFixture();
    folder = join(fixture.home, "from argument");
    mkdirSync(folder);
    const data = join(fixture.home, ".claude-sessions");
    mkdirSync(data, { recursive: true });
    writeFileSync(
      join(data, "settings.json"),
      JSON.stringify({ lastWorkspace: fixture.home }),
    );
    hive = await launchHive({ fixture, args: [`--workspace=${folder}`] });
  });
  after(async () => {
    await hive.close();
  });

  test("opens that folder and not the last workspace", async () => {
    assert.equal((await hive.state()).selectedFolder, folder);
  });

  test("the submenu never lists the open workspace, also after a switch", async () => {
    const { home } = hive.fixture;
    const labels = (): Promise<string[] | undefined> =>
      hive.app.evaluate(({ Menu }) =>
        Menu.getApplicationMenu()
          ?.items.find((item) => item.label === "File")
          ?.submenu?.items[0]?.submenu?.items.map((item) => item.label),
      );
    for (const [open, closed] of [
      [home, folder],
      [folder, home],
    ] as const) {
      await hive.page.evaluate(
        (path) =>
          (
            window as unknown as {
              __hive: { switchWorkspace(folder: string): Promise<boolean> };
            }
          ).__hive.switchWorkspace(path),
        open,
      );
      await eventually(async () => {
        const list = (await labels()) ?? [];
        assert.deepEqual(
          list.map((label) => basename(label)),
          [basename(closed), "", "Select a new folder…"],
        );
      });
    }
  });
});

describe("a start with a folder that another Hive owns", () => {
  const id = "12121212-1212-4212-8212-121212121212";
  let hive: Hive;
  let folder: string;

  before(async () => {
    const fixture = createFixture();
    folder = join(fixture.home, "taken");
    mkdirSync(folder);
    const projectDirectory = join(
      dirname(fixture.projectDirectory),
      folderName(folder),
    );
    mkdirSync(projectDirectory);
    writeSession(
      { ...fixture, home: folder, projectDirectory },
      {
        id,
        title: "Later",
        branch: "main",
        model: "claude-opus-5-5",
        prompt: "Add a cart",
      },
    );
    const directory = workspaceFolder(fixture, folder);
    mkdirSync(directory, { recursive: true });
    // The test run is a live process, so its number stands for another Hive.
    writeFileSync(
      join(directory, "lock"),
      JSON.stringify({ pid: process.pid }),
    );
    hive = await launchHive({ fixture, args: [`--workspace=${folder}`] });
  });
  after(async () => {
    await hive.close();
  });

  test("shows the notice, and the title names that folder", async () => {
    await hive.page.getByRole("alertdialog").waitFor();
    const title = await hive.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.getTitle(),
    );
    assert.equal(title, `Hive: ${folder}`);
  });

  test("a reminder of that workspace stays when its session cannot open", async () => {
    const { page } = hive;
    // The session is on the list behind the notice, but it must not open there.
    await eventually(async () =>
      assert.ok((await hive.state()).sessions.some((item) => item.id === id)),
    );
    const reminder = { id, folder, title: "Later" };
    await page.evaluate(
      (item) =>
        window.hive.reminders.set({ ...item, at: Date.now() + 3_600_000 }),
      reminder,
    );
    await page.evaluate(
      (item) =>
        (
          window as unknown as {
            __hive: { openReminder(value: typeof item): Promise<void> };
          }
        ).__hive.openReminder(item),
      reminder,
    );
    const left = await page.evaluate(() => window.hive.reminders.list());
    assert.deepEqual(
      left.map((item) => item.id),
      [id],
    );
  });
});
