// Bundles the background processing thread (src/lib/server/ai/worker.ts)
// into .ai-worker/worker.mjs. Runs before `next build`; in development the
// server rebuilds it on first use, so code changes apply after a restart.
import { buildWorker } from "../src/lib/server/ai/buildWorker.mjs";

await buildWorker(process.cwd());
console.log("Built .ai-worker/worker.mjs");
