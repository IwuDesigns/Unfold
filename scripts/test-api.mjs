/**
 * End-to-end API test against a running server:
 *   npm run dev            (in one terminal)
 *   BASE_URL=http://localhost:3000 npm run test:api
 */
import sharp from "sharp";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "  ✓" : "  ✗"} ${msg}`);
  if (!cond) failures++;
};

function wallpaper(w, h) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14203a"/><stop offset="1" stop-color="#e08a5c"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/><circle cx="${w / 2}" cy="${h * 0.4}" r="${w * 0.15}" fill="#ffd27a"/></svg>`;
  return sharp(Buffer.from(svg));
}

async function upload(buf, name, type) {
  const form = new FormData();
  form.append("file", new Blob([buf], { type }), name);
  const res = await fetch(`${BASE}/api/upload`, { method: "POST", body: form });
  return { status: res.status, body: await res.json(), file: new Blob([buf], { type }) };
}

const form = (file, params) => {
  const f = new FormData();
  if (file) f.append("file", file, "wallpaper");
  f.append("params", JSON.stringify(params));
  return f;
};

/** Progress lines, then the PNG and the JPEG right after the "done" line. */
async function convert({ file, ...params }) {
  let res;
  for (let i = 0; i < 20; i++) {
    res = await fetch(`${BASE}/api/convert`, { method: "POST", body: form(file, params) });
    if (res.status !== 503) break; // busy with another picture
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (!res.ok) return { status: res.status, events: [await res.json().catch(() => ({}))] };
  let rest = Buffer.from(await res.arrayBuffer());
  const events = [];
  while (rest.length) {
    const nl = rest.indexOf(10);
    const e = JSON.parse(rest.subarray(0, nl).toString());
    rest = rest.subarray(nl + 1);
    events.push(e);
    if (e.type === "done") {
      if (rest.length !== e.bytes + e.jpgBytes) throw new Error(`files are ${rest.length} bytes, expected ${e.bytes} + ${e.jpgBytes}`);
      e.png = rest.subarray(0, e.bytes);
      e.jpg = rest.subarray(e.bytes);
      break;
    }
  }
  return { status: res.status, events };
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  console.log("No paid services, nothing for visitors to download");
  ok((await fetch(`${BASE}/api/config`)).status === 404, "no AI provider config endpoint (nothing paid is wired in)");
  const esr = await fetch(`${BASE}/models/esrgan/real_esrgan_general_x4v3.onnx`, { method: "HEAD" });
  const ortWasm = await fetch(`${BASE}/ort/ort-wasm-simd-threaded.asyncify.wasm`, { method: "HEAD" });
  ok(esr.status === 404 && ortWasm.status === 404, "AI models and engine are not sent to browsers (they run on the server)");

  console.log("\nUpload validation");
  let r = await upload(Buffer.from("not an image"), "notes.png", "image/png");
  ok(r.status === 415, `rejects non-image disguised as .png (${r.status}: ${r.body.error})`);
  r = await upload(Buffer.from("GIF89a"), "a.gif", "image/gif");
  ok(r.status === 415, `rejects GIF (${r.status})`);
  r = await upload(await wallpaper(200, 400).png().toBuffer(), "tiny.png", "image/png");
  ok(r.status === 400, `rejects too-small image (${r.status}: ${r.body.error})`);

  // Every refusal has to say what is wrong.
  const jpg = await wallpaper(900, 1600).jpeg({ quality: 90 }).toBuffer();
  const png = await wallpaper(900, 1600).png().toBuffer();
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(200)]);
  for (const [name, buf, says] of [
    ["half-downloaded JPG", jpg.subarray(0, jpg.length * 0.6), /JPG is incomplete/],
    ["half-downloaded PNG", png.subarray(0, png.length * 0.6), /PNG is incomplete/],
    ["HEIC that skipped the browser", heic, /converted in the browser/],
    ["AVIF", await wallpaper(400, 800).avif().toBuffer(), /AVIF image/],
    ["GIF", Buffer.from("GIF89a"), /GIF image/],
    ["web page called .jpg", Buffer.from("<!DOCTYPE html><html></html>"), /web page/],
    ["empty file", Buffer.alloc(0), /empty/],
  ]) {
    r = await upload(buf, "a.jpg", "image/jpeg");
    ok(r.status >= 400 && r.status < 500 && says.test(r.body.error), `${name}: ${r.body.error}`);
  }
  // Harmless flaws that phones write and every viewer ignores.
  const scan = jpg.lastIndexOf(Buffer.from([0xff, 0xda]));
  const samsung = Buffer.from(jpg);
  samsung[scan + samsung.readUInt16BE(scan + 2)] = 0;
  const stray = Buffer.concat([jpg.subarray(0, 20), Buffer.alloc(5), jpg.subarray(20)]);
  for (const [name, buf] of [["Samsung-style JPG", samsung], ["JPG with stray bytes", stray]]) {
    r = await upload(buf, "a.jpg", "image/jpeg");
    ok(r.status === 200, `accepts ${name} (${r.status}${r.body.error ? `: ${r.body.error}` : ""})`);
    const c = await convert({ file: r.file, method: "ambient", width: 1920, height: 1080 });
    ok(c.events.at(-1).type === "done", `converts ${name}`);
  }

  // Stored landscape with EXIF orientation 6 → displays as portrait.
  const rotated = await wallpaper(2532, 1170).withMetadata({ orientation: 6 }).jpeg({ quality: 90 }).toBuffer();
  r = await upload(rotated, "rotated.jpg", "image/jpeg");
  ok(r.status === 200 && r.body.width === 1170 && r.body.height === 2532, `applies EXIF orientation (${r.body.width}×${r.body.height})`);

  r = await upload(await wallpaper(1290, 2796).webp({ quality: 90 }).toBuffer(), "phone.webp", "image/webp");
  ok(r.status === 200 && r.body.format === "webp", `accepts WebP ${r.body.width}×${r.body.height}`);
  const src = r;

  console.log("\nConversions");
  for (const [w, h] of [
    [1920, 1080],
    [3440, 1440],
    [5120, 2880],
    [2000, 1000],
  ]) {
    const c = await convert({ file: src.file, method: "ambient", width: w, height: h, placement: { scale: 1, x: 0.5, y: 0.5 } });
    const done = c.events.find((e) => e.type === "done");
    const stages = c.events.filter((e) => e.type === "stage").map((e) => e.stage);
    ok(!!done, `ambient → ${w}×${h} streamed stages [${stages.join(", ")}]`);
    if (!done) {
      console.log(c.events);
      continue;
    }
    const png = done.png;
    const pm = await sharp(png).metadata();
    ok(pm.format === "png" && pm.width === w && pm.height === h, `  PNG is exactly ${pm.width}×${pm.height}`);
    const jpg = done.jpg;
    const jm = await sharp(jpg).metadata();
    ok(
      jm.format === "jpeg" && jm.width === w && jm.height === h,
      `  JPEG download ${jm.width}×${jm.height}, ${(jpg.length / 1024).toFixed(0)} KB, chroma ${jm.chromaSubsampling}`,
    );
  }

  console.log("\nAI Fill (free AI on the server)");
  {
    const t0 = Date.now();
    const fill = await convert({ file: src.file, method: "ai", width: 1920, height: 1080, placement: { scale: 1, x: 0.5, y: 0.5 } });
    const fd = fill.events.find((e) => e.type === "done");
    const stages = [...new Set(fill.events.filter((e) => e.type === "stage").map((e) => e.stage))];
    ok(!!fd && fd.width === 1920 && fd.height === 1080, `AI Fill → exactly 1920×1080 in ${((Date.now() - t0) / 1000).toFixed(1)}s [${stages.join(", ")}]${fd ? "" : " " + JSON.stringify(fill.events.at(-1))}`);
    if (fd) {
      // The painted sides must be real content, not empty/grey: check colour variation at the far left edge.
      const buf = fd.png;
      const { data } = await sharp(buf).extract({ left: 20, top: 0, width: 40, height: 1080 }).greyscale().raw().toBuffer({ resolveWithObject: true });
      let mn = 255, mx = 0;
      for (const v of data) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
      ok(mx - mn > 20, `painted side has real content (brightness range ${mn}–${mx})`);
    }
  }

  {
    // Regression: pale grainy paper with a dark drawing and bold text used to
    // come back with grey bars and copied fragments in the painted sides.
    const W = 1080, H = 1350;
    const noise = Buffer.alloc(W * H * 3);
    let seed = 7;
    for (let i = 0; i < W * H; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const v = 222 + (seed % 17) - 8;
      noise[i * 3] = noise[i * 3 + 1] = noise[i * 3 + 2] = v;
    }
    const art = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <text x="140" y="330" font-family="Arial" font-weight="900" font-size="150" fill="#111">do it</text>
      <path d="M300 600 L700 520 L760 900 L420 1100 Z" fill="#111"/><path d="M380 650 L640 600 L690 860 L460 1000 Z" fill="#eee"/></svg>`;
    const paper = await sharp(noise, { raw: { width: W, height: H, channels: 3 } }).composite([{ input: Buffer.from(art) }]).jpeg({ quality: 90 }).toBuffer();
    const up = await upload(paper, "paper.jpg", "image/jpeg");
    const t0 = Date.now();
    const r = await convert({ file: up.file, method: "ai", width: 2560, height: 1600, placement: { scale: 1, x: 0.5, y: 0.5 } });
    const d = r.events.find((e) => e.type === "done");
    ok(!!d, `AI Fill on pale grainy paper finished in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    if (d) {
      const buf = d.png;
      // Painted sides are x < ~768 and x > ~1792. Every painted column should stay paper-coloured.
      const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
      const colMean = (x) => { let t = 0; for (let y = 0; y < info.height; y++) t += data[y * info.width + x]; return t / info.height; };
      let worst = 255, darkPx = 0;
      for (let x = 0; x < info.width; x++) {
        if (x > 700 && x < 1860) continue;
        worst = Math.min(worst, colMean(x));
        for (let y = 0; y < info.height; y++) if (data[y * info.width + x] < 120) darkPx++;
      }
      ok(worst > 205, `painted sides have no grey bars (darkest column ${worst.toFixed(0)}, paper ≈ 222)`);
      ok(darkPx < 200, `painted sides have no copied dark fragments (${darkPx} dark pixels)`);
    }
  }

  console.log("\nFlip & rotate");
  const rot = await convert({ file: src.file, method: "ambient", width: 1920, height: 1080, orientation: { rotate: 90, flipH: true, flipV: false } });
  const rotDone = rot.events.find((e) => e.type === "done");
  ok(!!rotDone && rotDone.width === 1920 && rotDone.height === 1080, "rotated + flipped conversion is exactly 1920×1080");
  const badRot = await convert({ file: src.file, method: "ambient", width: 1920, height: 1080, orientation: { rotate: 45 } });
  ok(badRot.status === 400, `rejects 45° rotation (${badRot.events[0].error})`);

  console.log("\nSmart Scale & preview");
  const phoneSmart = await convert({ file: src.file, method: "smart", width: 1920, height: 1080 });
  ok(phoneSmart.events.some((e) => e.type === "error" && /too much for Smart Scale/.test(e.message)), "Smart Scale refuses a tall phone wallpaper (3.7× shape change)");
  const photo = await upload(await wallpaper(1600, 1200).jpeg({ quality: 90 }).toBuffer(), "photo.jpg", "image/jpeg");
  const sm = await convert({ file: photo.file, method: "smart", width: 2560, height: 1440 });
  const smDone = sm.events.find((e) => e.type === "done");
  ok(!!smDone && smDone.width === 2560 && smDone.height === 1440, `Smart Scale 4:3 photo → 2560×1440 [${sm.events.filter((e) => e.type === "stage").map((e) => e.stage).join(", ")}]`);
  if (smDone) {
    const m = await sharp(smDone.png).metadata();
    ok(m.width === 2560 && m.height === 1440, `  file is exactly ${m.width}×${m.height}`);
  }
  for (const [method, sid, w, h] of [["smart", photo.file, 3840, 2160], ["ambient", src.file, 3440, 1440]]) {
    const res = await fetch(`${BASE}/api/preview`, {
      method: "POST",
      body: form(sid, { method, width: w, height: h, placement: { scale: 1, x: 0.3, y: 0.5 } }),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const pm = res.ok ? await sharp(buf).metadata() : {};
    ok(res.ok && pm.format === "jpeg" && Math.abs(pm.width / pm.height - w / h) < 0.01 && pm.width <= 1000, `preview ${method} ${w}×${h} → ${pm.width}×${pm.height} jpeg`);
  }

  console.log("\nQuality & enhancement");
  {
    // Small 4:3 photo onto 4K: original must be enlarged ~2.4x.
    const small = await upload(await wallpaper(1200, 900).jpeg({ quality: 90 }).toBuffer(), "small.jpg", "image/jpeg");
    const base = { file: small.file, method: "smart", width: 3840, height: 2160 };
    const plain = (await convert({ ...base, enhance: "off" })).events.find((e) => e.type === "done");
    ok(!!plain && plain.enhance === "off" && plain.upscale === 2.4, `no enhancement: enlarged ${plain?.upscale}×, enhance=${plain?.enhance}`);
    const sh = await convert({ ...base, enhance: "sharpen" });
    const shDone = sh.events.find((e) => e.type === "done");
    ok(!!shDone && shDone.enhance === "sharpen" && shDone.width === 3840 && shDone.height === 2160, `sharpen → 3840×2160 [${sh.events.filter((e) => e.type === "stage").map((e) => e.stage).join(", ")}]`);
    if (plain && shDone) {
      // Sharpened result should have more edge energy than the plain one.
      const lap = async (buf) => {
        const { data, info } = await sharp(buf).greyscale().extract({ left: 1400, top: 700, width: 1000, height: 700 }).raw().toBuffer({ resolveWithObject: true });
        let e = 0;
        for (let y = 1; y < info.height - 1; y++) for (let x = 1; x < info.width - 1; x++) {
          const i = y * info.width + x;
          e += Math.abs(4 * data[i] - data[i - 1] - data[i + 1] - data[i - info.width] - data[i + info.width]);
        }
        return e / (info.width * info.height);
      };
      const [a, b] = [await lap(plain.png), await lap(shDone.png)];
      ok(b > a * 1.1, `sharpened result has crisper edges (${a.toFixed(2)} → ${b.toFixed(2)})`);
    }
    const ai = await convert({ ...base, enhance: "ai" });
    const aiDone = ai.events.find((e) => e.type === "done");
    if (process.env.NO_AI_UPSCALE) ok(!!aiDone && aiDone.enhance === "sharpen", "AI upscale is off here: Sharpen is used instead");
    else ok(!!aiDone && aiDone.enhance === "ai" && aiDone.width === 3840 && aiDone.height === 2160 && aiDone.upscale === 2.4, `AI upscale on the server → 3840×2160, grade still based on 2.4× [${[...new Set(ai.events.filter((e) => e.type === "stage").map((e) => e.stage))].join(", ")}]`);
    const big = await upload(await wallpaper(3000, 2000).png().toBuffer(), "big.png", "image/png");
    const nat = (await convert({ file: big.file, method: "smart", width: 1920, height: 1080, enhance: "sharpen" })).events.find((e) => e.type === "done");
    ok(!!nat && nat.enhance === "off" && nat.upscale < 1, `large original: no enhancement needed (enlarge ${nat?.upscale}×)`);
    const bad = await convert({ ...base, enhance: "magic" });
    ok(bad.status === 400, "rejects unknown enhancement");
  }

  console.log("\nRemoved crop method");
  const legacy = await convert({ file: src.file, method: "crop", width: 1920, height: 1080 });
  ok(legacy.status === 400, "crop is no longer an accepted method");

  console.log("\nParameter validation");
  let bad = await convert({ file: src.file, method: "ambient", width: 99999, height: 1080 });
  ok(bad.status === 400, `rejects out-of-range width (${bad.events[0].error})`);
  bad = await convert({ file: src.file, method: "ambient", width: 1080, height: 1920 });
  ok(bad.status === 400, `rejects portrait target (${bad.events[0].error})`);
  bad = await convert({ method: "ambient", width: 1920, height: 1080 });
  ok(bad.status === 400, `rejects a request without a picture (${bad.events[0].error})`);
  ok((await fetch(`${BASE}/api/result/x`)).status === 404, "no address to fetch other people's pictures from");

  console.log(`\n${failures === 0 ? "All API checks passed" : `${failures} check(s) FAILED`}`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
