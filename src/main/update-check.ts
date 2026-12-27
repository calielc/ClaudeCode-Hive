import type { UpdateInfo } from "@shared/types";

const REPOSITORY = "calielc/ClaudeCode-Hive";
export const RELEASES_URL = `https://api.github.com/repos/${REPOSITORY}/releases`;
/** The files of a release must come from here. */
export const FILES_URL = `https://github.com/${REPOSITORY}/releases/download/`;

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

interface Version {
  core: [number, number, number];
  prerelease: string;
}

function parseVersion(text: string): Version | undefined {
  const match = text
    .trim()
    .replace(/^v/i, "")
    .match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!match) {
    return undefined;
  }
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? "",
  };
}

/**
 * True when `candidate` is a newer version than `current`. A text that is not a version is never newer.
 * A pre-release is older than the release with the same numbers. Two pre-releases of one version do not compare.
 */
export function isNewer(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const now = parseVersion(current);
  if (!next || !now) {
    return false;
  }
  for (let index = 0; index < 3; index += 1) {
    const difference = (next.core[index] ?? 0) - (now.core[index] ?? 0);
    if (difference !== 0) {
      return difference > 0;
    }
  }
  return next.prerelease === "" && now.prerelease !== "";
}

/** A newer release, with the address of the file that made it count. */
export interface FoundRelease {
  version: string;
  url: string;
  file: string;
}

function parseRelease(
  json: unknown,
  wanted: (name: string) => boolean,
): FoundRelease | undefined {
  if (typeof json !== "object" || json === null) {
    return undefined;
  }
  const release = json as Record<string, unknown>;
  const tag = release.tag_name;
  const url = release.html_url;
  if (release.draft === true || release.prerelease === true) {
    return undefined;
  }
  if (typeof tag !== "string" || typeof url !== "string") {
    return undefined;
  }
  if (!parseVersion(tag) || !/^https?:\/\//.test(url)) {
    return undefined;
  }
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const file = assets.find(
    (asset) =>
      typeof asset?.name === "string" &&
      wanted(asset.name) &&
      asset.state === "uploaded" &&
      typeof asset.browser_download_url === "string",
  )?.browser_download_url;
  return file
    ? { version: tag.trim().replace(/^v/i, ""), url, file }
    : undefined;
}

/**
 * The newest release of the list that is newer than `current` and has the wanted file. Most releases have no
 * installers, so the latest one is often not the right one. Drafts, pre-releases and bad entries do not count.
 */
export function pickRelease(
  json: unknown,
  current: string,
  wanted: (name: string) => boolean,
): FoundRelease | undefined {
  let best: FoundRelease | undefined;
  for (const entry of Array.isArray(json) ? json : []) {
    const release = parseRelease(entry, wanted);
    if (release && isNewer(release.version, best?.version ?? current)) {
      best = release;
    }
  }
  return best;
}

const PAGE_SIZE = 100;
/** A release with installers can be many releases back, because every merge makes a release. */
const MAX_PAGES = 10;

/** True when the page is full and all of it is newer than the app, so the next page can hold a newer release too. */
function mayHaveMore(json: unknown, current: string): boolean {
  return (
    Array.isArray(json) &&
    json.length === PAGE_SIZE &&
    !json.some(
      (entry) =>
        typeof entry?.tag_name === "string" &&
        parseVersion(entry.tag_name) !== undefined &&
        !isNewer(entry.tag_name, current),
    )
  );
}

/**
 * Asks for the releases and takes the newest usable one. It gives nothing when no release is newer.
 * It throws when a request fails, so the caller can try again soon.
 */
export async function fetchNewest(
  url: string,
  current: string,
  wanted: (name: string) => boolean,
  fetchFn: typeof fetch = fetch,
): Promise<FoundRelease | undefined> {
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await fetchFn(
      `${url}?per_page=${PAGE_SIZE}&page=${page}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "Hive-update-check",
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) {
      throw new Error(`The answer was ${response.status}.`);
    }
    const json: unknown = await response.json();
    const found = pickRelease(json, current, wanted);
    if (found || !mayHaveMore(json, current)) {
      return found;
    }
  }
  return undefined;
}

/** The part of the app that gets an update. Only an installed Windows app has one (see `self-update.ts`). */
export interface Installer {
  /** Downloads the update that `folder` describes and checks it against its hash. */
  download(folder: string): Promise<void>;
}

export interface UpdateCheckerOptions {
  current: string;
  url: string;
  /** The file that a release must have to count. */
  wanted: (name: string) => boolean;
  /** The address of that file must start with this text. */
  filePrefix?: string;
  /** Without one, the notice only links to the page of the release. */
  installer?: Installer;
  onFound: (info: UpdateInfo) => void;
  /** Time between two checks. */
  intervalMs?: number;
  /** Time before the first check, so the start of the app stays fast. */
  delayMs?: number;
  /** Time before the next try after a check failed, for example without a network. */
  retryMs?: number;
  /** Gets a line for each step. For tests and for finding faults. */
  log?: (message: string) => void;
  fetchFn?: typeof fetch;
}

/** After this many failed checks in a row, the checker waits the normal time again. */
const MAX_QUICK_RETRIES = 3;

/**
 * Checks for a newer release now and then. It tells the caller once for each new version, and once more when the
 * version is downloaded.
 * A failed check, for example on a laptop that wakes up without a network, tries again soon and not after hours.
 */
export class UpdateChecker {
  available: UpdateInfo | undefined;
  private readonly options: UpdateCheckerOptions;
  private timer: NodeJS.Timeout | undefined;
  private failures = 0;
  private stopped = false;

  constructor(options: UpdateCheckerOptions) {
    this.options = options;
  }

  private log(message: string): void {
    this.options.log?.(message);
  }

  private tell(info: UpdateInfo): void {
    if (
      info.version === this.available?.version &&
      info.ready === this.available.ready
    ) {
      return;
    }
    this.available = info;
    try {
      this.options.onFound(info);
    } catch (error) {
      // The release is kept in `available`, so a page that loads later can still ask for it.
      this.log(`The message to the windows failed: ${String(error)}`);
    }
  }

  /** One check. It gives true if it worked, with or without a newer release. */
  async check(): Promise<boolean> {
    const { url, current, wanted, filePrefix = "", installer } = this.options;
    let found: FoundRelease | undefined;
    try {
      found = await fetchNewest(url, current, wanted, this.options.fetchFn);
    } catch (error) {
      this.log(`The check failed: ${String(error)}`);
      return false;
    }
    this.log(
      `The check worked. The newer release is ${found?.version ?? "none"}.`,
    );
    if (!found?.file.startsWith(filePrefix)) {
      return true;
    }
    const { version, url: page, file } = found;
    if (this.available?.version === version && this.available.ready) {
      return true;
    }
    if (!installer) {
      this.tell({ version, url: page, ready: false });
      return true;
    }
    try {
      await installer.download(file.slice(0, file.lastIndexOf("/") + 1));
    } catch (error) {
      // The user can still download it by hand, and the next check tries again.
      this.log(`The download failed: ${String(error)}`);
      this.tell({ version, url: page, ready: false });
      return false;
    }
    this.log(`Version ${version} is ready.`);
    this.tell({ version, url: page, ready: true });
    return true;
  }

  start(): void {
    this.stopped = false;
    this.schedule(this.options.delayMs ?? 15_000);
  }

  private schedule(delayMs: number): void {
    if (this.stopped) {
      return;
    }
    this.timer = setTimeout(() => void this.run(), delayMs);
  }

  private async run(): Promise<void> {
    const worked = await this.check();
    this.failures = worked ? 0 : this.failures + 1;
    const interval = this.options.intervalMs ?? FOUR_HOURS_MS;
    const retry = this.options.retryMs ?? 60_000;
    this.schedule(
      worked || this.failures > MAX_QUICK_RETRIES ? interval : retry,
    );
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
