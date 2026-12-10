import { pickFolder, switchWorkspace } from "../actions";
import { abbreviatePath } from "../format";
import { useStore } from "../state";

/** Covers the window when another running Hive owns the workspace. Two Hives must not run the same sessions. */
export function WorkspaceBlocked() {
  const blocked = useStore((state) => state.workspaceBlocked);
  if (!blocked) {
    return null;
  }
  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="blocked-title"
      >
        <h2 id="blocked-title">This workspace is open in another Hive</h2>
        <p className="modal-note">
          The workspace{" "}
          <strong>{abbreviatePath(blocked.folder, window.hive.home)}</strong> is
          open in another Hive window (process {blocked.pid}). Both would see
          the same sessions, so only one can use it. Close it there, or choose
          another folder.
        </p>
        <div className="modal-actions">
          <button
            type="button"
            className="modal-link"
            onClick={() => void switchWorkspace(blocked.folder)}
          >
            Try again
          </button>
          <span className="modal-spacer" />
          <button
            type="button"
            className="modal-button primary"
            onClick={() => void pickFolder()}
          >
            Choose another folder
          </button>
        </div>
      </div>
    </div>
  );
}
