// Exit 0 only if Chrome in the chosen --gl mode exposes a hardware NVIDIA WebGL renderer.
// Usage: node scripts/gpu-check.mjs [--gl=vulkan]
import { openBrowser } from "@remotion/renderer";
import { pathToFileURL } from "node:url";

// Verified on this machine (RTX 3060): vulkan -> NVIDIA hardware; angle-egl -> not NVIDIA, lost objects.
export const DEFAULT_GL = "vulkan";
export const CHROME = process.env.CHROME_BIN ?? "/usr/bin/google-chrome";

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
