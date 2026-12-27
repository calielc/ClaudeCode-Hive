import { parentPort } from "node:worker_threads";
import { searchDirectories } from "./search-core";

interface Request {
  requestId: number;
  directories: string[];
  text: string;
}

parentPort?.on("message", async (request: Request) => {
  const ids = await searchDirectories(request.directories, request.text);
  parentPort?.postMessage({ requestId: request.requestId, ids });
});
