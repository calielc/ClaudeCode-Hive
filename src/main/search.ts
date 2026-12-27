import { Worker } from "node:worker_threads";
import { projectDirectory } from "./paths";
import workerPath from "./search.worker?modulePath";
import { subfolderDirectories } from "./sessions";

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
 * With the sub folders, it reads only the project folders that have a session on the list.
 */
export async function searchSessions(
  folder: string,
  text: string,
  includeSubfolders = false,
): Promise<string[]> {
  const directories = [projectDirectory(folder)];
  if (includeSubfolders) {
    directories.push(...(await subfolderDirectories(folder)));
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
