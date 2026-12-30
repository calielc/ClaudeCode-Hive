/** The commands of Claude Code that the right-click menu of a session offers. Rename has its own field in the menu. */
export const SESSION_COMMANDS = [
  {
    id: "plan",
    label: "Plan…",
    hint: "Starts a plan before Claude changes anything",
  },
  { id: "recap", label: "Recap", hint: "Sums up the session in one line" },
  {
    id: "code-review",
    label: "Code review",
    hint: "Reviews your changes for bugs. It uses your plan limits",
  },
  {
    id: "compact",
    label: "Compact conversation",
    hint: "Sums up the conversation to free context",
  },
  {
    id: "context",
    label: "Show context use",
    hint: "Shows what fills the context window",
  },
  { id: "usage", label: "Show usage", hint: "Shows the limits and the cost" },
  {
    id: "export",
    label: "Export conversation…",
    hint: "Saves the conversation as text",
  },
  {
    id: "clear",
    label: "Clear conversation",
    hint: "Starts an empty conversation. /resume gets the old one back",
  },
] as const;

/** The commands that take one of a few values. The menu shows each as a part with these options. */
export const SESSION_OPTIONS = [
  {
    id: "model",
    label: "Model",
    values: [
      { id: "fable", label: "Fable" },
      { id: "opus", label: "Opus" },
      { id: "sonnet", label: "Sonnet" },
      { id: "haiku", label: "Haiku" },
    ],
  },
  {
    id: "effort",
    label: "Effort",
    values: [
      { id: "low", label: "Low" },
      { id: "medium", label: "Medium" },
      { id: "high", label: "High" },
      { id: "xhigh", label: "Extra high" },
      { id: "max", label: "Max" },
      { id: "auto", label: "Auto" },
    ],
  },
] as const;

/** `rename`, a plain command, or a command with its value, such as `model:opus`. */
export type SessionCommandId =
  | "rename"
  | (typeof SESSION_COMMANDS)[number]["id"]
  | `${(typeof SESSION_OPTIONS)[number]["id"]}:${string}`;

export const NAME_LIMIT = 100;

/** A name that is safe to type into a terminal: one line, no control characters. Empty when nothing is left. */
export function cleanName(name: string): string {
  return [...name.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim()]
    .slice(0, NAME_LIMIT)
    .join("")
    .trim();
}

/** The line to type for a command, or undefined for an unknown command or a rename without a name. */
export function commandLine(command: string, name = ""): string | undefined {
  if (command === "rename") {
    const clean = cleanName(name);
    return clean ? `/rename ${clean}` : undefined;
  }
  if (SESSION_COMMANDS.some((item) => item.id === command)) {
    return `/${command}`;
  }
  const [id, value] = command.split(":");
  const option = SESSION_OPTIONS.find((item) => item.id === id);
  return option?.values.some((item) => item.id === value)
    ? `/${id} ${value}`
    : undefined;
}
