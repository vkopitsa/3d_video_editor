// Single-frame renderer on the GPU (NVIDIA on Linux, Apple GPU on macOS).
// Usage: npm run still -- --frame=N [--quality=final|draft] [--scale=0.1-1] --out=path.png|.jpg [--gl=vulkan]
// Prints `DONE <path>` on success, or `FAILED <reason>` (exit 1).
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CHROME, DEFAULT_GL, checkTools, isGpuHardware, probeGl } from "./gpu-check.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { compositionId: COMPOSITION } = JSON.parse(readFileSync(resolve(root, "studio.json"), "utf8"));
const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const i = a.indexOf("="); return i < 0 ? [a.slice(2), "true"] : [a.slice(2, i), a.slice(i + 1)]; }),
);
const fail = (reason) => { console.log(`FAILED ${String(reason).split("\n")[0]}`); process.exit(1); };

try {
  const frame = Number(args.frame ?? 0);
  const quality = args.quality ?? "final";
  if (!Number.isInteger(frame) || frame < 0) fail(`bad --frame=${args.frame}`);
  if (quality !== "final" && quality !== "draft") fail(`unknown --quality=${quality} (final|draft)`);
  const scale = Number(args.scale ?? 1);
  if (!(scale >= 0.1 && scale <= 1)) fail(`bad --scale=${args.scale} (0.1-1)`);
  const out = resolve(root, args.out ?? `renders/still-${frame}.png`);
  const gl = args.gl ?? process.env.STILL_GL ?? DEFAULT_GL;

  const toolErr = checkTools({ needFfmpeg: false });
  if (toolErr) fail(toolErr);
  const info = await probeGl(gl);
  if (!info.webgl || !isGpuHardware(info)) fail(`GPU unavailable for --gl=${gl}: renderer="${info.renderer}"`);

  mkdirSync(dirname(out), { recursive: true });
  const bundleDir = resolve(root, "renders/.bundle-still");
  mkdirSync(bundleDir, { recursive: true });
  const serveUrl = await bundle({ entryPoint: resolve(root, "src/index.ts"), outDir: bundleDir });
  const inputProps = { quality };
  const chromiumOptions = { gl };
  const composition = await selectComposition({ serveUrl, id: COMPOSITION, inputProps, browserExecutable: CHROME, chromiumOptions });
  if (frame >= composition.durationInFrames) fail(`--frame out of range 0-${composition.durationInFrames - 1}`);
  const jpeg = out.endsWith(".jpg") || out.endsWith(".jpeg");
  await renderStill({ composition, serveUrl, output: out, frame, inputProps, scale, imageFormat: jpeg ? "jpeg" : "png", ...(jpeg ? { jpegQuality: 80 } : {}), chromiumOptions, browserExecutable: CHROME });
  console.log(`DONE ${args.out ?? out}`);
} catch (e) {
  fail(e?.message ?? e);
}
