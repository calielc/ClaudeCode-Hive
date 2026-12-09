import type { PluginEntry, PluginEntryCheck } from "@shared/types";
import { useEffect, useRef, useState } from "react";
import { abbreviatePath } from "../format";

interface Row {
  id: number;
  folder: string;
  plugins: { id: number; path: string }[];
}

let nextId = 1;

function toRows(entries: PluginEntry[]): Row[] {
  return entries.map((entry) => ({
    id: nextId++,
    folder: entry.folder,
    plugins: entry.plugins.map((path) => ({ id: nextId++, path })),
  }));
}

function toEntries(rows: Row[]): PluginEntry[] {
  return rows.map((row) => ({
    folder: row.folder,
    plugins: row.plugins.map((plugin) => plugin.path),
  }));
}

const ALL = "*";

/** The settings dialog for the plugin directories of each folder. It edits the file `plugins.json`. */
export function PluginsDialog() {
  const [open, setOpen] = useState(false);
  useEffect(() => window.hive.plugins.onEdit(() => setOpen(true)), []);
  return open ? <Editor onClose={() => setOpen(false)} /> : null;
}

function Editor({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [checks, setChecks] = useState<PluginEntryCheck[]>([]);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.hive.plugins.read().then((entries) => setRows(toRows(entries)));
  }, []);

  // The paths are checked a moment after the last edit, so a missing path shows a red border.
  useEffect(() => {
    if (!rows) {
      return undefined;
    }
    const timer = setTimeout(() => {
      void window.hive.plugins.check(toEntries(rows)).then(setChecks);
    }, 250);
    return () => clearTimeout(timer);
  }, [rows]);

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

  const change = (id: number, patch: Partial<Row>): void =>
    setRows(
      (current) =>
        current?.map((row) => (row.id === id ? { ...row, ...patch } : row)) ??
        null,
    );
  const changePlugins = (
    id: number,
    edit: (plugins: Row["plugins"]) => Row["plugins"],
  ): void =>
    setRows(
      (current) =>
        current?.map((row) =>
          row.id === id ? { ...row, plugins: edit(row.plugins) } : row,
        ) ?? null,
    );

  const pick = async (start: string): Promise<string | null> => {
    const folder = await window.hive.pickFolder(start);
    return folder ? abbreviatePath(folder, window.hive.home) : null;
  };

  const save = async (): Promise<void> => {
    if (!rows) {
      return;
    }
    try {
      await window.hive.plugins.write(toEntries(rows));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const hasAll = rows?.some((row) => row.folder.trim() === ALL) ?? false;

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
          A session loads the plugins of its folder and of every folder above
          it. Changes apply to sessions that start after you save.
        </p>
        <div className="plugins-rows">
          {rows?.length === 0 && (
            <p className="modal-empty">No folder has plugins yet.</p>
          )}
          {rows?.map((row, index) => {
            const check = checks[index];
            const isAll = row.folder.trim() === ALL;
            return (
              <section className="plugins-row" key={row.id}>
                <div className="plugins-line">
                  {isAll ? (
                    <strong className="plugins-all">All folders</strong>
                  ) : (
                    <>
                      <input
                        aria-label="Folder"
                        placeholder="Folder, for example ~/code/shop"
                        className={check?.folderOk === false ? "invalid" : ""}
                        value={row.folder}
                        onChange={(event) =>
                          change(row.id, { folder: event.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="modal-button"
                        onClick={() =>
                          void pick(row.folder).then((folder) => {
                            if (folder) {
                              change(row.id, { folder });
                            }
                          })
                        }
                      >
                        Browse…
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon-button plugins-remove"
                    title="Remove this folder"
                    aria-label="Remove this folder"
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
                <div className="plugins-list">
                  {row.plugins.map((plugin, pluginIndex) => (
                    <div className="plugins-line" key={plugin.id}>
                      <input
                        aria-label="Plugin directory"
                        placeholder="Plugin directory or .zip file"
                        className={
                          check?.pluginsOk[pluginIndex] === false
                            ? "invalid"
                            : ""
                        }
                        value={plugin.path}
                        onChange={(event) =>
                          changePlugins(row.id, (plugins) =>
                            plugins.map((item) =>
                              item.id === plugin.id
                                ? { ...item, path: event.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="modal-button"
                        onClick={() =>
                          void pick(plugin.path).then((path) => {
                            if (path) {
                              changePlugins(row.id, (plugins) =>
                                plugins.map((item) =>
                                  item.id === plugin.id
                                    ? { ...item, path }
                                    : item,
                                ),
                              );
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
                          changePlugins(row.id, (plugins) =>
                            plugins.filter((item) => item.id !== plugin.id),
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
                  <button
                    type="button"
                    className="modal-link"
                    onClick={() =>
                      changePlugins(row.id, (plugins) => [
                        ...plugins,
                        { id: nextId++, path: "" },
                      ])
                    }
                  >
                    + Add plugin directory
                  </button>
                </div>
              </section>
            );
          })}
        </div>
        <div className="plugins-add">
          <button
            type="button"
            className="modal-button"
            onClick={() =>
              setRows((current) => [
                ...(current ?? []),
                {
                  id: nextId++,
                  folder: "",
                  plugins: [{ id: nextId++, path: "" }],
                },
              ])
            }
          >
            + Add folder
          </button>
          {!hasAll && (
            <button
              type="button"
              className="modal-button"
              onClick={() =>
                setRows((current) => [
                  { id: nextId++, folder: ALL, plugins: [] },
                  ...(current ?? []),
                ])
              }
            >
              + All folders
            </button>
          )}
        </div>
        {error && <p className="modal-error">{error}</p>}
        <div className="modal-actions">
          <button
            type="button"
            className="modal-link"
            onClick={() => window.hive.plugins.openFile()}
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
