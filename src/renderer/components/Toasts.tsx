import { openReminder, removeReminder } from "../actions";
import { SNOOZE_MS } from "../reminder-time";
import { useStore } from "../state";

/**
 * The reminders that fired. A toast sits in the corner and never takes the keyboard focus, so it does not interrupt
 * what you type. It stays until you open the session, snooze it or close it.
 */
export function Toasts() {
  const reminders = useStore((state) => state.reminders);
  const fired = reminders.filter((item) => item.firedAt !== undefined);
  if (fired.length === 0) {
    return null;
  }
  return (
    <div className="toasts" role="status" aria-live="polite">
      {fired.map((reminder) => (
        <div className="toast" key={reminder.id}>
          <div className="toast-text">
            <strong className="toast-title">{reminder.title}</strong>
            <span className="toast-note">
              Time to come back to this session
            </span>
          </div>
          <div className="toast-actions">
            <button
              type="button"
              className="modal-button primary"
              onClick={() => void openReminder(reminder)}
            >
              Open
            </button>
            <button
              type="button"
              className="modal-button"
              onClick={() =>
                void window.hive.reminders.set({
                  id: reminder.id,
                  folder: reminder.folder,
                  workspace: reminder.workspace,
                  title: reminder.title,
                  at: Date.now() + SNOOZE_MS,
                })
              }
            >
              Snooze 30 min
            </button>
            <button
              type="button"
              className="icon-button toast-close"
              title="Dismiss"
              aria-label="Dismiss"
              onClick={() => removeReminder(reminder.id)}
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
        </div>
      ))}
    </div>
  );
}
