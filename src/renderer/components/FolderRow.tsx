import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { openTypedFolder, pickFolder, switchWorkspace } from "../actions";
import { abbreviatePath } from "../format";
import { getState, useStore } from "../state";

const PICK_ID = "folder-option-pick";

/** The home folder shows as its own name, for example "calie", because a lone "~" is a tiny glyph. Other folders start with "~". */
function folderLabel(folder: string): string {
  const home = window.hive.home;
  if (home && folder === home) {
    return home.split(/[\\/]/).filter(Boolean).pop() ?? home;
  }
  return abbreviatePath(folder, home);
}

/** Windows ignores the case of a path, so a path that was typed in another case is the same folder. */
function sameFolder(left: string, right: string): boolean {
  return window.hive.platform === "win32"
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

function optionId(index: number, count: number): string {
  return index === count ? PICK_ID : `folder-option-${index}`;
}

/**
 * The folder field with the list of visited folders. You can type a path into it: Enter opens the folder, and Escape
 * or a click elsewhere drops the text. The toggle and the arrow keys open the list. Its last item opens the picker.
 */
export function FolderRow() {
  const selected = useStore((state) => state.selectedFolder);
  // The text that you type. Null while you do not type, and the field then shows the selected folder by name.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  // The visited folders while the list is open, and null while it is closed.
  const [folders, setFolders] = useState<string[] | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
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
    if (event.key === "Enter" && open && active !== null) {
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
      <label htmlFor="folder-field">Folder</label>
      <div className="folder-combo">
        <input
          ref={field}
          id="folder-field"
          type="text"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="none"
          aria-controls="folder-list"
          aria-expanded={open}
          aria-activedescendant={
            open && active !== null ? optionId(active, count) : undefined
          }
          className={invalid ? "invalid" : ""}
          aria-invalid={invalid}
          value={draft ?? folderLabel(selected)}
          title={invalid ? "This is not a folder" : selected}
          onFocus={(event) => {
            // While you type, the field shows the full path.
            setDraft(selected);
            const input = event.currentTarget;
            setTimeout(() => input.select(), 0);
          }}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
            setActive(null);
          }}
          onKeyDown={(event) => {
            if (listKey(event)) {
              return;
            }
            const input = event.currentTarget;
            if (event.key === "Enter") {
              event.preventDefault();
              void openTypedFolder(input.value).then((opened) => {
                if (opened) {
                  close();
                  input.blur();
                } else {
                  setInvalid(true);
                }
              });
            } else if (event.key === "Escape") {
              input.blur();
            }
          }}
          onBlur={() => {
            setDraft(null);
            setInvalid(false);
          }}
        />
        <button
          type="button"
          className="folder-toggle"
          aria-label="Show visited folders"
          title="Show visited folders"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => (open ? close() : void show(null))}
          onKeyDown={(event) => {
            listKey(event);
          }}
        >
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            <path d="M3 4.5 6 7.5 9 4.5" />
          </svg>
        </button>
        {folders && (
          // A press on the list keeps the focus in the field.
          <ul
            id="folder-list"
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
                id={optionId(index, count)}
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: The listbox pattern of a combobox: the field keeps the focus and points at the active option.
                role="option"
                aria-selected={sameFolder(folder, selected)}
                title={folder}
                className={`folder-option${index === active ? " active" : ""}${sameFolder(folder, selected) ? " current" : ""}`}
                onClick={() => pick(index)}
              >
                {folderLabel(folder)}
              </li>
            ))}
            {/* biome-ignore lint/a11y/useFocusableInteractive: The listbox pattern of a combobox: the field keeps the focus and points at the active option. */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: The keys of the field pick the active option. */}
            <li
              id={PICK_ID}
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
