import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Installer } from "./update-check";

/** True for an app that the Windows installer put in place, because the installer writes its uninstaller next to it. */
export function isInstalled(
  executable: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const name = basename(executable, ".exe");
  return (
    platform === "win32" &&
    existsSync(join(dirname(executable), `Uninstall ${name}.exe`))
  );
}

/**
 * Lists the main processes of the program at `HIVE_SELF`. A window and a helper of Electron run the same program with
 * `--type=`, so they do not count. The path goes through the environment, so no character of it is code.
 */
const LIST_COMMAND =
  "$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:HIVE_SELF -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.ProcessId }; 'end'";

function listArguments(executable: string) {
  return {
    file: join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    ),
    args: ["-NoProfile", "-NonInteractive", "-Command", LIST_COMMAND],
    options: {
      encoding: "utf8" as const,
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, HIVE_SELF: executable },
    },
  };
}

/**
 * True when the list names another process than `own`. A list without its end mark is not complete, and it also gives
 * true, because the installer ends every Hive that runs from its folder.
 */
export function hasOtherHive(output: string, own: number): boolean {
  const lines = output.split(/\r?\n/).map((line) => line.trim());
  return (
    !lines.includes("end") ||
    lines.some((line) => /^\d+$/.test(line) && Number(line) !== own)
  );
}

/** True when another Hive runs from the same installed program, or when Windows does not say. */
export function otherHiveRuns(executable: string): Promise<boolean> {
  const { file, args, options } = listArguments(executable);
  return new Promise((resolve) => {
    execFile(file, args, options, (error, output) =>
      resolve(error !== null || hasOtherHive(output, process.pid)),
    );
  });
}

/** The same answer for the end of the app, which cannot wait for a promise. */
export function otherHiveRunsNow(executable: string): boolean {
  const { file, args, options } = listArguments(executable);
  try {
    return hasOtherHive(execFileSync(file, args, options), process.pid);
  } catch {
    return true;
  }
}

/** The part of `autoUpdater` of electron-updater that Hive uses. */
export interface Updater {
  logger: unknown;
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: "error", listener: () => void): unknown;
  setFeedURL(options: {
    provider: "generic";
    url: string;
    useMultipleRangeRequest: boolean;
  }): void;
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean } | null>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
}

export interface WindowsInstaller extends Installer {
  /** Closes the app, installs the update and starts the app again. */
  install(): void;
  /** Says if the update can install when the app closes. */
  installOnQuit(allowed: boolean): void;
}

export function windowsInstaller(updater: Updater): WindowsInstaller {
  updater.logger = null;
  updater.autoDownload = false;
  // The updater looks at this value after the download and again at the end of the app.
  updater.autoInstallOnAppQuit = true;
  // Without a listener, an error event ends the app. The promises of the calls report the same errors.
  updater.on("error", () => undefined);
  return {
    async download(folder) {
      // GitHub does not answer a request for several ranges at once.
      updater.setFeedURL({
        provider: "generic",
        url: folder,
        useMultipleRangeRequest: false,
      });
      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable) {
        throw new Error("The release has no update for this app.");
      }
      await updater.downloadUpdate();
    },
    install: () => updater.quitAndInstall(true, true),
    installOnQuit: (allowed) => {
      updater.autoInstallOnAppQuit = allowed;
    },
  };
}
