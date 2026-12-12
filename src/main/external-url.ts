/** Only web and mail links open outside the app. Anything else, such as `file:` or a program link, is refused. */
export function isOpenable(url: string): boolean {
  try {
    return ["http:", "https:", "mailto:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

/**
 * True for the pages of the app itself: the dev server, or the one built page `pageUrl` (the `file:` address of
 * `index.html`, with any hash). Every other address, also a `file:` address of another file, is a link to the outside.
 */
export function isAppUrl(
  url: string,
  rendererUrl: string | undefined,
  pageUrl?: string,
): boolean {
  if (url.startsWith("file:")) {
    if (!pageUrl) {
      return false;
    }
    try {
      return new URL(url).pathname === new URL(pageUrl).pathname;
    } catch {
      return false;
    }
  }
  return Boolean(rendererUrl && url.startsWith(rendererUrl));
}
