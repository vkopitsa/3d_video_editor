// Exit 0 only if Chrome in the chosen --gl mode exposes a hardware NVIDIA WebGL renderer.
// Usage: node scripts/gpu-check.mjs [--gl=vulkan]
import { openBrowser } from "@remotion/renderer";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Verified on this machine (RTX 3060): vulkan -> NVIDIA hardware. angle-egl also reports NVIDIA
// but lost objects in an earlier task, so vulkan is the default.
export const DEFAULT_GL = "vulkan";
export const CHROME = process.env.CHROME ?? process.env.CHROME_BIN ?? "/usr/bin/google-chrome";
export const FFMPEG = process.env.FFMPEG ?? "ffmpeg";

// Returns an error string if Chrome or an NVENC-capable ffmpeg is missing, else null.
export function checkTools({ needFfmpeg = true } = {}) {
  if (!existsSync(CHROME)) return `Chrome not found at ${CHROME} (set CHROME=/path/to/chrome)`;
  if (!needFfmpeg) return null;
  const r = spawnSync(FFMPEG, ["-hide_banner", "-encoders"], { encoding: "utf8" });
  if (r.error || r.status !== 0) return `ffmpeg not runnable: ${FFMPEG} (set FFMPEG=/path/to/ffmpeg)`;
  if (!/h264_nvenc/.test(r.stdout)) return `ffmpeg (${FFMPEG}) has no h264_nvenc encoder`;
  return null;
}

export async function probeGl(gl) {
  const browser = await openBrowser("chrome", {
    browserExecutable: CHROME,
    chromiumOptions: { gl },
    shouldDumpIo: false,
    logLevel: "error",
  });
  try {
    const page = await browser.newPage({ context: () => null, logLevel: "error", indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => {} });
    const info = await page.evaluate(() => {
      const c = document.createElement("canvas");
      const g = c.getContext("webgl2") || c.getContext("webgl");
      if (!g) return { renderer: "", vendor: "", webgl: false };
      const ext = g.getExtension("WEBGL_debug_renderer_info");
      return {
        webgl: true,
        renderer: ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "",
        vendor: ext ? g.getParameter(ext.UNMASKED_VENDOR_WEBGL) : "",
      };
    });
    return info;
  } finally {
    await browser.close({ silent: true }).catch(() => {});
  }
}

export function isNvidiaHardware({ renderer, vendor }) {
  const s = `${vendor} ${renderer}`;
  return /nvidia/i.test(s) && !/swiftshader|llvmpipe|software|subzero/i.test(s);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gl = process.argv.find((a) => a.startsWith("--gl="))?.slice(5) ?? DEFAULT_GL;
  const toolErr = checkTools();
  if (toolErr) { console.log(`FAILED ${toolErr}`); process.exit(1); }
  try {
    const info = await probeGl(gl);
    const ok = info.webgl && isNvidiaHardware(info);
    console.log(`gl=${gl} vendor="${info.vendor}" renderer="${info.renderer}"`);
    console.log(ok ? "NVIDIA Hardware accelerated: OK" : "FAILED: not a hardware NVIDIA renderer");
    process.exit(ok ? 0 : 1);
  } catch (e) {
    console.log(`FAILED: ${e?.message ?? e}`);
    process.exit(1);
  }
}
