import { createRequire } from "node:module";
import { join } from "node:path";
import {
  type ElectronApplication,
  _electron as electron,
  type Locator,
  type Page,
} from "playwright-core";
import { workspaceDirectory } from "../src/main/workspaces";
import { createFixture, type Fixture } from "./fixture";

const root = process.cwd();

export interface HiveState {
  selectedTabId: string | null;
  layout: string;
  tabs: { id: string; title: string }[];
  sessions: { id: string }[];
  slots: (string | null)[];
  tabIds: string[];
  tags: Record<string, string>;
  detached: string[];
  agentViews: Record<string, string | null>;
  selectedFolder: string;
  workspaceBlocked: { folder: string; pid: number } | null;
  sidebarHidden: boolean;
  fontSize: number;
  update: { version: string; url: string; ready: boolean } | null;
  dismissedUpdate: string;
  reminders: {
    id: string;
    folder: string;
    workspace?: string;
    title: string;
    at: number;
    firedAt?: number;
  }[];
}

/** The folder of Hive where a workspace keeps its files, inside the data folder of a fixture. */
export function workspaceFolder(fixture: Fixture, folder: string): string {
  return workspaceDirectory(folder, join(fixture.home, ".claude-sessions"));
}

/** A running Hive with a fixture, and a few helpers to read it. */
/** The time that the app has to close before the test run ends its process. */
const CLOSE_TIMEOUT_MS = 15_000;

export interface Hive {
  app: ElectronApplication;
  page: Page;
  fixture: Fixture;
  /** The state of the page, from the test seam `window.__hive`. */
  state(): Promise<HiveState>;
  /** The text on the screen of the terminal of a session. */
  terminalText(id: string): Promise<string>;
  /** Opens the right-click menu with `open` and gives back the labels of its first level. No real menu shows. */
  openMenu(open: () => Promise<void>): Promise<string[]>;
  /** Clicks an item in the menu that `openMenu` opened. The labels lead through the submenus. */
  pickMenu(...path: string[]): Promise<void>;
  close(): Promise<void>;
}

/** What the tests keep in the main process of the app. */
export interface MenuSeam {
  lastMenu?: Electron.Menu;
  realPopup?: Electron.Menu["popup"];
}

type HiveSeam = { getState(): HiveState; terminalText(id: string): string };

/** Starts the built app (`out/main/index.js`) against a fresh fixture. Run `npm run build` first. */
export async function launchHive(
  options: {
    fixture?: Fixture;
    env?: Record<string, string>;
    args?: string[];
  } = {},
): Promise<Hive> {
  const fixture = options.fixture ?? createFixture();
  const script = join(root, "e2e", "fake-claude.cjs").replace(/\\/g, "/");
  if (/\s/.test(script)) {
    throw new Error(
      `The path of the e2e folder must not hold a space: ${script}`,
    );
  }
  // `HIVE_E2E_PACKAGED` is the path of a packaged app. Then the tests start that app and not the built files.
  const packaged = process.env.HIVE_E2E_PACKAGED;
  const electronPath =
    packaged ??
    (createRequire(join(root, "package.json"))("electron") as string);
  const app = await electron.launch({
    executablePath: electronPath,
    cwd: root,
    args: [
      ...(packaged ? [] : [join(root, "out", "main", "index.js")]),
      `--user-data-dir=${fixture.userData}`,
      // The sandbox of Chromium needs a setting on some Linux runners.
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
      ...(options.args ?? []),
    ],
    env: {
      ...(process.env as Record<string, string>),
      HOME: fixture.home,
      USERPROFILE: fixture.home,
      CLAUDE_CONFIG_DIR: join(fixture.home, ".claude"),
      // An empty value makes the app load the built files and not a dev server.
      ELECTRON_RENDERER_URL: "",
      HIVE_DEBUG: "1",
      HIVE_PTY_COMMAND: `node ${script}`,
      ...options.env,
    },
  });
  const page = await app.firstWindow();
  await page.locator(".sidebar").waitFor();
  // Playwright cannot click in a menu of the system. So the menu is kept and not shown, and a test clicks its items.
  await app.evaluate(({ Menu }) => {
    const seam = globalThis as unknown as MenuSeam;
    seam.realPopup = Menu.prototype.popup;
    Menu.prototype.popup = function () {
      seam.lastMenu = this;
    };
  });
  return {
    app,
    page,
    fixture,
    state: () =>
      page.evaluate(() =>
        (window as unknown as { __hive: HiveSeam }).__hive.getState(),
      ),
    terminalText: (id) =>
      page.evaluate(
        (sessionId) =>
          (window as unknown as { __hive: HiveSeam }).__hive.terminalText(
            sessionId,
          ),
        id,
      ),
    openMenu: async (open) => {
      await app.evaluate(() => {
        (globalThis as unknown as MenuSeam).lastMenu = undefined;
      });
      await open();
      let labels: string[] | undefined;
      await eventually(async () => {
        labels = await app.evaluate(() =>
          (globalThis as unknown as MenuSeam).lastMenu?.items
            .filter((item) => item.type !== "separator")
            .map((item) => item.label),
        );
        if (!labels) {
          throw new Error("The menu did not open.");
        }
      });
      return labels ?? [];
    },
    pickMenu: (...path) =>
      app.evaluate((_electron, labels) => {
        let menu = (globalThis as unknown as MenuSeam).lastMenu;
        let item: Electron.MenuItem | undefined;
        for (const label of labels) {
          item = menu?.items.find((entry) => entry.label === label);
          if (!item?.enabled) {
            throw new Error(`The menu has no item "${label}".`);
          }
          menu = item.submenu;
        }
        item?.click();
      }, path),
    close: async () => {
      // A close that never ends would block the whole run. After a few seconds, the process is ended by force.
      // The timer must stop when the app has closed. A timer that runs on keeps the test process alive for its whole time.
      let timer: NodeJS.Timeout | undefined;
      const closed = app.close().catch(() => undefined);
      const timeout = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), CLOSE_TIMEOUT_MS);
      });
      try {
        if ((await Promise.race([closed, timeout])) === "timeout") {
          app.process().kill();
        }
      } finally {
        clearTimeout(timer);
      }
      fixture.cleanup();
    },
  };
}

/** Tries a check again and again until it passes or the time is over. The last failure is the error. */
export async function eventually(
  check: () => Promise<void> | void,
  timeoutMs = 10_000,
  intervalMs = 150,
): Promise<void> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() > end) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
}

/** The card of an open session in the left panel. */
export function card(page: Page, title: string): Locator {
  return page.locator(".card", {
    has: page.locator(".card-title", { hasText: title }),
  });
}

/** The plain row of a session that is not open. */
export function row(page: Page, title: string): Locator {
  return page.locator(".row", {
    has: page.locator(".row-title", { hasText: title }),
  });
}

/** The tab of a session in the top bar. */
export function tab(page: Page, title: string): Locator {
  return page.locator(".tab", {
    has: page.locator(".tab-title", { hasText: title }),
  });
}

/**
 * After a new selection, the app moves the keyboard to the terminal at 0, 80 and 300 ms. A test that moves the focus
 * itself, for example to a card, must wait until these moves are over. This is the one place for a fixed wait.
 */
export async function settleFocus(page: Page): Promise<void> {
  await page.waitForTimeout(400);
}
