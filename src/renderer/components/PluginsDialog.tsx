import { useEffect, useRef, useState } from "react";
import { abbreviatePath } from "../format";
import { useStore } from "../state";

interface Row {
  id: number;
  path: string;
}

let nextId = 1;

/** The settings dialog for the plugin directories of the open workspace. It edits the file `plugins.json` of the workspace. */
export function PluginsDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => window.hive.plugins.onEdit(() => setOpen(true)), []);
  return open ? <Editor onClose={() => setOpen(false)} /> : null;
}

function Editor({ onClose }: { onClose: () => void }) {
  const folder = useStore((state) => state.selectedFolder);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [exists, setExists] = useState<boolean[]>([]);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.hive.plugins
      .read(folder)
      .then((paths) => setRows(paths.map((path) => ({ id: nextId++, path }))));
  }, [folder]);

  // The paths are checked a moment after the last edit, so a missing path shows a red border.
  useEffect(() => {
    if (!rows) {
      return undefined;
    }
    const timer = setTimeout(() => {
      void window.hive.plugins
        .check(
          folder,
          rows.map((row) => row.path),
        )
        .then(setExists);
    }, 250);
    return () => clearTimeout(timer);
  }, [rows, folder]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const loaded = rows !== null;
  useEffect(() => {
    if (loaded) {
      dialog.current?.querySelector("input")?.focus();
    }
  }, [loaded]);

  const change = (id: number, path: string): void =>
    setRows(
      (current) =>
        current?.map((row) => (row.id === id ? { ...row, path } : row)) ?? null,
    );

  const pick = async (start: string): Promise<string | null> => {
    const picked = await window.hive.pickFolder(start || folder);
    return picked ? abbreviatePath(picked, window.hive.home) : null;
  };

  const save = async (): Promise<void> => {
    if (!rows) {
      return;
    }
    try {
      await window.hive.plugins.write(
        folder,
        rows.map((row) => row.path),
      );
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div className="modal-backdrop">
      <div
        ref={dialog}
        className="modal plugins-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plugins-title"
      >
        <h2 id="plugins-title">Plugin directories</h2>
        <p className="modal-note">
          These plugins belong to the workspace{" "}
          <strong>{abbreviatePath(folder, window.hive.home)}</strong>. Every
          session of the workspace loads them. A relative path starts in the
          folder of the workspace. Changes apply to sessions that start after
          you save.
        </p>
        <div className="plugins-rows">
          {rows?.length === 0 && (
            <p className="modal-empty">This workspace has no plugins yet.</p>
          )}
          {rows?.map((row, index) => (
            <div className="plugins-line" key={row.id}>
              <input
                aria-label="Plugin directory"
                placeholder="Plugin directory or .zip file"
                className={exists[index] === false ? "invalid" : ""}
                value={row.path}
                onChange={(event) => change(row.id, event.target.value)}
              />
              <button
                type="button"
                className="modal-button"
                onClick={() =>
                  void pick(row.path).then((path) => {
                    if (path) {
                      change(row.id, path);
                    }
                  })
                }
              >
                Browse…
              </button>
              <button
                type="button"
                className="icon-button plugins-remove"
                title="Remove this plugin directory"
                aria-label="Remove this plugin directory"
                onClick={() =>
                  setRows(
                    (current) =>
                      current?.filter((item) => item.id !== row.id) ?? null,
                  )
                }
              >
                <svg
                  viewBox="0 0 14 14"
                  width="14"
                  height="14"
                  aria-hidden="true"
                >
                  <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
                </svg>
              </button>
            </div>
          ))}
        </div>
        <div className="plugins-add">
          <button
            type="button"
            className="modal-button"
            onClick={() =>
              setRows((current) => [
                ...(current ?? []),
                { id: nextId++, path: "" },
              ])
            }
          >
            + Add plugin directory
          </button>
        </div>
        {error && <p className="modal-error">{error}</p>}
        <div className="modal-actions">
          <button
            type="button"
            className="modal-link"
            onClick={() => window.hive.plugins.openFile(folder)}
          >
            Open the JSON file
          </button>
          <span className="modal-spacer" />
          <button type="button" className="modal-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="modal-button primary"
            disabled={rows === null}
            onClick={() => void save()}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
