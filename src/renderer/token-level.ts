import type { TokenUse } from "@shared/types";

export type TokenLevel = "ok" | "warn" | "high";

/** A context window of 200k tokens. A context above it must come from a window of 1M. */
const SMALL_WINDOW = 200_000;
const LARGE_WINDOW = 1_000_000;

/** What a cached token costs against a fresh one, and what an output token costs. */
const CACHED_WEIGHT = 0.1;
const OUTPUT_WEIGHT = 5;

/** A prompt of this many fresh-input equivalents is "warn", and of this many is "high". */
const WARN_COST = 500_000;
const HIGH_COST = 1_500_000;

export interface TokenReading {
  /** The worse of the two levels below. */
  level: TokenLevel;
  /** The level of the context alone. The context chip on the Session row uses it. */
  contextLevel: TokenLevel;
  /** The level of the price of the prompt alone. The usage chip next to the last prompt uses it. */
  costLevel: TokenLevel;
  /** The share of the context window that the context fills, from 0 to 100. */
  contextPercent: number;
  /** The cost of the prompt in tokens of fresh input. A cached token counts a tenth, an output token five. */
  cost: number;
  /** Why the level is not "ok", in plain words. Empty if it is "ok". */
  reason: string;
}

function worst(a: TokenLevel, b: TokenLevel): TokenLevel {
  const order: TokenLevel[] = ["ok", "warn", "high"];
  return order[Math.max(order.indexOf(a), order.indexOf(b))] ?? "ok";
}

/** Judges one prompt: its price, and how full its context is. A full context makes every step dear. */
export function readTokenLevel(tokens: TokenUse): TokenReading {
  const window = tokens.context > SMALL_WINDOW ? LARGE_WINDOW : SMALL_WINDOW;
  const contextPercent = Math.min(100, (tokens.context / window) * 100);
  const cost = Math.round(
    tokens.input +
      tokens.cached * CACHED_WEIGHT +
      tokens.output * OUTPUT_WEIGHT,
  );
  const costLevel: TokenLevel =
    cost >= HIGH_COST ? "high" : cost >= WARN_COST ? "warn" : "ok";
  // Above 60 percent, a compact is due. Above 75 percent, the window is nearly full.
  const contextLevel: TokenLevel =
    contextPercent > 75 ? "high" : contextPercent >= 60 ? "warn" : "ok";
  const reasons: string[] = [];
  if (costLevel !== "ok") {
    reasons.push("the prompt is expensive");
  }
  if (contextLevel !== "ok") {
    reasons.push(`the context is ${Math.round(contextPercent)}% full`);
  }
  const level = worst(costLevel, contextLevel);
  const reason = reasons.length > 0 ? `${reasons.join(" and ")}. ` : "";
  return { level, contextLevel, costLevel, contextPercent, cost, reason };
}
