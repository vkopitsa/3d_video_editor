// Minimal still renderer (E2 replaces this with the full GPU pipeline).
// Usage: npm run still -- --frame=N --out=path.png
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => a.slice(2).split("=")),
);
const frame = args.frame ?? "0";
const out = args.out ?? `out/still-${frame}.png`;
const gl = args.gl ?? process.env.STILL_GL ?? "vulkan";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const r = spawnSync(
  "npx",
  ["remotion", "still", "src/index.ts", "Escalator", out, `--frame=${frame}`, `--gl=${gl}`, "--browser-executable=/usr/bin/google-chrome"],
  { cwd: root, stdio: "inherit" },
);
if (r.status === 0) console.log(`DONE ${out}`);
process.exit(r.status ?? 1);
