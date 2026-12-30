import { type ReactNode, useEffect, useState } from "react";
import { NAME_LIMIT } from "../../shared/session-commands";
import {
  closeSessionDialog,
  runSessionCommand,
  sessionTitle,
  setReminder,
} from "../actions";
import { parseLocalInput, toLocalInput } from "../reminder-time";
import { useStore } from "../state";

/** The small dialogs that the right-click menu opens. A menu of the system cannot hold a text field. */
export function SessionDialog() {
  const dialog = useStore((state) => state.sessionDialog);
  if (!dialog) {
    return null;
  }
  return dialog.kind === "rename" ? (
    <RenameDialog key={dialog.sessionId} sessionId={dialog.sessionId} />
  ) : (
    <ReminderDialog key={dialog.sessionId} sessionId={dialog.sessionId} />
  );
}

function RenameDialog({ sessionId }: { sessionId: string }) {
  // The title at the start. A new title that arrives later does not replace what the user types.
  const [name, setName] = useState(() => sessionTitle(sessionId));
  return (
    <Frame
      title="Rename session"
      action="Rename"
      valid={name.trim() !== ""}
      onSubmit={() => void runSessionCommand(sessionId, "rename", name)}
    >
      <input
        aria-label="Session name"
        value={name}
        maxLength={NAME_LIMIT}
        // biome-ignore lint/a11y/noAutofocus: The user just opened this dialog to type a name.
        autoFocus
        onFocus={(event) => event.target.select()}
        onChange={(event) => setName(event.target.value)}
      />
    </Frame>
  );
}

function ReminderDialog({ sessionId }: { sessionId: string }) {
  const title = useState(() => sessionTitle(sessionId))[0];
  // One hour from now is the first suggestion.
  const [time, setTime] = useState(() => toLocalInput(Date.now() + 3_600_000));
  const at = parseLocalInput(time);
  return (
    <Frame
      title="Set reminder"
      note={title}
      action="Set"
      valid={at !== null}
      onSubmit={() => {
        if (at !== null) {
          setReminder(sessionId, at);
        }
      }}
    >
      <input
        type="datetime-local"
        aria-label="Reminder time"
        value={time}
        min={toLocalInput(Date.now())}
        // biome-ignore lint/a11y/noAutofocus: The user just opened this dialog to set a time.
        autoFocus
        onChange={(event) => setTime(event.target.value)}
      />
    </Frame>
  );
}

function Frame(props: {
  title: string;
  note?: string;
  action: string;
  valid: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeSessionDialog();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="modal-backdrop">
      <form
        className="modal session-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-dialog-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (props.valid) {
            closeSessionDialog();
            props.onSubmit();
          }
        }}
      >
        <h2 id="session-dialog-title">{props.title}</h2>
        {props.note && <p className="modal-note">{props.note}</p>}
        {props.children}
        <div className="modal-actions">
          <span className="modal-spacer" />
          <button
            type="button"
            className="modal-button"
            onClick={closeSessionDialog}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="modal-button primary"
            disabled={!props.valid}
          >
            {props.action}
          </button>
        </div>
      </form>
    </div>
  );
}
