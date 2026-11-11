import { lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isLangCode, parseSrt, parseVtt, toSrt, toVtt, type Cue } from '@studio/contract/src/captions';
import { validateManifest, type StudioManifest } from '@studio/contract/src/manifest';

export type CaptionsInfo = { languages: string[]; active?: string; burnIn: boolean };
type Fail = { ok: false; error: string; status?: 404 };
export type Result<T = object> = ({ ok: true } & T) | Fail;

const fail = (error: string, status?: 404): Fail => ({ ok: false, error, ...(status ? { status } : {}) });
const dirOf = (projectDir: string) => path.join(projectDir, 'public', 'captions');
const fileOf = (projectDir: string, lang: string) => path.join(dirOf(projectDir), `${lang}.srt`);
export const MAX_CAPTION_BYTES = 1024 * 1024;

/** Refuses symlinked caption folders/files so a language code can never reach outside <project>/public/captions. */
async function safe(projectDir: string, lang: string): Promise<string | null> {
  for (const p of [path.join(projectDir, 'public'), dirOf(projectDir), fileOf(projectDir, lang)]) {
    try { if ((await lstat(p)).isSymbolicLink()) return `${path.relative(projectDir, p)} is a symlink.`; } catch { /* missing is fine */ }
  }
  return null;
}

async function readRaw(projectDir: string): Promise<{ raw: string; m: StudioManifest } | Fail> {
  try { const raw = await readFile(path.join(projectDir, 'studio.json'), 'utf8'); return { raw, m: JSON.parse(raw) }; }
  catch (e) { return fail(`studio.json is unreadable: ${e instanceof Error ? e.message : e}`); }
}

const infoOf = (m: StudioManifest): CaptionsInfo => ({
  languages: m.captions?.languages ?? [], ...(m.captions?.active ? { active: m.captions.active } : {}), burnIn: !!m.captions?.burnIn,
});

/** Applies `fn` to the manifest's captions config and saves studio.json (other fields untouched). */
async function updateConfig(projectDir: string, fn: (c: CaptionsInfo) => CaptionsInfo | string): Promise<Result<{ info: CaptionsInfo }>> {
  const r = await readRaw(projectDir);
  if ('ok' in r) return r;
  const next = fn(infoOf(r.m));
  if (typeof next === 'string') return fail(next);
  const { active, ...rest } = next;
  const captions = { ...rest, ...(active ? { active } : {}) };
  const m = { ...r.m, captions };
  const errors = validateManifest(m);
  if (errors.length) return fail(`studio.json would be invalid: ${errors.join('; ')}`);
  await writeFile(path.join(projectDir, 'studio.json'), JSON.stringify(m, null, 2) + (r.raw.endsWith('\n') ? '\n' : ''));
  return { ok: true, info: next };
}

export async function getCaptions(projectDir: string): Promise<Result<{ info: CaptionsInfo }>> {
  const r = await readRaw(projectDir);
  return 'ok' in r ? r : { ok: true, info: infoOf(r.m) };
}

export async function readCaption(projectDir: string, lang: string, format: 'srt' | 'vtt' = 'srt'): Promise<Result<{ text: string }>> {
  if (!isLangCode(lang)) return fail('Invalid language code.');
  const bad = await safe(projectDir, lang);
  if (bad) return fail(bad);
  let text: string;
  try { text = await readFile(fileOf(projectDir, lang), 'utf8'); } catch { return fail(`No captions for "${lang}".`, 404); }
  return { ok: true, text: format === 'vtt' ? toVtt(parseSrt(text)) : text };
}

/** Parses, validates and normalizes cues from SRT/VTT text; an empty string is an empty track. */
export function parseCues(text: string, format: 'srt' | 'vtt'): Result<{ cues: Cue[] }> {
  if (Buffer.byteLength(text) > MAX_CAPTION_BYTES) return fail('Captions are too large (1 MB max).');
  const cues = (format === 'vtt' ? parseVtt(text) : parseSrt(text)).filter((c) => c.text !== '' || c.end > c.start);
  if (text.trim() !== '' && cues.length === 0) return fail(`No cues found: is this a valid ${format.toUpperCase()} file?`);
  for (const c of cues) {
    if (!Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start < 0 || c.end < c.start) return fail(`Invalid cue time near "${c.text.slice(0, 30)}".`);
  }
  return { ok: true, cues: [...cues].sort((a, b) => a.start - b.start) };
}

/** Writes (creating when needed) <lang>.srt from SRT or VTT text, normalized, and registers the language. */
export async function writeCaption(projectDir: string, lang: string, text: string, format: 'srt' | 'vtt' = 'srt'): Promise<Result<{ files: string[]; info: CaptionsInfo }>> {
  if (!isLangCode(lang)) return fail('Invalid language code.');
  if (typeof text !== 'string') return fail('Missing caption text.');
  const parsed = parseCues(text, format);
  if (!parsed.ok) return parsed;
  const bad = await safe(projectDir, lang);
  if (bad) return fail(bad);
  const cfg = await updateConfig(projectDir, (c) => ({
    ...c, languages: c.languages.includes(lang) ? c.languages : [...c.languages, lang], active: c.active ?? lang,
  }));
  if (!cfg.ok) return cfg;
  await mkdir(dirOf(projectDir), { recursive: true });
  await writeFile(fileOf(projectDir, lang), toSrt(parsed.cues));
  return { ok: true, files: [path.join(projectDir, 'studio.json'), fileOf(projectDir, lang)], info: cfg.info };
}

/** Adds an empty language, or one that copies another language's cues (timings included) as a translation starting point. */
export async function addLanguage(projectDir: string, lang: string, copyFrom?: string): Promise<Result<{ files: string[]; info: CaptionsInfo }>> {
  if (!isLangCode(lang)) return fail('Invalid language code.');
  const cur = await getCaptions(projectDir);
  if (!cur.ok) return cur;
  if (cur.info.languages.includes(lang)) return fail(`"${lang}" already exists.`);
  let text = '';
  if (copyFrom) {
    const src = await readCaption(projectDir, copyFrom);
    if (!src.ok) return src;
    text = src.text;
  }
  return writeCaption(projectDir, lang, text);
}

export async function removeLanguage(projectDir: string, lang: string): Promise<Result<{ files: string[]; info: CaptionsInfo }>> {
  if (!isLangCode(lang)) return fail('Invalid language code.');
  const bad = await safe(projectDir, lang);
  if (bad) return fail(bad);
  const cfg = await updateConfig(projectDir, (c) => {
    if (!c.languages.includes(lang)) return `No captions for "${lang}".`;
    const languages = c.languages.filter((l) => l !== lang);
    return { ...c, languages, active: c.active === lang ? languages[0] : c.active, burnIn: languages.length ? c.burnIn : false };
  });
  if (!cfg.ok) return cfg;
  await unlink(fileOf(projectDir, lang)).catch(() => {});
  return { ok: true, files: [path.join(projectDir, 'studio.json'), fileOf(projectDir, lang)], info: cfg.info };
}

export async function setCaptionSettings(projectDir: string, s: { active?: unknown; burnIn?: unknown }): Promise<Result<{ files: string[]; info: CaptionsInfo }>> {
  const cfg = await updateConfig(projectDir, (c) => {
    if (s.active !== undefined && (typeof s.active !== 'string' || !c.languages.includes(s.active))) return 'Unknown active language.';
    if (s.burnIn !== undefined && typeof s.burnIn !== 'boolean') return 'burnIn must be true or false.';
    return { ...c, ...(s.active !== undefined ? { active: s.active as string } : {}), ...(s.burnIn !== undefined ? { burnIn: s.burnIn as boolean } : {}) };
  });
  return cfg.ok ? { ok: true, files: [path.join(projectDir, 'studio.json')], info: cfg.info } : cfg;
}
