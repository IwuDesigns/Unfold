import path from "node:path";

/** Bundle the processing thread with esbuild; native packages stay external. */
export async function buildWorker(root) {
  const { build } = await import("esbuild");
  const outfile = path.join(root, ".ai-worker", "worker.mjs");
  await build({
    entryPoints: [path.join(root, "src/lib/server/ai/worker.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    external: ["sharp", "onnxruntime-node"],
    logLevel: "warning",
  });
  return outfile;
}
