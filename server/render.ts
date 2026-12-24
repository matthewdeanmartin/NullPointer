import { parentPort, workerData } from "node:worker_threads";
import { buildSite } from "./site.ts";
// Receives public copies only. No database handle or application session.
parentPort!.postMessage(
  buildSite(workerData.pages, workerData.base, false, workerData.extra),
);
