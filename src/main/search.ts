import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  claudeDirectory,
  maybeSubfolderProject,
  projectDirectory,
} from "./paths";
import workerPath from "./search.worker?modulePath";

interface Reply {
  requestId: number;
  ids: string[];
}

let worker: Worker | undefined;
let counter = 0;
const waiting = new Map<number, (ids: string[]) => void>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(workerPath);
    worker.on("message", (reply: Reply) => {
      waiting.get(reply.requestId)?.(reply.ids);
      waiting.delete(reply.requestId);
    });
  }
  return worker;
}

/**
 * Full text search over the transcripts of one folder, including what sub agents did. It runs in a worker thread.
 * With the sub folders, a result can belong to a folder with a similar name. The page shows listed sessions only.
 */
export async function searchSessions(
  folder: string,
  text: string,
  includeSubfolders = false,
): Promise<string[]> {
  const directories = [projectDirectory(folder)];
  if (includeSubfolders) {
    const root = join(claudeDirectory(), "projects");
    const names = await readdir(root).catch((): string[] => []);
    directories.push(
      ...names
        .filter((name) => maybeSubfolderProject(folder, name))
        .map((name) => join(root, name)),
    );
  }
  return new Promise((resolve) => {
    counter += 1;
    waiting.set(counter, resolve);
    getWorker().postMessage({
      requestId: counter,
      directories,
      text,
    });
  });
}
