import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { wav } from './ttsTestUtil';
import { defaultLocalVoice, generateCueVoice, getSettingsView, mp3Seconds, previewVoice, resetVoiceCache, synthesize, updateSettings, wavSeconds, type Exec } from './tts';

const SAY_LIST = 'Alex                en_US    # Most people recognize me by my voice.\nLesya               uk_UA    # Привіт\nEddy (English (US)) en_US    # Hello\n';
const fakeExec = (calls: string[][], seconds = 1.5): Exec => async (file, args) => {
  calls.push([file, ...args]);
  if (args[0] === '-v' && args[1] === '?') return { stdout: SAY_LIST };
  writeFileSync(args[args.indexOf('-o') >= 0 ? args.indexOf('-o') + 1 : args.indexOf('-w') + 1], wav(seconds));
  return { stdout: '' };
};

beforeEach(() => { process.env.STUDIO_CONFIG_DIR = mkdtempSync(path.join(tmpdir(), 'ttscfg-')); delete process.env.ELEVENLABS_API_KEY; resetVoiceCache(); });

describe('audio duration', () => {
  it('reads WAV and approximates MP3', () => {
    expect(wavSeconds(wav(2))).toBeCloseTo(2, 3);
    expect(wavSeconds(Buffer.from('nope'))).toBeNull();
    expect(mp3Seconds(Buffer.alloc(16000))).toBeCloseTo(1, 5);
    const id3 = Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x0a', 'latin1'), Buffer.alloc(10), Buffer.alloc(16000)]);
    expect(mp3Seconds(id3)).toBeCloseTo(1, 5);
  });
});

describe('local provider', () => {
  it('uses say with a -- guard and the language voice on macOS', async () => {
    const calls: string[][] = [];
    const s = await synthesize('-rm -rf; hi', 'uk', { provider: 'local' }, { exec: fakeExec(calls), platform: 'darwin' });
    expect(s.ext).toBe('wav'); expect(s.seconds).toBeCloseTo(1.5, 2);
    const say = calls.find((c) => c[0] === 'say' && c.includes('-o'))!;
    expect(say.slice(-2)).toEqual(['--', '-rm -rf; hi']);
    expect(say[say.indexOf('-v') + 1]).toBe('Lesya');
    expect(say).toContain('--data-format=LEI16@22050');
  });
  it('honours the configured voice and falls back to espeak-ng elsewhere', async () => {
    const calls: string[][] = [];
    await synthesize('hi', 'en', { provider: 'local', localVoice: 'Alex' }, { exec: fakeExec(calls), platform: 'darwin' });
    expect(calls[0][calls[0].indexOf('-v') + 1]).toBe('Alex');
    const c2: string[][] = [];
    await synthesize('hi', 'en-GB', { provider: 'local' }, { exec: fakeExec(c2), platform: 'linux' });
    expect(c2[0].slice(0, 1)).toEqual(['espeak-ng']);
    expect(c2[0][c2[0].indexOf('-v') + 1]).toBe('en');
  });
  it('picks the default voice by locale', async () => {
    expect(await defaultLocalVoice('uk', { exec: fakeExec([]), platform: 'darwin' })).toBe('Lesya');
    expect(await defaultLocalVoice('en', { exec: fakeExec([]), platform: 'darwin' })).toBe('Alex');
    expect(await defaultLocalVoice('de', { exec: fakeExec([]), platform: 'darwin' })).toBeUndefined();
  });
  it('rejects empty text', async () => {
    await expect(synthesize('  ', 'uk', { provider: 'local' }, { exec: fakeExec([]) })).rejects.toThrow(/no text/);
  });
});

describe('elevenlabs provider', () => {
  const settings = { provider: 'elevenlabs' as const, elevenVoiceId: 'abcdefghij' };
  it('posts to the API with the key header', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const f = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(Buffer.alloc(32000)); }) as unknown as typeof fetch;
    const s = await synthesize('Hello', 'en', settings, { fetch: f, apiKey: 'k-secret' });
    expect(s.ext).toBe('mp3'); expect(s.seconds).toBeCloseTo(2, 5);
    expect(seen!.url).toBe('https://api.elevenlabs.io/v1/text-to-speech/abcdefghij?output_format=mp3_44100_128');
    expect((seen!.init.headers as Record<string, string>)['xi-api-key']).toBe('k-secret');
    expect(JSON.parse(String(seen!.init.body))).toEqual({ text: 'Hello', model_id: 'eleven_multilingual_v2' });
  });
  it('reports the status without leaking the key', async () => {
    const f = (async () => new Response('bad', { status: 401 })) as unknown as typeof fetch;
    const err = await synthesize('Hello', 'en', settings, { fetch: f, apiKey: 'k-secret' }).catch((e) => e as Error) as Error;
    expect(err.message).toMatch(/401/); expect(err.message).not.toMatch(/k-secret/);
  });
  it('needs a key and a voice id', async () => {
    await expect(synthesize('Hi', 'en', settings, {})).rejects.toThrow(/API key/);
    await expect(synthesize('Hi', 'en', { provider: 'elevenlabs' }, { apiKey: 'k' })).rejects.toThrow(/voice id/);
  });
});

describe('settings', () => {
  it('stores 0600, masks the key and keeps it when omitted', async () => {
    const r = await updateSettings({ provider: 'elevenlabs', elevenVoiceId: 'abcdefghij', elevenApiKey: 'k-secret' });
    expect(r).toMatchObject({ ok: true, settings: { provider: 'elevenlabs', hasKey: true } });
    expect(JSON.stringify(await getSettingsView())).not.toMatch(/k-secret/);
    await updateSettings({ provider: 'local' });
    expect((await getSettingsView()).hasKey).toBe(true);
    const f = path.join(process.env.STUDIO_CONFIG_DIR!, 'tts.json');
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(readFileSync(f, 'utf8')).toContain('k-secret');
    await updateSettings({ provider: 'local', elevenApiKey: '' });
    expect((await getSettingsView()).hasKey).toBe(false);
  });
  it('lets the environment key win and validates input', async () => {
    process.env.ELEVENLABS_API_KEY = 'env';
    expect(await getSettingsView()).toMatchObject({ hasKey: true, keyFromEnv: true });
    expect((await updateSettings({ provider: 'x' })).ok).toBe(false);
    expect((await updateSettings({ provider: 'local', localVoice: '-evil' })).ok).toBe(false);
    expect((await updateSettings({ provider: 'elevenlabs', elevenVoiceId: '../x' })).ok).toBe(false);
  });
});

describe('generateCueVoice', () => {
  it('stores the file under audio/ without overwriting', async () => {
    const proj = mkdtempSync(path.join(tmpdir(), 'ttsp-'));
    const deps = { exec: fakeExec([]), platform: 'darwin' as const };
    const a = await generateCueVoice(proj, 'uk', 2, 'Hi', { provider: 'local' }, deps);
    const b = await generateCueVoice(proj, 'uk', 2, 'Hi', { provider: 'local' }, deps);
    expect(a.path).toBe('audio/voice-uk-2.wav'); expect(b.path).toBe('audio/voice-uk-2-2.wav');
    expect(a.seconds).toBeCloseTo(1.5, 2);
  });
});

describe('previewVoice', () => {
  it('synthesizes a sample with unsaved settings and writes nothing to settings', async () => {
    const calls: string[][] = [];
    const r = await previewVoice({ provider: 'local', localVoice: 'Alex', text: 'Hi there', lang: 'en' }, { exec: fakeExec(calls, 2), platform: 'darwin' });
    expect(r.ok && r.synth.ext).toBe('wav');
    expect(r.ok && r.synth.seconds).toBeCloseTo(2, 3);
    expect(calls.at(-1)).toContain('Alex');
    expect((await getSettingsView()).localVoice).toBeUndefined();
  });
  it('rejects bad input and passes an unsaved ElevenLabs key', async () => {
    expect((await previewVoice({ provider: 'local', text: '' })).ok).toBe(false);
    expect((await previewVoice({ provider: 'local', text: 'x'.repeat(301) })).ok).toBe(false);
    expect((await previewVoice({ provider: 'nope', text: 'hi' })).ok).toBe(false);
    let sentKey = '';
    const f = (async (_u: string, init: RequestInit) => { sentKey = (init.headers as Record<string, string>)['xi-api-key']; return new Response(Buffer.alloc(16000)); }) as unknown as typeof fetch;
    const r = await previewVoice({ provider: 'elevenlabs', elevenVoiceId: 'abcdefgh12', elevenApiKey: 'typed-key', text: 'hi' }, { fetch: f });
    expect(r.ok).toBe(true);
    expect(sentKey).toBe('typed-key');
  });
});
