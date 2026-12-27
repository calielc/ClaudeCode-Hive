import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchNewest,
  isNewer,
  pickRelease,
  UpdateChecker,
} from "./update-check.ts";

const release = {
  tag_name: "v2.1.0",
  html_url: "https://github.com/calielc/ClaudeCode-Hive/releases/tag/v2.1.0",
  draft: false,
  prerelease: false,
  assets: [asset("latest.yml", "v2.1.0")],
};

function asset(name: string, tag: string, state = "uploaded") {
  return { name, state, browser_download_url: `https://files/${tag}/${name}` };
}

const wanted = (name: string) => name === "latest.yml";

/** A release with the given tag, and with installers unless `assets` says otherwise. */
function tagged(tag: string, assets = [asset("latest.yml", tag)]) {
  return { ...release, tag_name: tag, assets };
}

function answer(body: unknown, status = 200): typeof fetch {
  return (() =>
    Promise.resolve(
      new Response(JSON.stringify(body), { status }),
    )) as typeof fetch;
}

test("a higher version is newer, a lower or equal one is not", () => {
  assert.equal(isNewer("2.0.1", "2.0.0"), true);
  assert.equal(isNewer("2.1.0", "2.0.9"), true);
  assert.equal(isNewer("3.0.0", "2.9.9"), true);
  assert.equal(isNewer("v2.10.0", "2.9.0"), true);
  assert.equal(isNewer("2.0.0", "2.0.0"), false);
  assert.equal(isNewer("1.9.9", "2.0.0"), false);
});

test("a pre-release is older than its release, and text that is no version is never newer", () => {
  assert.equal(isNewer("2.1.0", "2.1.0-beta.1"), true);
  assert.equal(isNewer("2.1.0-beta.1", "2.1.0"), false);
  assert.equal(isNewer("2.1.0-beta.2", "2.1.0-beta.1"), false);
  assert.equal(isNewer("latest", "2.0.0"), false);
  assert.equal(isNewer("2.1", "2.0.0"), false);
  assert.equal(isNewer("2.1.0", "dev"), false);
});

test("pickRelease takes the newest release with the wanted file", () => {
  const list = [
    tagged("v2.4.0", []),
    tagged("v2.3.0", [asset("latest.yml", "v2.3.0", "new")]),
    tagged("v2.1.0"),
    tagged("v2.2.0"),
  ];
  assert.deepEqual(pickRelease(list, "2.0.0", wanted), {
    version: "2.2.0",
    url: release.html_url,
    file: "https://files/v2.2.0/latest.yml",
  });
  assert.equal(pickRelease(list, "2.2.0", wanted), undefined);
});

test("pickRelease refuses drafts, pre-releases and entries of the wrong shape", () => {
  for (const bad of [
    { ...release, draft: true },
    { ...release, prerelease: true },
    { ...release, tag_name: "nightly" },
    { ...release, html_url: "file:///x" },
    { ...release, assets: [null, { name: 5 }] },
    { tag_name: 5 },
    null,
    "text",
  ]) {
    assert.equal(pickRelease([bad], "2.0.0", wanted), undefined);
  }
  assert.equal(pickRelease("not a list", "2.0.0", wanted), undefined);
});

test("fetchNewest reads more pages while a full page has only newer releases", async () => {
  const pages: string[] = [];
  const fetchFn = ((url: string) => {
    pages.push(new URL(url).searchParams.get("page") ?? "");
    return Promise.resolve(
      new Response(
        JSON.stringify(
          pages.length === 1
            ? Array.from({ length: 100 }, (_, i) => tagged(`v3.${i}.0`, []))
            : [tagged("v2.5.0")],
        ),
      ),
    );
  }) as typeof fetch;
  const found = await fetchNewest("http://x", "2.0.0", wanted, fetchFn);
  assert.equal(found?.version, "2.5.0");
  assert.deepEqual(pages, ["1", "2"]);
});

test("fetchNewest stops at the version of the app, and throws when the request fails", async () => {
  let calls = 0;
  const full = Array.from({ length: 100 }, (_, i) => tagged(`v2.${i}.0`, []));
  const counted = (() => {
    calls += 1;
    return Promise.resolve(new Response(JSON.stringify(full)));
  }) as typeof fetch;
  assert.equal(
    await fetchNewest("http://x", "2.50.0", wanted, counted),
    undefined,
  );
  assert.equal(calls, 1);
  await assert.rejects(
    fetchNewest("http://x", "2.0.0", wanted, answer({}, 404)),
    /404/,
  );
  const offline = (() => Promise.reject(new Error("offline"))) as typeof fetch;
  await assert.rejects(
    fetchNewest("http://x", "2.0.0", wanted, offline),
    /offline/,
  );
});

test("a downloaded version is ready, and it is downloaded once", async () => {
  const told: string[] = [];
  const folders: string[] = [];
  const checker = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    installer: { download: async (folder) => void folders.push(folder) },
    onFound: (info) => told.push(`${info.version} ${info.ready}`),
    fetchFn: ((url: string, init: RequestInit) =>
      answer([release])(url, init)) as typeof fetch,
  });
  assert.equal(await checker.check(), true);
  assert.equal(await checker.check(), true);
  assert.deepEqual(folders, ["https://files/v2.1.0/"]);
  assert.deepEqual(told, ["2.1.0 true"]);
});

test("a failed download gives the notice with the link, and a later try makes it ready", async () => {
  const told: string[] = [];
  let broken = true;
  const checker = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    installer: {
      download: () =>
        broken
          ? Promise.reject(new Error("the hash is wrong"))
          : Promise.resolve(),
    },
    onFound: (info) => told.push(`${info.version} ${info.ready}`),
    fetchFn: ((url: string, init: RequestInit) =>
      answer([release])(url, init)) as typeof fetch,
  });
  assert.equal(await checker.check(), false);
  broken = false;
  assert.equal(await checker.check(), true);
  assert.deepEqual(told, ["2.1.0 false", "2.1.0 true"]);
});

test("a file from another place does not count", async () => {
  const checker = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    filePrefix: "https://github.com/",
    onFound: () => assert.fail("it must not count"),
    fetchFn: answer([release]),
  });
  assert.equal(await checker.check(), true);
  assert.equal(checker.available, undefined);
});

test("the checker tells the caller once for each new version", async () => {
  const found: string[] = [];
  let body: unknown = [release];
  const checker = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    onFound: (info) => found.push(info.version),
    fetchFn: ((url: string, init: RequestInit) =>
      answer(body)(url, init)) as typeof fetch,
  });
  await checker.check();
  await checker.check();
  assert.deepEqual(found, ["2.1.0"]);
  assert.equal(checker.available?.version, "2.1.0");
  body = [tagged("v2.2.0")];
  await checker.check();
  assert.deepEqual(found, ["2.1.0", "2.2.0"]);
});

test("the checker says nothing when the release is not newer", async () => {
  const found: string[] = [];
  const checker = new UpdateChecker({
    current: "2.1.0",
    url: "http://x",
    wanted,
    onFound: (info) => found.push(info.version),
    fetchFn: answer([release]),
  });
  await checker.check();
  assert.deepEqual(found, []);
  assert.equal(checker.available, undefined);
});

test("a failed check gives false and a line in the log, and a good check gives true", async () => {
  const lines: string[] = [];
  const offline = (() => Promise.reject(new Error("offline"))) as typeof fetch;
  const failing = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    onFound: () => undefined,
    log: (line) => lines.push(line),
    fetchFn: offline,
  });
  assert.equal(await failing.check(), false);
  assert.match(lines.join(" "), /check failed.*offline/);

  const working = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    onFound: () => undefined,
    fetchFn: answer([release]),
  });
  assert.equal(await working.check(), true);
});

test("a check that failed is tried again soon, and the release is found then", async () => {
  const found: string[] = [];
  let calls = 0;
  const checker = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    delayMs: 5,
    retryMs: 20,
    // A long normal time proves that the second try came from the quick retry.
    intervalMs: 60_000,
    onFound: (info) => found.push(info.version),
    fetchFn: (() => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(new Response(JSON.stringify([release])));
    }) as typeof fetch,
  });
  checker.start();
  try {
    const end = Date.now() + 3000;
    while (found.length === 0 && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(found, ["2.1.0"]);
    assert.equal(calls, 2);
  } finally {
    checker.stop();
  }
});

test("a message to the windows that fails does not hide the release", async () => {
  const checker = new UpdateChecker({
    current: "2.0.0",
    url: "http://x",
    wanted,
    onFound: () => {
      throw new Error("the window is not ready");
    },
    fetchFn: answer([release]),
  });
  assert.equal(await checker.check(), true);
  assert.equal(checker.available?.version, "2.1.0");
});
