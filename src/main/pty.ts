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
  PtyMove,
} from "@shared/types";
import * as nodePty from "node-pty";
import { SAFE_ID } from "./agents";
import { emptyLine, feed, type LineState } from "./branch-command";
import { branchMove } from "./live-session";
import { projectDirectory } from "./paths";
import { existingPluginDirs, pluginFlags } from "./plugin-dirs";
import { withoutSessionMarkers } from "./pty-env";
import { readWorkspacePlugins } from "./workspaces";

/** A panel or a question opens after these, or (for /plan) a text can stay in the prompt. */
const PANEL_COMMAND = /^\/(usage|export|plan|model)( |$)/;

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
/** How often Hive asks whether Claude Code moved a process to a branch. */
const WATCH_MS = 2000;
/** How long input for the old id of a renamed session still reaches the process. */
const ALIAS_MS = 2000;

interface Running {
  /** The id that the tab has now. A branch in place changes it. */
  id: string;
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
  /**
   * Old ids of renamed sessions, so input that was already on its way still reaches the process. Only `write` uses it,
   * and an entry ends after a short time. Then the old id can belong to a tab that Hive opens again, and a close or a
   * resize of that tab must never reach the branch.
   */
  private readonly renamed = new Map<string, string>();
  private watcher: NodeJS.Timeout | undefined;
  private checking = false;

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (exit: PtyExit) => void,
    private readonly onBranch: (branch: PtyBranch) => void = () => undefined,
    private readonly onMoved: (move: PtyMove) => void = () => undefined,
    /** False for a tab that Hive must not rename, such as one in its own window. */
    private readonly canMove: (id: string) => boolean = () => true,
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
      id,
      process: child,
      buffer: "",
      pending: "",
      flushTimer: undefined,
      startedAt: Date.now(),
      folder: options.folder,
      line: emptyLine(),
    };
    this.running.set(id, running);
    this.renamed.delete(id);
    this.startWatching();

    child.onData((data) => {
      running.buffer = (running.buffer + data).slice(-MAX_BUFFER);
      running.pending += data;
      // The process can print many small chunks. Sending them in groups keeps the window smooth.
      running.flushTimer ??= setTimeout(() => this.flush(running.id), FLUSH_MS);
    });
    child.onExit(({ exitCode }) => {
      // A tab can close and open again before the old process ends. Then the id belongs to a new process, and the
      // late exit of the old one must not touch it.
      const owner = this.running.get(running.id);
      if (owner !== undefined && owner !== running) {
        return;
      }
      // node-pty calls this from native code. An exception that leaves it aborts the whole app.
      try {
        this.flush(running.id);
      } finally {
        this.running.delete(running.id);
        try {
          this.onExit({
            id: running.id,
            exitCode,
            ranMs: Date.now() - running.startedAt,
          });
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
  write(tabId: string, data: string): void {
    const id = this.running.has(tabId)
      ? tabId
      : (this.renamed.get(tabId) ?? tabId);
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
   * Types a command of Claude Code and Enter into a running session. It does nothing while the prompt can hold
   * unsent text, because the command would join that text. The keys alone often leave a doubt, for example after Escape
   * or after a panel. `promptEmpty` says that the screen shows an empty prompt, which settles it.
   */
  command(
    id: string,
    line: string,
    promptEmpty = false,
  ): "sent" | "draft" | "stopped" {
    const running = this.running.get(id);
    if (!running) {
      return "stopped";
    }
    if (promptEmpty) {
      running.line = emptyLine();
    }
    const { text, uncertain, mode } = running.line;
    if (text || uncertain || mode !== "text") {
      return "draft";
    }
    running.process.write(`${line}\r`);
    // The next command must not press keys there. The next Enter of the user or an empty prompt on the screen clears this.
    if (PANEL_COMMAND.test(line)) {
      running.line = { ...running.line, uncertain: true };
    }
    return "sent";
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

  /** Gives a running session another id. Does nothing when `from` does not run or `to` is taken. */
  rename(from: string, to: string): boolean {
    const running = this.running.get(from);
    if (!running || this.running.has(to)) {
      return false;
    }
    this.running.delete(from);
    running.id = to;
    this.running.set(to, running);
    // An older alias that pointed at `from` follows the session to its new id.
    for (const [old, target] of this.renamed) {
      if (target === from) {
        this.renamed.set(old, to);
      }
    }
    this.renamed.set(from, to);
    const forget = setTimeout(() => {
      if (this.renamed.get(from) === to) {
        this.renamed.delete(from);
      }
    }, ALIAS_MS);
    forget.unref();
    return true;
  }

  private startWatching(): void {
    if (this.watcher) {
      return;
    }
    this.watcher = setInterval(() => void this.checkMoves(), WATCH_MS);
    this.watcher.unref();
  }

  /**
   * Claude Code can branch a session in place, for example when the user picks `/branch` from the menu of commands. The
   * process then writes to a new session id. Hive gives the tab that id, and the page opens the original again in a
   * new tab, so both stay open.
   */
  private async checkMoves(): Promise<void> {
    if (this.checking) {
      return;
    }
    this.checking = true;
    try {
      for (const [id, running] of [...this.running]) {
        if (!this.canMove(id)) {
          continue;
        }
        const move = await branchMove(id, {
          pid: running.process.pid,
          openIds: new Set(this.running.keys()),
          transcripts: projectDirectory(running.folder),
        });
        // The tab can move to its own window while the check reads files.
        if (move && this.running.get(id) === running && this.canMove(id)) {
          if (this.rename(id, move.id)) {
            this.onMoved({ tabId: id, ...move });
          }
        }
      }
    } catch {
      // A file that changes while it is read gives a wrong answer once. The next check tries again.
    } finally {
      this.checking = false;
    }
  }

  /** The ids of the processes that run now. */
  runningIds(): string[] {
    return [...this.running.keys()];
  }

  killAll(): void {
    if (this.watcher) {
      clearInterval(this.watcher);
      this.watcher = undefined;
    }
    for (const id of [...this.running.keys()]) {
      this.kill(id);
    }
  }
}
