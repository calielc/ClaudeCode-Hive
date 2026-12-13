import { randomUUID } from "node:crypto";
import { chmodSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type {
  PtyAttachOptions,
  PtyAttachResult,
  PtyBranch,
  PtyExit,
} from "@shared/types";
import * as nodePty from "node-pty";
import { SAFE_ID } from "./agents";
import { emptyLine, feed, type LineState } from "./branch-command";
import { projectDirectory } from "./paths";
import { existingPluginDirs, pluginFlags } from "./plugin-dirs";
import { withoutSessionMarkers } from "./pty-env";
import { readWorkspacePlugins } from "./workspaces";

/**
 * node-pty starts every process through a small helper program. npm can install it without the execute
 * permission, and then every start fails with "posix_spawnp failed". Set the permission before the first start.
 */
function ensureSpawnHelper(): void {
  if (process.platform === "win32") {
    return;
  }
  try {
    const root = dirname(
      createRequire(__filename).resolve("node-pty/package.json"),
    );
    // In a packaged app the files are outside the archive.
    const base = root.replace("app.asar", "app.asar.unpacked");
    for (const folder of [`${process.platform}-${process.arch}`]) {
      const helper = join(base, "prebuilds", folder, "spawn-helper");
      if (existsSync(helper)) {
        chmodSync(helper, 0o755);
      }
    }
  } catch {
    // The helper may not exist for this platform. Then node-pty uses its own build.
  }
}

const MAX_BUFFER = 2 * 1024 * 1024;
const FLUSH_MS = 8;

interface Running {
  process: nodePty.IPty;
  buffer: string;
  pending: string;
  flushTimer: NodeJS.Timeout | undefined;
  startedAt: number;
  /** The folder of the session. Its transcript is in the project folder of this path. */
  folder: string;
  /** What the user typed since the last Enter, for the `/branch` command. */
  line: LineState;
}

/**
 * The command a session runs. `HIVE_PTY_COMMAND` replaces it, so tests do not start Claude. `{id}` in it becomes the
 * session id, and `{parent}` becomes the id of the session that this one branches from, or an empty text.
 * A branch resumes its parent into a new session with the chosen id. The parent keeps its own transcript.
 */
export function sessionCommand(
  id: string,
  resume: boolean,
  pluginDirs: string[] = [],
  forkOf?: string,
): string {
  if (process.env.HIVE_PTY_COMMAND) {
    return process.env.HIVE_PTY_COMMAND.replaceAll("{id}", id).replaceAll(
      "{parent}",
      forkOf ?? "",
    );
  }
  const flags = pluginFlags(pluginDirs, process.platform === "win32");
  let base = resume ? `claude --resume ${id}` : `claude --session-id ${id}`;
  if (forkOf !== undefined) {
    base = `claude --resume ${forkOf} --fork-session --session-id ${id}`;
  }
  return flags ? `${base} ${flags}` : base;
}

/** Runs the Claude Code processes, one per session. A process lives until its tab closes, also while no window shows it. */
export class PtyManager {
  private readonly running = new Map<string, Running>();

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (exit: PtyExit) => void,
    private readonly onBranch: (branch: PtyBranch) => void = () => undefined,
  ) {}

  /** Starts the session when it does not run yet. Gives back what it printed so far. */
  attach(id: string, options: PtyAttachOptions): PtyAttachResult {
    // The ids are part of a shell command line.
    if (
      !SAFE_ID.test(id) ||
      (options.forkOf && !SAFE_ID.test(options.forkOf))
    ) {
      throw new Error("The session id is not valid.");
    }
    const existing = this.running.get(id);
    if (existing) {
      return { buffer: existing.buffer, created: false };
    }
    this.start(id, options);
    return { buffer: "", created: true };
  }

  private start(id: string, options: PtyAttachOptions): void {
    ensureSpawnHelper();
    // The file of the workspace is read at each start, so an edit applies to the next session without a restart.
    const pluginDirs = existingPluginDirs(
      readWorkspacePlugins(options.folder),
      options.folder,
      homedir(),
    );
    const command = sessionCommand(
      id,
      options.resume,
      pluginDirs,
      options.forkOf || undefined,
    );
    // `claude` can be a shell function in the user's setup, so run it through a login shell.
    const isWindows = process.platform === "win32";
    const shell = isWindows
      ? process.env.ComSpec || "cmd.exe"
      : process.env.SHELL || "/bin/zsh";
    const args = isWindows
      ? ["/d", "/s", "/c", command]
      : ["-l", "-i", "-c", command];
    const env = {
      ...withoutSessionMarkers(process.env),
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      CLAUDE_SESSIONS_APP: "1",
    };

    const child = nodePty.spawn(shell, args, {
      name: "xterm-256color",
      cols: Math.max(options.cols, 20),
      rows: Math.max(options.rows, 5),
      cwd: existsSync(options.folder) ? options.folder : homedir(),
      env,
    });
    const running: Running = {
      process: child,
      buffer: "",
      pending: "",
      flushTimer: undefined,
      startedAt: Date.now(),
      folder: options.folder,
      line: emptyLine(),
    };
    this.running.set(id, running);

    child.onData((data) => {
      running.buffer = (running.buffer + data).slice(-MAX_BUFFER);
      running.pending += data;
      // The process can print many small chunks. Sending them in groups keeps the window smooth.
      running.flushTimer ??= setTimeout(() => this.flush(id), FLUSH_MS);
    });
    child.onExit(({ exitCode }) => {
      // A tab can close and open again before the old process ends. Then the id belongs to a new process, and the
      // late exit of the old one must not touch it.
      const owner = this.running.get(id);
      if (owner !== undefined && owner !== running) {
        return;
      }
      // node-pty calls this from native code. An exception that leaves it aborts the whole app.
      try {
        this.flush(id);
      } finally {
        this.running.delete(id);
        try {
          this.onExit({ id, exitCode, ranMs: Date.now() - running.startedAt });
        } catch {
          // The window is gone, so nobody needs the exit.
        }
      }
    });
  }

  private flush(id: string): void {
    const running = this.running.get(id);
    if (!running) {
      return;
    }
    running.flushTimer = undefined;
    if (running.pending) {
      const data = running.pending;
      running.pending = "";
      this.onData(id, data);
    }
  }

  /**
   * Sends input to the process. A `/branch` line that the user ends with Enter does not reach Claude Code.
   * Claude Code switches the process to a new session id then, but Hive ties each tab to one id. So the line is cleared, and Hive opens
   * the branch in a new tab. If the keys leave doubt about the line, or the session has no transcript, Claude Code
   * gets the input as typed.
   */
  write(id: string, data: string): void {
    const running = this.running.get(id);
    if (!running) {
      return;
    }
    const result = feed(running.line, data);
    running.line = result.state;
    if (result.branch && this.branch(id, result.branch.name)) {
      // Ctrl+U clears the line in Claude Code, so the typed command does not stay in the prompt.
      running.process.write(`${result.forward}\x15`);
      return;
    }
    running.process.write(data);
  }

  /**
   * Starts a branch of a running session: tells the page to open a new tab for it. A session that has no transcript
   * yet cannot branch, because there is nothing to copy. Gives back false then.
   */
  branch(id: string, name = ""): boolean {
    const running = this.running.get(id);
    if (
      !running ||
      !existsSync(join(projectDirectory(running.folder), `${id}.jsonl`))
    ) {
      return false;
    }
    this.onBranch({ parentId: id, id: randomUUID(), name });
    return true;
  }

  resize(id: string, cols: number, rows: number): void {
    if (cols > 0 && rows > 0) {
      try {
        this.running.get(id)?.process.resize(cols, rows);
      } catch {
        // The process may have ended just now.
      }
    }
  }

  kill(id: string): void {
    const running = this.running.get(id);
    if (running) {
      this.running.delete(id);
      running.process.kill();
    }
  }

  /** The ids of the processes that run now. */
  runningIds(): string[] {
    return [...this.running.keys()];
  }

  killAll(): void {
    for (const id of [...this.running.keys()]) {
      this.kill(id);
    }
  }
}
