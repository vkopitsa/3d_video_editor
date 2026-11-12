import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { addAsset } from './assets';
import { configBase } from './mcp';

/**
 * Text-to-speech for caption voice-overs. `local` (default) uses macOS `say` (or `espeak-ng` elsewhere);
 * `elevenlabs` calls the paid ElevenLabs API. Settings live per user in `<configBase>/tts.json` (0600), outside any project.
 * Text is only ever passed as an argv element (no shell) after a `--` guard, or as a JSON body.
 */
export type TtsProvider = 'local' | 'elevenlabs';
export type TtsSettings = { provider: TtsProvider; localVoice?: string; elevenVoiceId?: string; elevenModel?: string };
type Stored = TtsSettings & { elevenApiKey?: string };
export type TtsSettingsView = TtsSettings & { hasKey: boolean; keyFromEnv: boolean };
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const DEFAULT_ELEVEN_MODEL = 'eleven_multilingual_v2';
export const MAX_TTS_TEXT = 5000;
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const ttsFile = () => path.join(configBase(), 'tts.json');

export type Exec = (file: string, args: string[]) => Promise<{ stdout: string }>;
export const realExec: Exec = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) =>
    err ? reject(new Error(String(stderr || err.message).trim().split('\n').slice(-3).join('\n'))) : resolve({ stdout: String(stdout) }));
});
export type TtsDeps = { exec?: Exec; fetch?: typeof fetch; platform?: NodeJS.Platform; apiKey?: string };

async function readStored(): Promise<Stored> {
  try {
    const j = JSON.parse(await readFile(ttsFile(), 'utf8'));
    return { provider: j?.provider === 'elevenlabs' ? 'elevenlabs' : 'local', localVoice: j?.localVoice, elevenVoiceId: j?.elevenVoiceId, elevenModel: j?.elevenModel, elevenApiKey: typeof j?.elevenApiKey === 'string' ? j.elevenApiKey : undefined };
  } catch { return { provider: 'local' }; }
}

async function writeStored(s: Stored): Promise<void> {
  const f = ttsFile();
  await mkdir(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = `${f}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
  await rename(tmp, f);
}

const viewOf = (s: Stored): TtsSettingsView => ({
  provider: s.provider, localVoice: s.localVoice, elevenVoiceId: s.elevenVoiceId, elevenModel: s.elevenModel,
  hasKey: !!(process.env.ELEVENLABS_API_KEY || s.elevenApiKey), keyFromEnv: !!process.env.ELEVENLABS_API_KEY,
});

/** Settings for the client; the key itself is never returned. */
export async function getSettingsView(): Promise<TtsSettingsView> { return viewOf(await readStored()); }
export async function getSettings(): Promise<TtsSettings> { const { elevenApiKey: _k, ...s } = await readStored(); return s; }
export async function getApiKey(): Promise<string | undefined> { return process.env.ELEVENLABS_API_KEY || (await readStored()).elevenApiKey || undefined; }

const optStr = (v: unknown, re: RegExp, what: string): Result<{ v: string | undefined }> => {
  if (v === undefined || v === null || v === '') return { ok: true, v: undefined };
  return typeof v === 'string' && re.test(v) ? { ok: true, v } : fail(`Invalid ${what}.`);
};

/** Validates and stores settings; `elevenApiKey` undefined keeps the stored key, '' removes it. */
function parseSettings(b: Record<string, unknown>): Result<{ settings: TtsSettings }> {
  if (b.provider !== 'local' && b.provider !== 'elevenlabs') return fail('The provider must be local or elevenlabs.');
  const lv = optStr(b.localVoice, /^[^\s\-\0-\x1f][^\0-\x1f]{0,99}$/, 'local voice');
  if (!lv.ok) return lv;
  const vid = optStr(b.elevenVoiceId, /^[A-Za-z0-9]{8,40}$/, 'ElevenLabs voice id');
  if (!vid.ok) return vid;
  const model = optStr(b.elevenModel, /^[a-z0-9_.-]{1,60}$/, 'ElevenLabs model');
  if (!model.ok) return model;
  return { ok: true, settings: { provider: b.provider, localVoice: lv.v, elevenVoiceId: vid.v, elevenModel: model.v } };
}

const validKey = (k: unknown): k is string => typeof k === 'string' && k.length <= 500 && !/[\s\0]/.test(k);

export async function updateSettings(raw: unknown): Promise<Result<{ settings: TtsSettingsView }>> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const p = parseSettings(b);
  if (!p.ok) return p;
  const lv = { v: p.settings.localVoice }, vid = { v: p.settings.elevenVoiceId }, model = { v: p.settings.elevenModel };
  const old = await readStored();
  let key = old.elevenApiKey;
  if (b.elevenApiKey !== undefined) {
    if (!validKey(b.elevenApiKey)) return fail('Invalid API key.');
    key = b.elevenApiKey || undefined;
  }
  const next: Stored = { provider: p.settings.provider, localVoice: lv.v, elevenVoiceId: vid.v, elevenModel: model.v, elevenApiKey: key };
  await writeStored(next);
  return { ok: true, settings: viewOf(next) };
}

export type LocalVoice = { name: string; locale: string };
let voiceCache: LocalVoice[] | null = null;
export const resetVoiceCache = () => { voiceCache = null; };

/** macOS voices from `say -v '?'` (cached). Empty elsewhere. */
export async function listLocalVoices(deps: TtsDeps = {}): Promise<LocalVoice[]> {
  if ((deps.platform ?? process.platform) !== 'darwin') return [];
  if (voiceCache && !deps.exec) return voiceCache;
  const exec = deps.exec ?? realExec;
  let out = '';
  try { out = (await exec('say', ['-v', '?'])).stdout; } catch { return []; }
  const voices: LocalVoice[] = [];
  for (const line of out.split('\n')) {
    const m = /^(.+?)\s+([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line);
    if (m) voices.push({ name: m[1].trim(), locale: m[2].replace('-', '_') });
  }
  if (!deps.exec) voiceCache = voices;
  return voices;
}

/** The voice for `lang` on macOS: a voice whose locale starts with the language (Lesya for "uk"), else undefined (system default). */
export async function defaultLocalVoice(lang: string, deps: TtsDeps = {}): Promise<string | undefined> {
  const base = lang.split('-')[0].toLowerCase();
  const voices = await listLocalVoices(deps);
  return (voices.find((v) => v.locale.toLowerCase().startsWith(`${base}_`) && !/\(/.test(v.name)) ?? voices.find((v) => v.locale.toLowerCase().startsWith(`${base}_`)))?.name;
}

/** Duration of a PCM/RIFF WAV in seconds; null if the header is unusable. */
export function wavSeconds(buf: Buffer): number | null {
  if (buf.length < 44 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  let byteRate = 0;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('latin1', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ' && p + 20 <= buf.length) byteRate = buf.readUInt32LE(p + 16);
    if (id === 'data') {
      const bytes = Math.min(size, buf.length - (p + 8)); // streamed WAVs may carry a bogus size
      return byteRate > 0 ? bytes / byteRate : null;
    }
    p += 8 + size + (size % 2);
  }
  return null;
}

/** Duration of a CBR 128 kbps MP3 (the ElevenLabs output format), approximated from its size minus any ID3v2 tag. */
export function mp3Seconds(buf: Buffer): number {
  let start = 0;
  if (buf.length >= 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    start = 10 + ((buf[6] & 0x7f) << 21 | (buf[7] & 0x7f) << 14 | (buf[8] & 0x7f) << 7 | (buf[9] & 0x7f));
  }
  return Math.max(0, buf.length - start) * 8 / 128000;
}

export type Synth = { data: Buffer; ext: 'wav' | 'mp3'; seconds: number };

async function synthLocal(text: string, lang: string, s: TtsSettings, deps: TtsDeps): Promise<Synth> {
  const exec = deps.exec ?? realExec;
  const mac = (deps.platform ?? process.platform) === 'darwin';
  const dir = await mkdtemp(path.join(os.tmpdir(), 'studio-tts-'));
  const out = path.join(dir, 'out.wav');
  try {
    if (mac) {
      const voice = s.localVoice || await defaultLocalVoice(lang, deps);
      await exec('say', ['-o', out, '--data-format=LEI16@22050', ...(voice ? ['-v', voice] : []), '--', text]);
    } else {
      await exec('espeak-ng', ['-w', out, '-v', s.localVoice || lang.split('-')[0].toLowerCase(), '--', text]);
    }
    const data = await readFile(out);
    const seconds = wavSeconds(data);
    if (seconds === null || seconds <= 0) throw new Error('The speech engine produced no audio.');
    return { data, ext: 'wav', seconds };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? `The local speech engine (${mac ? 'say' : 'espeak-ng'}) is not installed.` : `Local speech failed: ${msg}`);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function synthEleven(text: string, s: TtsSettings, deps: TtsDeps): Promise<Synth> {
  const key = deps.apiKey ?? await getApiKey();
  if (!key) throw new Error('No ElevenLabs API key: set ELEVENLABS_API_KEY or enter it in Voice settings.');
  if (!s.elevenVoiceId) throw new Error('Set an ElevenLabs voice id in Voice settings.');
  const f = deps.fetch ?? fetch;
  let r: Response;
  try {
    r = await f(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(s.elevenVoiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: s.elevenModel || DEFAULT_ELEVEN_MODEL }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new Error(`ElevenLabs request failed: ${e instanceof Error && e.name === 'TimeoutError' ? 'timed out after 60 s' : 'network error'}.`);
  }
  if (!r.ok) throw new Error(`ElevenLabs returned HTTP ${r.status}${r.status === 401 ? ' (check the API key)' : ''}.`);
  const data = Buffer.from(await r.arrayBuffer());
  if (!data.length) throw new Error('ElevenLabs returned no audio.');
  return { data, ext: 'mp3', seconds: mp3Seconds(data) };
}

export function synthesize(text: string, lang: string, settings: TtsSettings, deps: TtsDeps = {}): Promise<Synth> {
  const t = text.trim();
  if (!t) return Promise.reject(new Error('This caption cue has no text.'));
  if (t.length > MAX_TTS_TEXT) return Promise.reject(new Error(`The caption text is longer than ${MAX_TTS_TEXT} characters.`));
  return settings.provider === 'elevenlabs' ? synthEleven(t, settings, deps) : synthLocal(t, lang, settings, deps);
}

/** Synthesizes one cue and stores it as `audio/voice-<lang>-<cueIndex>[-n].<wav|mp3>` (never overwrites). */
export async function generateCueVoice(projectDir: string, lang: string, cueIndex: number, text: string, settings: TtsSettings, deps: TtsDeps = {}): Promise<{ path: string; seconds: number }> {
  const s = await synthesize(text, lang, settings, deps);
  const r = await addAsset(projectDir, `voice-${lang}-${cueIndex}.${s.ext}`, Readable.from([s.data]));
  if (!r.ok) throw new Error(r.error);
  return { path: r.path, seconds: s.seconds };
}

export const MAX_PREVIEW_TEXT = 300;

/** Synthesizes a short sample with unsaved settings (and an optional unsaved key); nothing is written to the project. */
export async function previewVoice(raw: unknown, deps: TtsDeps = {}): Promise<Result<{ synth: Synth }>> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const p = parseSettings(b);
  if (!p.ok) return p;
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text || text.length > MAX_PREVIEW_TEXT) return fail(`The sample text must be 1-${MAX_PREVIEW_TEXT} characters.`);
  const lang = typeof b.lang === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(b.lang) ? b.lang : 'en';
  if (b.elevenApiKey !== undefined && b.elevenApiKey !== '' && !validKey(b.elevenApiKey)) return fail('Invalid API key.');
  const apiKey = typeof b.elevenApiKey === 'string' && b.elevenApiKey ? b.elevenApiKey : deps.apiKey;
  try { return { ok: true, synth: await synthesize(text, lang, p.settings, { ...deps, apiKey }) }; }
  catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
}
