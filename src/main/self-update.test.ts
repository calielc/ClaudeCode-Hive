import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  hasOtherHive,
  isInstalled,
  otherHiveRuns,
  otherHiveRunsNow,
  type Updater,
  windowsInstaller,
} from "./self-update.ts";

test("only a Windows app with its uninstaller is installed", () => {
  const folder = mkdtempSync(join(tmpdir(), "hive-installed-"));
  try {
    const executable = join(folder, "Hive.exe");
    assert.equal(isInstalled(executable, "win32"), false);
    writeFileSync(join(folder, "Uninstall Hive.exe"), "");
    assert.equal(isInstalled(executable, "win32"), true);
    assert.equal(isInstalled(executable, "darwin"), false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("another process id means that another Hive runs, and an incomplete list counts as yes", () => {
  assert.equal(hasOtherHive("12\r\nend\r\n", 12), false);
  assert.equal(hasOtherHive("end\n", 12), false);
  assert.equal(hasOtherHive("12\r\n34\r\nend\r\n", 12), true);
  assert.equal(hasOtherHive("12\r\n", 12), true);
  assert.equal(hasOtherHive("", 12), true);
});

test("Windows lists the processes of a program", {
  skip: process.platform === "win32" ? false : "only Windows has the list",
}, async () => {
  // No process runs from this path, and its characters must not become a part of the command.
  const nobody = "C:\\no 'such' $folder\\Hive.exe";
  assert.equal(await otherHiveRuns(nobody), false);
  assert.equal(otherHiveRunsNow(nobody), false);
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe");
  assert.equal(typeof (await otherHiveRuns(system)), "boolean");
});

function fakeUpdater(available: boolean) {
  const calls: string[] = [];
  const updater: Updater = {
    logger: console,
    autoDownload: true,
    autoInstallOnAppQuit: false,
    on: (event) => calls.push(`on ${event}`),
    setFeedURL: ({ url }) => calls.push(`feed ${url}`),
    checkForUpdates: async () => ({ isUpdateAvailable: available }),
    downloadUpdate: async () => calls.push("download"),
    quitAndInstall: (silent, run) => calls.push(`install ${silent} ${run}`),
  };
  return { updater, calls };
}

test("the installer downloads from the folder of the release, and installs without questions", async () => {
  const { updater, calls } = fakeUpdater(true);
  const installer = windowsInstaller(updater);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, true);
  await installer.download("https://x/v3.0.0/");
  installer.installOnQuit(false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  installer.install();
  assert.deepEqual(calls, [
    "on error",
    "feed https://x/v3.0.0/",
    "download",
    "install true true",
  ]);
});

test("a release without an update for this app is an error", async () => {
  const { updater, calls } = fakeUpdater(false);
  await assert.rejects(
    windowsInstaller(updater).download("https://x/"),
    /no update/,
  );
  assert.equal(calls.includes("download"), false);
});
