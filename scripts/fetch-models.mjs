// Downloads the free LaMa model (Apache-2.0, 92.6 MB) into models/ once.
// Runs on `npm install`; the server also fetches it on first use if missing.
// Never fails the install: without the model only AI Fill is unavailable.
import fs from "node:fs";
import path from "node:path";

const URL = "https://huggingface.co/opencv/inpainting_lama/resolve/main/inpainting_lama_2025jan.onnx";
const BYTES = 92_591_623;
const dest = path.join("models", "lama.onnx");

async function main() {
  if (fs.existsSync(dest) && fs.statSync(dest).size === BYTES) return console.log("LaMa model already present.");
  if (process.env.SKIP_MODEL_DOWNLOAD) return console.log("SKIP_MODEL_DOWNLOAD set; not downloading LaMa.");
  fs.mkdirSync("models", { recursive: true });
  console.log("Downloading the free LaMa AI model (93 MB, one time)…");
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length !== BYTES) throw new Error(`unexpected size ${buf.length}`);
  fs.writeFileSync(dest + ".part", buf);
  fs.renameSync(dest + ".part", dest);
  console.log("LaMa model saved to models/lama.onnx");
}

main().catch((e) => {
  console.warn(`Couldn't download the LaMa model now (${e.message}). The server will retry on first use.`);
  if (process.env.VERCEL) process.exit(1); // files can't be added after deploying: better no deployment than a broken one
});
