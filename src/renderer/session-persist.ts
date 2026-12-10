import { MAX_PANES, type PaneState } from "./panes";

export interface Tab {
  id: string;
  folder: string;
  title: string;
  /** True for a session that already exists, false for a new one. */
  resume: boolean;
  /** Hive deletes the history of this session when it ends. */
  temporary?: boolean;
}

/**
 * The open tabs and which pane shows which. The main process keeps them in the `tabs.json` file of the workspace, so a
 * reload of the page or a restart of Hive can show the same tabs again. After a reload the processes behind the tabs
 * still run, and the restored terminals attach to them. After a restart, the sessions resume.
 */
export interface SavedSession
  extends Pick<
    PaneState,
    "tabIds" | "detached" | "slots" | "activePane" | "selectedTabId"
  > {
  tabs: Tab[];
}

const PANES = MAX_PANES;

const isString = (value: unknown): value is string => typeof value === "string";

/** Reads a saved session. Anything that does not fit is dropped, so a bad value can never break the start. */
export function parseSession(raw: string | null): SavedSession | null {
  if (!raw) {
    return null;
  }
  try {
    return parseSessionValue(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Reads a saved session that is already parsed, like the tabs of a workspace. */
export function parseSessionValue(value: unknown): SavedSession | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const saved = value as Record<string, unknown>;
  if (!Array.isArray(saved.tabs)) {
    return null;
  }
  const tabs: Tab[] = [];
  for (const item of saved.tabs as Record<string, unknown>[]) {
    if (
      item &&
      isString(item.id) &&
      isString(item.folder) &&
      isString(item.title) &&
      !tabs.some((tab) => tab.id === item.id)
    ) {
      tabs.push({
        id: item.id,
        folder: item.folder,
        title: item.title,
        resume: item.resume !== false,
        ...(item.temporary === true && { temporary: true }),
      });
    }
  }
  const known = new Set(tabs.map((tab) => tab.id));
  const idList = (list: unknown): string[] =>
    Array.isArray(list)
      ? list.filter((id): id is string => isString(id) && known.has(id))
      : [];
  const tabIds = tabs.map((tab) => tab.id);
  const rawSlots = Array.isArray(saved.slots) ? saved.slots : [];
  const slots = Array.from({ length: PANES }, (_, index) => {
    const id = rawSlots[index];
    return isString(id) && known.has(id) ? id : null;
  });
  const selected =
    isString(saved.selectedTabId) && known.has(saved.selectedTabId)
      ? saved.selectedTabId
      : null;
  const activePane =
    typeof saved.activePane === "number" &&
    saved.activePane >= 0 &&
    saved.activePane < PANES
      ? saved.activePane
      : 0;
  return {
    tabs,
    tabIds,
    detached: idList(saved.detached),
    slots,
    activePane,
    selectedTabId: selected,
  };
}
