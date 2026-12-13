import { switchWorkspace } from "../actions";
import { useStore } from "../state";
import { FolderRow } from "./FolderRow";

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
          The workspace <strong>{blocked.folder}</strong> is open in another
          Hive window (process {blocked.pid}). Both would see the same sessions,
          so only one can use it. Close it there, or open another workspace from
          the list.
        </p>
        <FolderRow idPrefix="blocked-folder" fullPath />
        <div className="modal-actions">
          <button
            type="button"
            className="modal-link"
            onClick={() => void switchWorkspace(blocked.folder)}
          >
            Try again
          </button>
        </div>
      </div>
    </div>
  );
}
