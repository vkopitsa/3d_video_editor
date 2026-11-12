import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFile, lstat, mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { isLangCode } from '@studio/contract/src/captions';
import { isVoiceTrackId } from '@studio/contract/src/voiceTrack';
import type { AudioTrack, AudioTracksData } from '@studio/contract/src/audioTracks';
import { resolveAsset } from './assets';
import { readAudioTracks } from './audioTracks';
import { readManifestFile } from './projectFiles';
import type { RenderManager } from './render';

export type ExportOptions = { captions: boolean; voice: boolean; video: boolean; includeAudio: boolean; rerender: boolean };
export type ExportFile = { name: string; size: number };
export type ExportMsg =
  | { type: 'export-state'; running: boolean; step: string; stepIndex: number; steps: number }
  | { type: 'export-done'; dir: string; files: ExportFile[] }
  | { type: 'export-failed'; reason: string }
  | { type: 'export-cancelled' };

export type ExportInfo = {
  captionLangs: string[];
  voiceLangs: string[];
  /** Newest rendered video in renders/ (project-relative), if any. */
  render: { file: string; stale: boolean } | null;
  hasMusic: boolean;
};

// ---------------------------------------------------------------- pure helpers

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** `YYYYMMDD-HHMMSS` in local time. */
export const exportStamp = (d: Date): string =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export const exportDirRel = (d: Date): string => `exports/${exportStamp(d)}`;

export type ExportItem =
  | { kind: 'caption'; lang: string; from: string; to: string }
  | { kind: 'voice'; lang: string; to: string }
  | { kind: 'video'; to: string };

/** Pure. Which files an export writes, with YouTube-friendly names. `from` is relative to the project. */
export function planExport(i: { captionLangs: string[]; voiceLangs: string[] }, o: Pick<ExportOptions, 'captions' | 'voice' | 'video'>): ExportItem[] {
  const items: ExportItem[] = [];
  if (o.captions) for (const lang of i.captionLangs) items.push({ kind: 'caption', lang, from: `public/captions/${lang}.srt`, to: `captions.${lang}.srt` });
  if (o.voice) for (const lang of i.voiceLangs) items.push({ kind: 'voice', lang, to: `voice.${lang}.mp3` });
  if (o.video) items.push({ kind: 'video', to: 'video.mp4' });
  return items;
}

/** Pure. A render is stale when any source file is newer than it. */
export const isRenderStale = (renderMtimeMs: number, sourceMtimesMs: number[]): boolean =>
  sourceMtimesMs.some((m) => m > renderMtimeMs);

/** Voice tracks that have clips -> their language codes. Muted state is ignored: voice files always export. */
export function voiceLangsOf(data: AudioTracksData): string[] {
  return data.tracks
    .filter((t) => isVoiceTrackId(t.id) && t.clips.length > 0)
    .map((t) => t.id.slice('voice-'.length))
    .filter(isLangCode);
}

/** Music/SFX tracks that will be mixed into the video: not voice, not muted, with clips. */
export const musicTracksOf = (data: AudioTracksData): AudioTrack[] =>
  data.tracks.filter((t) => !isVoiceTrackId(t.id) && !t.muted && t.clips.length > 0);

const num = (n: number) => String(Math.round(n * 10000) / 10000);

/** ffmpeg `volume` expression over clip-local seconds `t` (track volume x envelope x clip volume). Constant when there are no keys. */
export function volumeFilter(track: Pick<AudioTrack, 'volume' | 'volumeKeys'>, clip: { from: number; volume: number }, fps: number): string {
  const base = track.volume * clip.volume;
  const keys = track.volumeKeys ?? [];
  if (!keys.length) return `volume=${num(base)}`;
  const pts = keys.map((k) => ({ t: (k.frame - clip.from) / fps, v: k.volume }));
  let e = num(pts[pts.length - 1].v);
  for (let i = pts.length - 2; i >= 0; i--) {
    const a = pts[i], b = pts[i + 1];
    e = `if(lt(t,${num(b.t)}),${num(a.v)}+(${num(b.v - a.v)})*(t-${num(a.t)})/${num(b.t - a.t)},${e})`;
  }
  e = `if(lt(t,${num(pts[0].t)}),${num(pts[0].v)},${e})`;
  return `volume='${num(base)}*(${e})':eval=frame`;
}

export type Mix = { inputs: string[]; filter: string; label: string };

/**
 * Pure. Mixes the clips of `tracks` into one stream `[aout]`: each clip is trimmed, volume-shaped and delayed to its
 * start, then summed. `resolve` maps a clip src to an absolute file. Input indexes start at `firstInput` (video is 0).
 * Null when nothing audible remains.
 */
export function buildAudioMix(tracks: AudioTrack[], fps: number, durationFrames: number, resolve: (src: string) => string, firstInput = 0): Mix | null {
  const inputs: string[] = [];
  const parts: string[] = [];
  const labels: string[] = [];
  for (const t of tracks) {
    for (const c of t.clips) {
      const dur = Math.min(c.duration, durationFrames - c.from);
      if (c.from < 0 || dur < 1) continue;
      const idx = firstInput + inputs.length;
      inputs.push(resolve(c.src));
      const label = `c${labels.length}`;
      labels.push(label);
      parts.push(
        `[${idx}:a]atrim=start=${num(c.trimStart / fps)}:duration=${num(dur / fps)},asetpts=PTS-STARTPTS,` +
        `aformat=sample_rates=48000:channel_layouts=stereo,${volumeFilter(t, c, fps)},adelay=${Math.round((c.from / fps) * 1000)}:all=1[${label}]`,
      );
    }
  }
  if (!labels.length) return null;
  parts.push(`${labels.map((l) => `[${l}]`).join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0:duration=longest[aout]`);
  return { inputs, filter: parts.join(';'), label: 'aout' };
}

const BASE = ['-y', '-hide_banner', '-loglevel', 'error'];
const secs = (frames: number, fps: number) => num(frames / fps);

/** Pure. Video file with the mix as AAC (`mix`), or with no audio stream (`mix` null: `-an`). Video is stream-copied. */
export function videoMuxArgs(video: string, out: string, mix: Mix | null, fps: number, durationFrames: number): string[] {
  if (!mix) return [...BASE, '-i', video, '-map', '0:v:0', '-an', '-c:v', 'copy', '-movflags', '+faststart', out];
  return [
    ...BASE, '-i', video, ...mix.inputs.flatMap((f) => ['-i', f]),
    '-filter_complex', mix.filter, '-map', '0:v:0', '-map', `[${mix.label}]`,
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', secs(durationFrames, fps), '-movflags', '+faststart', out,
  ];
}

/** Pure. One mp3 for a voice mix, as long as the video. */
export function voiceArgs(mix: Mix, out: string, fps: number, durationFrames: number): string[] {
  return [...BASE, ...mix.inputs.flatMap((f) => ['-i', f]), '-filter_complex', mix.filter, '-map', `[${mix.label}]`,
    '-c:a', 'libmp3lame', '-q:a', '2', '-t', secs(durationFrames, fps), out];
}

// ---------------------------------------------------------------- ffmpeg binary

export type FfmpegBin = { bin: string; cwd?: string; env: NodeJS.ProcessEnv };

/**
 * The ffmpeg Remotion ships (`@remotion/compositor-<platform>`), needing its own folder on the library path; else
 * `$FFMPEG`, else `ffmpeg` from PATH.
 */
export function findFfmpeg(env: NodeJS.ProcessEnv = process.env, req: NodeRequire = createRequire(import.meta.url)): FfmpegBin {
  if (env.FFMPEG) return { bin: env.FFMPEG, env };
  const { platform, arch } = process;
  const names = platform === 'darwin' ? [`darwin-${arch}`] : platform === 'linux' ? [`linux-${arch}-gnu`, `linux-${arch}-musl`] : platform === 'win32' ? [`win32-${arch}-msvc`] : [];
  for (const n of names) {
    try {
      const dir = path.dirname(req.resolve(`@remotion/compositor-${n}/package.json`));
      const bin = path.join(dir, platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
      const lib = platform === 'darwin' ? 'DYLD_LIBRARY_PATH' : 'LD_LIBRARY_PATH';
      return { bin, cwd: dir, env: { ...env, [lib]: [dir, env[lib]].filter(Boolean).join(path.delimiter) } };
    } catch { /* try next */ }
  }
  return { bin: 'ffmpeg', env };
}

export type FfmpegRunner = (args: string[], onChild?: (c: ChildProcess) => void) => Promise<{ code: number | null; stderr: string }>;

export const defaultRunner = (ff: FfmpegBin = findFfmpeg()): FfmpegRunner => (args, onChild) =>
  new Promise((resolve) => {
    const child = spawn(ff.bin, args, { cwd: ff.cwd, env: ff.env, stdio: ['ignore', 'ignore', 'pipe'] });
    onChild?.(child);
    let stderr = '';
    child.stderr!.setEncoding('utf8').on('data', (d: string) => { stderr = (stderr + d).slice(-4000); });
    child.on('error', (e) => resolve({ code: null, stderr: `${e.message}\n${stderr}` }));
    child.on('close', (code) => resolve({ code, stderr }));
  });

// ---------------------------------------------------------------- project scanning

async function newestMtime(root: string, skip: (rel: string) => boolean, rel = ''): Promise<number> {
  let newest = 0;
  let entries;
  try { entries = await readdir(path.join(root, rel), { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.name === 'node_modules' || skip(r)) continue;
    if (e.isDirectory()) newest = Math.max(newest, await newestMtime(root, skip, r));
    else if (e.isFile()) newest = Math.max(newest, (await stat(path.join(root, r))).mtimeMs);
  }
  return newest;
}

/** The newest `renders/*.mp4` that is a whole-video render (not a frame range), with its mtime. */
async function latestRender(projectDir: string): Promise<{ file: string; mtimeMs: number } | null> {
  let names: string[];
  try { names = await readdir(path.join(projectDir, 'renders')); } catch { return null; }
  let best: { file: string; mtimeMs: number } | null = null;
  for (const n of names) {
    if (!n.endsWith('.mp4') || n.startsWith('studio-frames-')) continue;
    const s = await stat(path.join(projectDir, 'renders', n)).catch(() => null);
    if (s?.isFile() && (!best || s.mtimeMs > best.mtimeMs)) best = { file: `renders/${n}`, mtimeMs: s.mtimeMs };
  }
  return best;
}

/** What the Export dialog can offer. Audio is not a render input (it is mixed in at export), so `public/audio` is ignored. */
export async function exportInfo(projectDir: string): Promise<ExportInfo> {
  let captionLangs: string[] = [];
  try {
    captionLangs = (await readdir(path.join(projectDir, 'public', 'captions')))
      .filter((n) => n.endsWith('.srt')).map((n) => n.slice(0, -4)).filter(isLangCode).sort();
  } catch { /* none */ }
  const tracks = await readAudioTracks(projectDir).catch(() => ({ version: 1 as const, tracks: [] }));
  const r = await latestRender(projectDir);
  let render: ExportInfo['render'] = null;
  if (r) {
    const sources = await Promise.all([
      newestMtime(path.join(projectDir, 'src'), () => false),
      newestMtime(path.join(projectDir, 'public'), (rel) => rel === 'audio' || rel.startsWith('audio/')),
      stat(path.join(projectDir, 'studio.json')).then((s) => s.mtimeMs, () => 0),
    ]);
    render = { file: r.file, stale: isRenderStale(r.mtimeMs, sources) };
  }
  return { captionLangs, voiceLangs: voiceLangsOf(tracks), render, hasMusic: musicTracksOf(tracks).length > 0 };
}

// ---------------------------------------------------------------- manager

export type StartResult = { ok: true } | { ok: false; busy: string };

export type ExportDeps = {
  projectDir: string;
  render: Pick<RenderManager, 'startRender' | 'cancel' | 'busyReason'>;
  send: (m: ExportMsg) => void;
  /** Why an export cannot start now (agent turn, render lock, switch), else null. Must not include this manager. */
  externalBusy?: () => string | null;
  now?: () => Date;
  runner?: FfmpegRunner;
};

class Cancelled extends Error {}

/** One export job at a time. While it runs (except during its own render, which the render manager reports) the project is busy. */
export class ExportManager {
  private running = false;
  private renderPhase = false;
  private cancelled = false;
  private child: ChildProcess | null = null;
  private stepInfo = { step: '', stepIndex: 0, steps: 0 };

  constructor(private o: ExportDeps) {}

  busyReason(): string | null {
    return this.running && !this.renderPhase ? 'An export is running. Wait for it to finish or cancel it.' : null;
  }

  state(): ExportMsg {
    return { type: 'export-state', running: this.running, ...this.stepInfo };
  }

  cancel(): void {
    if (!this.running) return;
    this.cancelled = true;
    this.child?.kill('SIGTERM');
    if (this.renderPhase) this.o.render.cancel();
  }

  async start(opts: ExportOptions): Promise<StartResult> {
    if (this.running) return { ok: false, busy: 'An export is already running.' };
    const busy = this.o.render.busyReason() ?? this.o.externalBusy?.() ?? null;
    if (busy) return { ok: false, busy };
    if (!opts.captions && !opts.voice && !opts.video) return { ok: false, busy: 'Choose something to export.' };
    this.running = true; // before any await
    this.cancelled = false;
    this.stepInfo = { step: 'Preparing', stepIndex: 0, steps: 1 };
    this.o.send(this.state());
    void this.run(opts).catch((e) => {
      this.o.send(e instanceof Cancelled ? { type: 'export-cancelled' } : { type: 'export-failed', reason: e instanceof Error ? e.message : String(e) });
    }).finally(() => {
      this.running = false;
      this.renderPhase = false;
      this.child = null;
      this.o.send(this.state());
    });
    return { ok: true };
  }

  private step(label: string, index: number, steps: number) {
    if (this.cancelled) throw new Cancelled();
    this.stepInfo = { step: label, stepIndex: index, steps };
    this.o.send(this.state());
  }

  private async ffmpeg(args: string[], what: string): Promise<void> {
    const r = await (this.o.runner ?? defaultRunner())(args, (c) => { this.child = c; });
    this.child = null;
    if (this.cancelled) throw new Cancelled();
    if (r.code !== 0) throw new Error(`ffmpeg failed while ${what} (exit ${r.code}).${r.stderr ? `\n${r.stderr}` : ''}`);
  }

  private renderFinal(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.renderPhase = true;
      this.o.render.startRender({ quality: 'final' }, {
        onSettled: (r) => {
          this.renderPhase = false; // busy again, synchronously with the render ending
          if (r.cancelled) reject(new Cancelled());
          else if (r.done) resolve(r.done);
          else reject(new Error(r.failed ?? 'The render failed.'));
        },
        onProgress: (done, total) => {
          this.stepInfo = { ...this.stepInfo, step: `Rendering video (${done}/${total} frames)` };
          this.o.send(this.state());
        },
      }).then((s) => {
        if (!s.ok) { this.renderPhase = false; reject(new Error(s.busy)); }
      }, (e) => { this.renderPhase = false; reject(e); });
    });
  }

  private async run(opts: ExportOptions): Promise<void> {
    const dir = this.o.projectDir;
    const info = await exportInfo(dir);
    const plan = planExport(info, opts);
    const needRender = opts.video && (opts.rerender || !info.render || info.render.stale);
    const total = plan.length + (needRender ? 1 : 0);
    const outRel = exportDirRel(this.o.now?.() ?? new Date());
    const outDir = path.join(dir, outRel);
    await mkdir(outDir, { recursive: true });
    const m = await readManifestFile(dir);
    const tracks = await readAudioTracks(dir);
    const written: ExportFile[] = [];
    const record = async (name: string) => { written.push({ name, size: (await stat(path.join(outDir, name))).size }); };
    const resolveSrc = async (list: AudioTrack[]) => {
      const map = new Map<string, string>();
      for (const t of list) for (const c of t.clips) {
        const abs = await resolveAsset(dir, c.src);
        if (!abs) throw new Error(`Audio file not found: ${c.src}`);
        map.set(c.src, abs);
      }
      return (src: string) => map.get(src)!;
    };

    let n = 0;
    for (const item of plan) {
      if (item.kind === 'caption') {
        this.step(`Copying ${item.to}`, n++, total);
        const from = path.join(dir, item.from);
        if ((await lstat(from)).isSymbolicLink()) throw new Error(`${item.from} is a symlink.`);
        await copyFile(from, path.join(outDir, item.to));
        await record(item.to);
      } else if (item.kind === 'voice') {
        this.step(`Mixing ${item.to}`, n++, total);
        const list = tracks.tracks.filter((t) => t.id === `voice-${item.lang}`);
        const mix = buildAudioMix(list, m.fps, m.durationInFrames, await resolveSrc(list));
        if (!mix) continue;
        await this.ffmpeg(voiceArgs(mix, path.join(outDir, item.to), m.fps, m.durationInFrames), `mixing ${item.to}`);
        await record(item.to);
      }
    }
    if (opts.video) {
      let source = info.render?.file;
      if (needRender) {
        this.step('Rendering video', n++, total);
        source = await this.renderFinal();
      }
      if (!source || !/^renders\/[^/\\]+\.mp4$/.test(source)) throw new Error('The render did not produce a video in renders/.');
      this.step('Writing video.mp4', n++, total);
      const music = opts.includeAudio ? musicTracksOf(tracks) : [];
      const mix = buildAudioMix(music, m.fps, m.durationInFrames, await resolveSrc(music), 1);
      await this.ffmpeg(videoMuxArgs(path.join(dir, source), path.join(outDir, 'video.mp4'), mix, m.fps, m.durationInFrames), 'writing video.mp4');
      await record('video.mp4');
    }
    this.o.send({ type: 'export-done', dir: outRel, files: written });
  }
}
