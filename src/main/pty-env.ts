/**
 * The variables that mark a process as the child of one Claude Code session. A `claude` that inherits them thinks
 * it is a nested helper session, and it does not save its transcript. A Hive that you start from inside a Claude
 * Code session passes them on, so Hive removes them before it starts a terminal.
 * Claude Code also sets `NO_COLOR=1` for the commands that it runs, so a `claude` in a Hive that started from there would
 * draw without colour. That variable goes too, but only when the session markers show that the environment comes from
 * Claude Code. A `NO_COLOR` that you set yourself stays in every other case.
 * Settings that you choose on purpose stay: `CLAUDE_CONFIG_DIR`, the provider and the token variables.
 */
const SESSION_MARKERS =
  /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(ENTRYPOINT|EXECPATH|SESSION_.*|CHILD_.*|BRIDGE_.*|MESSAGING_.*))$/;

export function withoutSessionMarkers(
  env: NodeJS.ProcessEnv,
): Record<string, string> {
  const clean: Record<string, string> = {};
  const fromClaudeCode = env.CLAUDECODE !== undefined;
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || SESSION_MARKERS.test(name)) {
      continue;
    }
    if (fromClaudeCode && name === "NO_COLOR") {
      continue;
    }
    clean[name] = value;
  }
  return clean;
}
