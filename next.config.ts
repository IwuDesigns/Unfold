import type { NextConfig } from "next";

const onVercel = !!process.env.VERCEL;
const ORT = "node_modules/onnxruntime-node/bin/napi-v6";

const nextConfig: NextConfig = {
  // Native modules (image processing and the free AI engine); keep them out of the bundle.
  serverExternalPackages: ["sharp", "onnxruntime-node"],
  poweredByHeader: false,
  // Preview on a phone: devices on the home network may use the dev server. No effect on the published site.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "*.local"],
  // One small processor and 5 minutes per request: not enough for AI upscale (see quality.ts).
  env: { NEXT_PUBLIC_AI_UPSCALE: process.env.NEXT_PUBLIC_AI_UPSCALE ?? (onVercel ? "off" : "on") },
  // The processing thread and the AI models are opened by path, so Next.js can't see that they're needed.
  outputFileTracingIncludes: {
    "/api/convert": [
      ".ai-worker/**/*",
      "models/lama.onnx",
      "models/u2net/**/*",
      ...(onVercel ? [] : ["models/esrgan/**/*"]),
      `${ORT}/${process.platform}/${process.arch}/**/*`,
      "node_modules/onnxruntime-node/{package.json,dist/**/*}",
      "node_modules/onnxruntime-common/**/*",
      "node_modules/{sharp,detect-libc,semver}/**/*",
      "node_modules/@img/**/*",
    ],
  },
  // Other systems' copies of the AI engine, sources and build output.
  outputFileTracingExcludes: {
    "/*": [
      ...["darwin", "win32", "linux"].flatMap((os) => ["x64", "arm64"].filter((cpu) => os !== process.platform || cpu !== process.arch).map((cpu) => `${ORT}/${os}/${cpu}/**/*`)),
      "src/**/*",
      "scripts/**/*",
      "public/**/*",
    ],
  },
};

export default nextConfig;
