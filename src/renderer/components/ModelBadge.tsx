import { type ModelFamily, modelFamily, shortModelName } from "../format";

const LETTERS: Record<ModelFamily, string> = {
  fable: "F",
  opus: "O",
  sonnet: "S",
  haiku: "H",
  other: "?",
};

/** A small badge with the first letter of the model family. The letter is the cue, and the color helps. The full name is in the tooltip. */
export function ModelBadge({ model }: { model: string }) {
  const family = modelFamily(model);
  const name = `${shortModelName(model)} (${model})`;
  return (
    <span
      className={`model-badge model-${family}`}
      role="img"
      aria-label={name}
      title={name}
    >
      {LETTERS[family]}
    </span>
  );
}
