export function relativeAge(date: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - date) / 1000));
  if (seconds < 60) {
    return "now";
  }
  if (seconds < 3600) {
    return `${Math.floor(seconds / 60)}m`;
  }
  if (seconds < 86400) {
    return `${Math.floor(seconds / 3600)}h`;
  }
  return `${Math.floor(seconds / 86400)}d`;
}

/** 950 stays 950. 12345 becomes "12k". 1234567 becomes "1.2M". */
export function compactCount(count: number): string {
  if (count < 1000) {
    return String(count);
  }
  if (count < 1_000_000) {
    return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0)}k`;
  }
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export type ModelFamily = "fable" | "opus" | "sonnet" | "haiku" | "other";

/** The family of a model id, for its badge: F, O, S or H. Any other model has the family "other". */
export function modelFamily(raw: string): ModelFamily {
  const id = raw.toLowerCase();
  for (const family of ["fable", "opus", "sonnet", "haiku"] as const) {
    if (id.includes(family)) {
      return family;
    }
  }
  return "other";
}

/** "claude-sonnet-5-5" becomes "Sonnet 5.5". "claude-opus-4-1-20250805" becomes "Opus 4.1". */
export function shortModelName(raw: string): string {
  const parts = raw.replace("claude-", "").split("-");
  const family = parts.find((part) => /^[a-z]+$/i.test(part)) ?? raw;
  const version = parts
    .filter((part) => /^\d+$/.test(part) && part.length < 6)
    .join(".");
  const name = family.charAt(0).toUpperCase() + family.slice(1);
  return version ? `${name} ${version}` : name;
}

export function countdown(
  target: number | null,
  now: number = Date.now(),
): string {
  if (target === null) {
    return "";
  }
  const minutes = Math.max(0, Math.floor((target - now) / 60000));
  if (minutes < 60) {
    return `${minutes}m`;
  }
  if (minutes < 1440) {
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
}

export function abbreviatePath(path: string, home: string): string {
  return home && path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

/** The path of a session below its workspace, or undefined when it is not in a sub folder. */
export function subfolderLabel(
  workspace: string,
  folder: string | undefined,
): string | undefined {
  // Only Windows paths start with a drive or a share, and Windows ignores the case.
  const fold = (path: string): string =>
    /^([a-z]:|\\\\)/i.test(path) ? path.toLowerCase() : path;
  const parent = workspace.replace(/[\\/]+$/, "");
  if (!folder || !fold(folder).startsWith(fold(parent))) {
    return undefined;
  }
  const rest = folder.slice(parent.length);
  return /^[\\/]./.test(rest) ? rest.slice(1) : undefined;
}

/** The title of a branch: the name that the user gave, or the title of the parent with a note. */
export function branchTitle(name: string, parentTitle: string): string {
  const trimmed = name.trim();
  return trimmed === "" ? `Branch of ${parentTitle}` : trimmed;
}
