import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  NAME_LIMIT,
  SESSION_COMMANDS,
  SESSION_OPTIONS,
} from "../../shared/session-commands";
import {
  activateTab,
  branchSession,
  closeTab,
  deleteSession,
  dock,
  removeReminder,
  runSessionCommand,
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

  // The part "Claude commands": open or closed, the field for a new name and the second click of Clear.
  const [commands, setCommands] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [option, setOption] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const title = useStore((state) => {
    const id = state.contextMenu?.sessionId;
    return (
      state.tabs.find((item) => item.id === id)?.title ??
      state.sessions.find((item) => item.id === id)?.title ??
      ""
    );
  });
  const box = useRef<HTMLDivElement>(null);

  // The menu grows when a part opens, so it moves up to stay inside the window.
  useLayoutEffect(() => {
    const element = box.current;
    if (menu && element) {
      const top = Math.min(
        menu.y,
        window.innerHeight - element.offsetHeight - 8,
      );
      element.style.top = `${Math.max(8, top)}px`;
    }
  });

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
  useEffect(() => {
    setCustom(null);
    setCommands(false);
    setReminding(false);
    setOption(null);
    setName(null);
    setConfirmClear(false);
  }, [menu]);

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

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: A pointer-only surface. The keys have their own handlers elsewhere.
    <div
      className="menu-backdrop"
      onMouseDown={() => setState({ contextMenu: null })}
      onContextMenu={(event) => event.preventDefault()}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: A pointer-only surface. The keys have their own handlers elsewhere. */}
      <div
        ref={box}
        className="menu"
        style={{ left, top: menu.y }}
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
        <button
          type="button"
          className="menu-item"
          aria-expanded={reminding}
          onClick={() => setReminding(!reminding)}
        >
          {pending
            ? `Reminder at ${formatReminder(pending.at, Date.now())}`
            : "Set reminder"}{" "}
          {reminding ? "▾" : "▸"}
        </button>
        {reminding && (
          <div className="menu-sub">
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
                  Set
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
          </div>
        )}
        <div className="menu-separator" />
        <button
          type="button"
          className="menu-item"
          aria-expanded={commands}
          onClick={() => setCommands(!commands)}
        >
          Claude commands {commands ? "▾" : "▸"}
        </button>
        {commands && (
          <div className="menu-sub">
            {name === null ? (
              <button
                type="button"
                className="menu-item"
                onClick={() => setName(title)}
              >
                Rename…
              </button>
            ) : (
              <form
                className="menu-custom"
                onSubmit={(event) => {
                  event.preventDefault();
                  run(
                    () =>
                      void runSessionCommand(menu.sessionId, "rename", name),
                  )();
                }}
              >
                <input
                  aria-label="Session name"
                  value={name}
                  maxLength={NAME_LIMIT}
                  // biome-ignore lint/a11y/noAutofocus: The user just asked for this field.
                  autoFocus
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setName(event.target.value)}
                />
                <button
                  type="submit"
                  className="menu-item"
                  disabled={!name.trim()}
                >
                  Rename
                </button>
              </form>
            )}
            {tab && (
              <button
                type="button"
                className="menu-item"
                onClick={run(() => branchSession(tab.id))}
              >
                Branch session
              </button>
            )}
            {tab &&
              SESSION_OPTIONS.map((group) => (
                <div key={group.id}>
                  <button
                    type="button"
                    className="menu-item"
                    aria-expanded={option === group.id}
                    onClick={() =>
                      setOption(option === group.id ? null : group.id)
                    }
                  >
                    {group.label} {option === group.id ? "▾" : "▸"}
                  </button>
                  {option === group.id && (
                    <div className="menu-sub">
                      <div className="menu-label">
                        Also the default for new sessions
                      </div>
                      {group.values.map((value) => (
                        <button
                          type="button"
                          key={value.id}
                          className="menu-item"
                          onClick={run(
                            () =>
                              void runSessionCommand(
                                menu.sessionId,
                                `${group.id}:${value.id}`,
                              ),
                          )}
                        >
                          {value.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            {tab &&
              SESSION_COMMANDS.map((command) => (
                <button
                  type="button"
                  key={command.id}
                  className="menu-item"
                  title={command.hint}
                  onClick={() => {
                    // Clear empties the screen, so it takes a second click.
                    if (command.id === "clear" && !confirmClear) {
                      setConfirmClear(true);
                      return;
                    }
                    run(
                      () => void runSessionCommand(menu.sessionId, command.id),
                    )();
                  }}
                >
                  {command.id === "clear" && confirmClear
                    ? "Click again to clear"
                    : command.label}
                </button>
              ))}
          </div>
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
              onClick={run(
                () => void setSessionTemporary(tab.id, !tab.temporary),
              )}
            >
              {tab.temporary ? "Keep this session" : "Make temporary"}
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
