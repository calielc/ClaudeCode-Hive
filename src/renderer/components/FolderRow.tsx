import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { pickFolder, switchWorkspace } from "../actions";
import { abbreviatePath } from "../format";
import { getState, useStore } from "../state";

/** The home folder shows as its own name, for example "calie", because a lone "~" is a tiny glyph. Other folders start with "~". */
function folderLabel(folder: string, fullPath: boolean): string {
  const home = window.hive.home;
  if (fullPath) {
    return folder;
  }
  if (home && folder === home) {
    return home.split(/[\\/]/).filter(Boolean).pop() ?? home;
  }
  return abbreviatePath(folder, home);
}

/** Windows ignores the case of a path, so a path in another case is the same folder. */
function sameFolder(left: string, right: string): boolean {
  return window.hive.platform === "win32"
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function optionId(prefix: string, index: number, count: number): string {
  return index === count
    ? `${prefix}-option-pick`
    : `${prefix}-option-${index}`;
}

interface FolderRowProps {
  /** The start of every element id. A page with two rows gives each row its own prefix. */
  idPrefix?: string;
  /** Shows the whole path of each folder, with no "~" for the home folder. */
  fullPath?: boolean;
}

/**
 * The folder field. It shows the open folder, and a click opens the list of visited folders. The last item of the
 * list opens the folder picker. The arrow keys open the list, and Escape or a click elsewhere closes it.
 */
export function FolderRow({
  idPrefix = "folder",
  fullPath = false,
}: FolderRowProps) {
  const selected = useStore((state) => state.selectedFolder);
  // The visited folders while the list is open, and null while it is closed.
  const [folders, setFolders] = useState<string[] | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  // The number of the last request to open or close the list. An answer for an older request is dropped.
  const request = useRef(0);
  const open = folders !== null;

  const close = useCallback((): void => {
    request.current += 1;
    setFolders(null);
    setActive(null);
  }, []);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    // A press or the keyboard focus outside the row closes the list.
    const outside = (event: Event): void => {
      if (!root.current?.contains(event.target as Node)) {
        close();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open, close]);

  /** Reads the list again each time it opens. The current folder is always in it. */
  const show = async (first: number | null): Promise<void> => {
    request.current += 1;
    const mine = request.current;
    const listed = (await window.hive.workspace.list()).map(
      (item) => item.folder,
    );
    if (mine !== request.current) {
      return;
    }
    const current = getState().selectedFolder;
    setFolders(
      listed.some((folder) => sameFolder(folder, current))
        ? listed
        : [current, ...listed],
    );
    setActive(first);
  };

  const pick = (index: number): void => {
    const list = folders ?? [];
    close();
    field.current?.blur();
    const folder = list[index];
    if (folder === undefined) {
      void pickFolder();
    } else {
      void switchWorkspace(folder);
    }
  };

  /** The arrow keys, Enter on an active option and Escape on an open list. Gives true when it used the key. */
  const listKey = (event: KeyboardEvent): boolean => {
    // The picker item is the last option, after the folders.
    const last = folders?.length ?? 0;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        void show(0);
      } else if (event.key === "ArrowDown") {
        setActive(active === null ? 0 : Math.min(active + 1, last));
      } else {
        setActive(active === null ? 0 : Math.max(active - 1, 0));
      }
      return true;
    }
    if (
      (event.key === "Enter" || event.key === " ") &&
      open &&
      active !== null
    ) {
      event.preventDefault();
      pick(active);
      return true;
    }
    if (event.key === "Escape" && open) {
      close();
      return true;
    }
    return false;
  };

  const count = folders?.length ?? 0;
  return (
    <div className="folder-row" ref={root}>
      <label htmlFor={`${idPrefix}-field`}>Folder</label>
      <div className="folder-combo">
        <button
          ref={field}
          id={`${idPrefix}-field`}
          type="button"
          className="folder-field"
          role="combobox"
          aria-haspopup="listbox"
          aria-controls={`${idPrefix}-list`}
          aria-expanded={open}
          aria-activedescendant={
            open && active !== null
              ? optionId(idPrefix, active, count)
              : undefined
          }
          title={selected}
          onClick={() => (open ? close() : void show(null))}
          onKeyDown={listKey}
        >
          <span className="folder-name">{folderLabel(selected, fullPath)}</span>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M3 4.5 6 7.5 9 4.5" />
          </svg>
        </button>
        {folders && (
          // A press on the list keeps the focus in the field.
          <ul
            id={`${idPrefix}-list`}
            className="folder-list"
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: The listbox pattern of a combobox: the field keeps the focus and points at the active option.
            role="listbox"
            aria-label="Visited folders"
            onMouseDown={(event) => event.preventDefault()}
          >
            {folders.map((folder, index) => (
              // biome-ignore lint/a11y/useFocusableInteractive: The listbox pattern of a combobox: the field keeps the focus and points at the active option.
              // biome-ignore lint/a11y/useKeyWithClickEvents: The keys of the field pick the active option.
              <li
                key={folder}
                id={optionId(idPrefix, index, count)}
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: The listbox pattern of a combobox: the field keeps the focus and points at the active option.
                role="option"
                aria-selected={sameFolder(folder, selected)}
                title={folder}
                className={`folder-option${index === active ? " active" : ""}${sameFolder(folder, selected) ? " current" : ""}`}
                onClick={() => pick(index)}
              >
                {folderLabel(folder, fullPath)}
              </li>
            ))}
            {/* biome-ignore lint/a11y/useFocusableInteractive: The listbox pattern of a combobox: the field keeps the focus and points at the active option. */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: The keys of the field pick the active option. */}
            <li
              id={`${idPrefix}-option-pick`}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: The listbox pattern of a combobox: the field keeps the focus and points at the active option.
              role="option"
              aria-selected={false}
              className={`folder-option folder-pick${active === count ? " active" : ""}`}
              onClick={() => pick(count)}
            >
              Select a new folder…
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}
