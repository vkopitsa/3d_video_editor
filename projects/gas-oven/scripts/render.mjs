// GPU render pipeline: Remotion (WebGL on the GPU) -> JPEG sequence -> ffmpeg hardware H.264
// (Linux: NVIDIA + h264_nvenc; macOS Apple Silicon: ANGLE/Metal + h264_videotoolbox).
// Usage: npm run render -- [--frames=a-b] [--quality=final|draft] [--out=renders/x.mp4] [--chunks=N]
//                          [--parallel=P] [--concurrency=T] [--gl=vulkan]
// Output protocol on stdout: `PROGRESS <done>/<total>` lines, then `DONE <path>` or `FAILED <reason>` (exit 1).
// Resumable: finished chunks (renders/.work-<name>/chunk-<i>.done) are reused on the next run with the same
// frame range, quality and chunk count. The work directory is deleted after a successful encode.
import { bundle } from "@remotion/bundler";
import { makeCancelSignal, renderFrames, selectComposition } from "@remotion/renderer";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, statSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acquireLock, bundleDirFor, lockPathFor, releaseLock, workDirFor } from "./render-lib.mjs";
import { CHROME, DEFAULT_GL, ENCODER, FFMPEG, IS_MAC, checkTools, isGpuHardware, probeGl } from "./gpu-check.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { compositionId: COMPOSITION } = JSON.parse(readFileSync(resolve(root, "studio.json"), "utf8"));

// Tuned on RTX 3060 12 GB / 8 CPU threads (see task-E2-report.md).
const QUALITY = {
  final: { jpegQuality: 97, nvencPreset: "p7", cq: 19, vtQ: 80 },
  draft: { jpegQuality: 80, nvencPreset: "p4", cq: 26, vtQ: 60 },
};
const DEFAULT_CHUNKS = 24;
// Apple Silicon has one shared GPU: fewer Chromes, more tabs each.
const DEFAULT_PARALLEL = IS_MAC ? 2 : 4; // chunks rendered at once (one Chrome each)
const DEFAULT_CONCURRENCY = IS_MAC ? 3 : 2; // tabs per Chrome

const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const i = a.indexOf("="); return i < 0 ? [a.slice(2), "true"] : [a.slice(2, i), a.slice(i + 1)]; }),
);

const log = [];
let logPath = null;
const toFile = (s) => { if (logPath) try { appendFileSync(logPath, `${s}\n`); } catch {} };
const note = (s) => { log.push(s); if (log.length > 60) log.shift(); toFile(s); console.error(s); };
const fail = (reason, detail) => {
  const full = String(detail ?? reason);
  toFile(`FAILED ${full}`);
  const tail = log.slice(-15).join("\n");
  if (detail) console.error(`--- error ---\n${full}`);
  if (tail) console.error(`--- log tail ---\n${tail}`);
  const first = String(reason).split("\n")[0];
  console.log(`FAILED ${first}${logPath ? ` (log: ${logPath})` : ""}`);
  process.exit(1);
};

// Content hash of everything that influences the rendered frames.
function sourceHash(root) {
  const h = createHash("sha256");
  const walk = (p) => {
    if (!existsSync(p)) return;
    if (statSync(p).isDirectory()) { for (const f of readdirSync(p).sort()) walk(resolve(p, f)); return; }
    h.update(p.slice(root.length)).update(readFileSync(p));
  };
  for (const d of ["src", "public", "package.json", "studio.json"]) walk(resolve(root, d));
  return h.digest("hex");
}

async function main() {
  const quality = args.quality ?? "final";
  if (!QUALITY[quality]) return fail(`unknown --quality=${quality} (final|draft)`);
  const q = QUALITY[quality];
  const gl = args.gl ?? DEFAULT_GL;
  const out = resolve(root, args.out ?? `renders/video-${quality}.mp4`);
  const parallel = Number(args.parallel ?? DEFAULT_PARALLEL);
  const concurrency = Number(args.concurrency ?? DEFAULT_CONCURRENCY);

  mkdirSync(dirname(out), { recursive: true });
  // Single render at a time: refuse before touching this output's log or work dir.
  const lockPath = lockPathFor(dirname(out));
  const lock = acquireLock(lockPath, out);
  if (!lock.ok) return fail(`another render is running (pid ${lock.holder?.pid}, out ${lock.holder?.out})`);
  const unlock = () => releaseLock(lockPath);
  process.on("exit", unlock);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(130));
  logPath = out.replace(/\.mp4$/i, "") + ".log";
  writeFileSync(logPath, `# render ${new Date().toISOString()} ${process.argv.slice(2).join(" ")}\n`);
  const toolErr = checkTools();
  if (toolErr) return fail(toolErr);

  const info = await probeGl(gl).catch((e) => ({ webgl: false, renderer: String(e?.message ?? e), vendor: "" }));
  if (!info.webgl || !isGpuHardware(info)) return fail(`GPU unavailable for --gl=${gl}: renderer="${info.renderer}"`);
  note(`GPU: ${info.renderer}`);

  note("Bundling...");
  const bundleDir = bundleDirFor(out);
  mkdirSync(bundleDir, { recursive: true });
  const serveUrl = await bundle({ entryPoint: resolve(root, "src/index.ts"), outDir: bundleDir });
  const inputProps = { quality };
  const chromiumOptions = { gl };
  const comp = await selectComposition({ serveUrl, id: COMPOSITION, inputProps, browserExecutable: CHROME, chromiumOptions });

  let [from, to] = [0, comp.durationInFrames - 1];
  if (args.frames) {
    const m = /^(\d+)-(\d+)$/.exec(args.frames);
    if (!m) return fail(`bad --frames=${args.frames} (expected a-b)`);
    [from, to] = [Number(m[1]), Number(m[2])];
    if (from > to || to >= comp.durationInFrames) return fail(`--frames out of range 0-${comp.durationInFrames - 1}`);
  }
  const total = to - from + 1;
  const chunkCount = Math.max(1, Math.min(total, Number(args.chunks ?? DEFAULT_CHUNKS)));
  const size = Math.ceil(total / chunkCount);
  const chunks = [];
  for (let a = from; a <= to; a += size) chunks.push({ index: chunks.length, a, b: Math.min(to, a + size - 1) });

  const work = workDirFor(out);
  mkdirSync(work, { recursive: true });
  const sig = JSON.stringify({ from, to, quality, chunks: chunks.length, src: sourceHash(root), w: comp.width, h: comp.height });
  const sigFile = resolve(work, "signature.json");
  if (existsSync(sigFile) && readFileSync(sigFile, "utf8") !== sig) {
    note("Settings or source changed since the last partial run; discarding old chunks.");
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
  }
  writeFileSync(sigFile, sig);
  const marker = (c) => resolve(work, `chunk-${c.index}.done`);

  let done = 0;
  const pending = [];
  for (const c of chunks) {
    if (existsSync(marker(c))) done += c.b - c.a + 1;
    else pending.push(c);
  }
  note(`${chunks.length} chunks (${chunks.length - pending.length} already finished), parallel=${parallel}, tabs=${concurrency}`);
  let lastPrint = 0;
  const progress = (force = false) => {
    const now = Date.now();
    if (force || now - lastPrint >= 500) { lastPrint = now; console.log(`PROGRESS ${done}/${total}`); }
  };
  progress(true);

  const t0 = Date.now();
  const framesBefore = done;
  const { cancelSignal, cancel } = makeCancelSignal();
  let failure = null;
  const queue = [...pending];
  const worker = async () => {
    while (queue.length && !failure) {
      const c = queue.shift();
      let last = 0;
      try {
        await renderFrames({
          composition: comp,
          serveUrl,
          inputProps,
          outputDir: work,
          imageFormat: "jpeg",
          jpegQuality: q.jpegQuality,
          frameRange: [c.a, c.b],
          concurrency,
          chromiumOptions,
          browserExecutable: CHROME,
          cancelSignal,
          timeoutInMilliseconds: 120000,
          onFrameUpdate: (n) => { done += n - last; last = n; progress(); },
          logLevel: "error",
          onBrowserLog: (l) => { toFile(`[browser ${l.type}] ${l.text}`); if (l.type === "error") { log.push(`[browser error] ${l.text}`); if (log.length > 60) log.shift(); } },
          onStart: () => {},
        });
        writeFileSync(marker(c), "ok");
      } catch (e) {
        done -= last; // frames of an unfinished chunk are re-rendered on resume
        if (!failure) {
          failure = { reason: `chunk ${c.index} (frames ${c.a}-${c.b}) failed: ${e?.message ?? e}`, detail: String(e?.stack ?? e) };
          cancel();
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, pending.length) }, worker));
  if (failure) return fail(failure.reason, failure.detail);
  progress(true);

  const renderSec = (Date.now() - t0) / 1000;
  const newFrames = total - framesBefore;
  if (newFrames > 0) note(`Render: ${renderSec.toFixed(1)}s for ${newFrames} frames = ${(renderSec / newFrames).toFixed(3)} s/frame (projected full video: ${((renderSec / newFrames) * comp.durationInFrames / 60).toFixed(1)} min)`);

  const t1 = Date.now();
  const tmp = resolve(work, "encode.mp4");
  // Remotion pads frame numbers per chunk (digits of the chunk end), so normalise to one width for ffmpeg.
  const files = new Set();
  for (const f of readdirSync(work)) {
    const m = /^(element-|f)(\d+)\.jpeg$/.exec(f);
    if (!m) continue;
    if (m[1] === "element-") renameSync(resolve(work, f), resolve(work, `f${m[2].padStart(5, "0")}.jpeg`));
    files.add(Number(m[2]));
  }
  for (let n = from; n <= to; n++) if (!files.has(n)) return fail(`frame ${n} missing after render`);
  const code = await encode({ work, from, total, fps: comp.fps, q, tmp });
  if (code !== 0) return fail(`ffmpeg exited with code ${code}`);
  note(`Encode: ${((Date.now() - t1) / 1000).toFixed(1)}s`);
  renameSync(tmp, out);
  rmSync(work, { recursive: true, force: true });
  note(`Total: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(`DONE ${out.startsWith(process.cwd()) ? out.slice(process.cwd().length + 1) : out}`);
}

function encode({ work, from, total, fps, q, tmp }) {
  const ff = spawn(FFMPEG, [
    "-y", "-hide_banner", "-loglevel", "error",
    "-framerate", String(fps), "-start_number", String(from), "-i", resolve(work, "f%05d.jpeg"),
    "-frames:v", String(total),
    "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p",
    ...(ENCODER === "h264_videotoolbox"
      ? ["-c:v", ENCODER, "-q:v", String(q.vtQ), "-allow_sw", "0", "-profile:v", "high"]
      : ["-c:v", ENCODER, "-preset", q.nvencPreset, "-rc", "vbr", "-cq", String(q.cq), "-b:v", "0"]),
    "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", "-f", "mp4", tmp,
  ], { stdio: ["ignore", "ignore", "pipe"] });
  ff.stderr.on("data", (d) => note(`ffmpeg: ${d.toString().trim()}`));
  return new Promise((res) => { ff.on("error", (e) => { note(String(e)); res(1); }); ff.on("close", (c) => res(c ?? 1)); });
}

main().catch((e) => fail(e?.message ?? e));
