import type { SessionState } from "@shared/types";

const LABELS: Record<SessionState, string> = {
  working: "Working",
  waiting: "Waiting for you",
  ready: "Ready",
};

/**
 * The state of a session as a cell of the hive. The color is not the only cue: a waiting cell has a light center, a
 * working cell has a hole, and a ready cell is solid. The label is for screen readers and for the pointer.
 * Where the text next to the cell already names the state, the cell is decoration and has no label.
 */
export function StateDot({
  state,
  label,
  decorative = false,
}: {
  state: SessionState;
  label?: string;
  decorative?: boolean;
}) {
  if (decorative) {
    return <i className={`dot ${state}`} aria-hidden="true" />;
  }
  const text = label ?? LABELS[state];
  return (
    <i className={`dot ${state}`} role="img" aria-label={text} title={text} />
  );
}
