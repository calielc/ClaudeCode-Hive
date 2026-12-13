import type { TokenUse } from "@shared/types";
import type { CSSProperties } from "react";
import { compactCount } from "../format";
import { readTokenLevel, type TokenLevel } from "../token-level";

const MARKS: Record<TokenLevel, string> = { ok: "", warn: "⚠ ", high: "⚠ " };

/** The size of the context of a session, on its Session row. The chip fills like a gauge with the share of the window. It turns amber at 60 percent and red above 75 percent. */
export function ContextChip({ tokens }: { tokens: TokenUse }) {
  const reading = readTokenLevel(tokens);
  return (
    <span
      className={`chip tokens ctx level-${reading.contextLevel}`}
      style={
        {
          "--fill": `${Math.round(reading.contextPercent)}%`,
        } as CSSProperties
      }
      data-testid="context-chip"
      title={`Context now ${compactCount(tokens.context)}, ${Math.round(reading.contextPercent)}% of the window. Every request of a prompt reads it again.`}
    >
      {MARKS[reading.contextLevel]}ctx {compactCount(tokens.context)}
    </span>
  );
}

/** What the last prompt used, next to its text. It turns amber and red when the prompt is expensive. */
export function UsageChip({ tokens }: { tokens: TokenUse }) {
  const total = tokens.input + tokens.cached + tokens.output;
  const reading = readTokenLevel(tokens);
  return (
    <span
      className={`chip tokens level-${reading.costLevel}`}
      data-testid="usage-chip"
      title={`Last prompt${tokens.partial ? " (at least)" : ""}: ${tokens.steps} requests, in ${compactCount(tokens.input)}, cached ${compactCount(tokens.cached)}, out ${compactCount(tokens.output)}. Agents are not counted.`}
    >
      {MARKS[reading.costLevel]}
      {tokens.partial ? "≥" : ""}
      {compactCount(total)} tok
    </span>
  );
}
