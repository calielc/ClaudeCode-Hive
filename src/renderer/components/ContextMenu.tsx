import { useEffect, useState } from "react";
import {
  activateTab,
  branchSession,
  closeTab,
  deleteSession,
  dock,
  removeReminder,
  setReminder,
  setSessionTemporary,
  setTag,
  undock,
} from "../actions";
import {
  formatReminder,
  PRESETS,
  parseLocalInput,
  toLocalInput,
} from "../reminder-time";
import { setState, useStore } from "../state";
import { TAGS } from "../themes";

/** The right-click menu of a session: colour, and for an open tab undock, dock and close. */
export function ContextMenu() {
  const menu = useStore((state) => state.contextMenu);
  const tabs = useStore((state) => state.tabs);
  const detached = useStore((state) => state.detached);
  const tags = useStore((state) => state.tags);
  const pending = useStore((state) =>
    state.reminders.find(
      (item) => item.id === state.contextMenu?.sessionId && !item.firedAt,
    ),
  );
  // The field for a time of your own, shown after "Pick a time…". Null while it is hidden.
  const [custom, setCustom] = useState<string | null>(null);

  useEffect(() => {
    if (!menu) {
      return undefined;
    }
    const close = (): void => setState({ contextMenu: null });
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        close();
      }
    };
    window.addEventListener("blur", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // A new menu starts without the field for a time.
  useEffect(() => setCustom(null), [menu]);

  if (!menu) {
    return null;
  }
  const tab = tabs.find((item) => item.id === menu.sessionId);
  const isDetached = detached.includes(menu.sessionId);
  const current = tags[menu.sessionId];
  const run = (action: () => void) => () => {
    setState({ contextMenu: null });
    action();
  };
  const left = Math.min(menu.x, window.innerWidth - 220);
  const top = Math.min(menu.y, window.innerHeight - 420);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: A pointer-only surface. The keys have their own handlers elsewhere.
    <div
      className="menu-backdrop"
      onMouseDown={() => setState({ contextMenu: null })}
      onContextMenu={(event) => event.preventDefault()}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: A pointer-only surface. The keys have their own handlers elsewhere. */}
      <div
        className="menu"
        style={{ left, top }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="menu-label">Colour</div>
        <div className="swatches">
          {TAGS.map((tag) => (
            <button
              type="button"
              key={tag.id}
              className={`swatch ${current === tag.id ? "chosen" : ""}`}
              style={{ background: tag.color }}
              title={tag.title}
              onClick={run(() => setTag([menu.sessionId], tag.id))}
            >
              {current === tag.id ? "✓" : ""}
            </button>
          ))}
        </div>
        {current && (
          <button
            type="button"
            className="menu-item"
            onClick={run(() => setTag([menu.sessionId], null))}
          >
            No colour
          </button>
        )}
        <div className="menu-separator" />
        <div className="menu-label">
          {pending
            ? `Reminder at ${formatReminder(pending.at, Date.now())}`
            : "Remind me"}
        </div>
        {PRESETS.map((preset) => (
          <button
            type="button"
            key={preset.id}
            className="menu-item"
            onClick={run(() =>
              setReminder(menu.sessionId, preset.at(Date.now())),
            )}
          >
            {preset.label}
          </button>
        ))}
        {custom === null ? (
          <button
            type="button"
            className="menu-item"
            onClick={() => setCustom(toLocalInput(Date.now() + 3_600_000))}
          >
            Pick a time…
          </button>
        ) : (
          <div className="menu-custom">
            <input
              type="datetime-local"
              aria-label="Reminder time"
              value={custom}
              min={toLocalInput(Date.now())}
              onChange={(event) => setCustom(event.target.value)}
            />
            <button
              type="button"
              className="menu-item"
              disabled={parseLocalInput(custom) === null}
              onClick={run(() => {
                const at = parseLocalInput(custom);
                if (at !== null) {
                  setReminder(menu.sessionId, at);
                }
              })}
            >
              Set reminder
            </button>
          </div>
        )}
        {pending && (
          <button
            type="button"
            className="menu-item"
            onClick={run(() => removeReminder(menu.sessionId))}
          >
            Cancel reminder
          </button>
        )}
        {!tab && (
          <>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item danger"
              onClick={run(() => void deleteSession(menu.sessionId))}
            >
              Delete session…
            </button>
          </>
        )}
        {tab && (
          <>
            <div className="menu-separator" />
            <button
              type="button"
              className="menu-item"
              onClick={run(() => activateTab(tab.id))}
            >
              Go to tab
            </button>
            {isDetached ? (
              <button
                type="button"
                className="menu-item"
                onClick={run(() => dock(tab.id))}
              >
                Dock into the main window
              </button>
            ) : (
              <button
                type="button"
                className="menu-item"
                onClick={run(() => undock(tab.id))}
              >
                Undock into its own window
              </button>
            )}
            <button
              type="button"
              className="menu-item"
              onClick={run(() => branchSession(tab.id))}
            >
              Branch session
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={run(
                () => void setSessionTemporary(tab.id, !tab.temporary),
              )}
            >
              {tab.temporary ? "Keep this session" : "Make temporary…"}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={run(() => closeTab(tab.id))}
            >
              Close tab
            </button>
          </>
        )}
      </div>
    </div>
  );
}
