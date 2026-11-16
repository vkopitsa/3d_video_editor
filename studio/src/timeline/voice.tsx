import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../session';
import { Dialog } from '../menu/dialogs';

type Settings = { provider: 'local' | 'elevenlabs'; localVoice?: string; elevenVoiceId?: string; elevenModel?: string; hasKey: boolean; keyFromEnv: boolean };
type LocalVoice = { name: string; locale: string };

const errorOf = async (r: Response, fallback: string) => ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `${fallback} (${r.status}).`;

/** Decodes an audio file in the browser to learn its duration in seconds. */
export async function audioFileSeconds(file: File): Promise<number> {
  const ctx = new AudioContext();
  try { return (await ctx.decodeAudioData(await file.arrayBuffer())).duration; }
  finally { void ctx.close(); }
}

/** Server-side voice generation and file import for caption cues; `reload` refreshes audio-tracks after a change. */
export function useVoiceActions(settle: () => Promise<void>, reload: () => Promise<void>, onError: (m: string | null) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async (label: string, fn: () => Promise<string | undefined>) => {
    if (busy) return;
    setBusy(label); onError(null);
    try {
      await settle();
      const note = await fn();
      await reload();
      if (note) onError(note);
    } catch (e) { onError(e instanceof Error ? e.message : String(e)); await reload(); }
    finally { setBusy(null); }
  }, [busy, settle, reload, onError]);

  const generate = (lang: string, cues: number[] | 'missing' | 'all', label: string) => run(label, async () => {
    const r = await api(`/api/captions/${encodeURIComponent(lang)}/voice`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cues }) });
    if (!r.ok) throw new Error(await errorOf(r, 'Voice generation failed'));
    const j = await r.json();
    return j.error ?? j.warning ?? (j.generated === 0 ? 'No captions needed voice.' : undefined);
  });
  const clear = (lang: string) => run('Clearing voice...', async () => {
    const r = await api(`/api/captions/${encodeURIComponent(lang)}/voice`, { method: 'DELETE' });
    if (!r.ok) throw new Error(await errorOf(r, 'Clearing the voice failed'));
    const j = await r.json();
    return j.warning ?? (j.removed === 0 ? 'There was no voice to clear.' : undefined);
  });
  const importFile = (lang: string, cue: number, file: File) => run('Importing audio...', async () => {
    let seconds: number;
    try { seconds = await audioFileSeconds(file); } catch { throw new Error(`Could not decode ${file.name} as audio.`); }
    const q = `cue=${cue}&seconds=${seconds}&name=${encodeURIComponent(file.name)}`;
    const r = await api(`/api/captions/${encodeURIComponent(lang)}/voice/import?${q}`, { method: 'POST', body: file });
    if (!r.ok) throw new Error(await errorOf(r, 'Import failed'));
    return (await r.json()).warning;
  });
  return { busy, generate, clear, importFile };
}

/** The voice row's extra header controls. */
export const VoiceActions: React.FC<{ lang: string; busy: string | null; onGenerate(cues: 'missing' | 'all', label: string): void; onClear(): void; onSettings(): void }> = ({ lang, busy, onGenerate, onClear, onSettings }) => (
  busy ? <span className="tl-voice-busy">{busy}</span> : (
    <>
      <button type="button" title="Generate missing: voice for captions that have none" onClick={() => onGenerate('missing', 'Generating missing voice...')}>Missing</button>
      <button type="button" title="Redo all: replace the voice of every caption (ElevenLabs uses paid credits)" onClick={() => { if (window.confirm('Regenerate the voice for every caption? Existing generated clips are replaced.')) onGenerate('all', 'Regenerating voice...'); }}>Redo all</button>
      <button type="button" title="Remove every voice clip of this language and delete the generated files" onClick={() => { if (window.confirm(`Clear the ${lang} caption voice? All its voice clips are removed and their generated audio files are deleted.`)) onClear(); }}>Clear</button>
      <button type="button" aria-label="Voice settings" title="Voice settings" onClick={onSettings}>⚙</button>
    </>
  )
);

const SAMPLE_TEXT: Record<string, string> = {
  uk: 'Привіт! Так звучатиме озвучення субтитрів.',
  en: 'Hello! This is how the caption voice-over will sound.',
};
const sampleFor = (lang: string) => SAMPLE_TEXT[lang.split('-')[0].toLowerCase()] ?? SAMPLE_TEXT.en;

export const VoiceSettingsDialog: React.FC<{ lang: string; onClose(): void }> = ({ lang, onClose }) => {
  const [s, setS] = useState<Settings | null>(null);
  const [voices, setVoices] = useState<LocalVoice[]>([]);
  const [platform, setPlatform] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sample, setSample] = useState(() => sampleFor(lang));
  const [playing, setPlaying] = useState<'loading' | 'playing' | null>(null);
  const audio = useRef<{ el: HTMLAudioElement; url: string } | null>(null);
  const stopSample = useCallback(() => {
    const a = audio.current;
    if (a) { a.el.pause(); URL.revokeObjectURL(a.url); audio.current = null; }
    setPlaying(null);
  }, []);
  useEffect(() => stopSample, [stopSample]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [a, b] = await Promise.all([api('/api/tts/settings'), api('/api/tts/voices')]);
        if (!a.ok) throw new Error(await errorOf(a, 'Could not load voice settings'));
        const settings = await a.json();
        const v = b.ok ? await b.json() : { voices: [], platform: '' };
        if (live) { setS(settings); setVoices(v.voices ?? []); setPlatform(v.platform ?? ''); }
      } catch (e) { if (live) setError(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { live = false; };
  }, []);

  const save = async (clearKey = false) => {
    if (!s) return;
    setBusy(true); setError(null);
    try {
      const body: Record<string, unknown> = { provider: s.provider, localVoice: s.localVoice, elevenVoiceId: s.elevenVoiceId, elevenModel: s.elevenModel };
      if (clearKey) body.elevenApiKey = ''; else if (key.trim()) body.elevenApiKey = key.trim();
      const r = await api('/api/tts/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(await errorOf(r, 'Could not save'));
      setS(await r.json()); setKey('');
      if (!clearKey) onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const patch = (p: Partial<Settings>) => setS((cur) => (cur ? { ...cur, ...p } : cur));

  // Plays the sample with the settings as shown (unsaved), including a key typed but not saved yet.
  const playSample = async () => {
    if (!s) return;
    stopSample();
    setPlaying('loading'); setError(null);
    try {
      const body: Record<string, unknown> = { provider: s.provider, localVoice: s.localVoice, elevenVoiceId: s.elevenVoiceId, elevenModel: s.elevenModel, text: sample, lang };
      if (key.trim()) body.elevenApiKey = key.trim();
      const r = await api('/api/tts/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(await errorOf(r, 'Could not synthesize the sample'));
      const blob = await r.blob();
      if (!mounted.current) return; // dialog closed while loading: don't play or leak an object URL
      const url = URL.createObjectURL(blob);
      const el = new Audio(url);
      audio.current = { el, url };
      el.onended = stopSample;
      await el.play();
      setPlaying('playing');
    } catch (e) { stopSample(); setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Dialog title="Voice settings" onClose={onClose} locked={busy}>
      {error && <div className="dialog-error" role="alert">{error}</div>}
      {!s ? <p className="muted">Loading...</p> : (
        <div className="dialog-form">
          <label>Provider
            <select value={s.provider} onChange={(e) => patch({ provider: e.target.value as Settings['provider'] })}>
              <option value="local">Local (free, on this computer)</option>
              <option value="elevenlabs">ElevenLabs (paid credits)</option>
            </select>
          </label>
          {s.provider === 'local' ? (
            <label>Voice
              {voices.length ? (
                <select value={s.localVoice ?? ''} onChange={(e) => patch({ localVoice: e.target.value || undefined })}>
                  <option value="">Automatic (by caption language)</option>
                  {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.locale})</option>)}
                </select>
              ) : (
                <input value={s.localVoice ?? ''} placeholder="Automatic" onChange={(e) => patch({ localVoice: e.target.value || undefined })} />
              )}
              <span className="muted">{platform === 'darwin' ? 'Uses the macOS "say" voices.' : 'Uses espeak-ng (install it first); the voice is an espeak voice name.'}</span>
            </label>
          ) : (
            <>
              <p className="muted">ElevenLabs bills your account for every generated caption. "Regenerate all" spends credits for each cue.</p>
              <label>Voice id
                <input value={s.elevenVoiceId ?? ''} placeholder="e.g. 21m00Tcm4TlvDq8ikWAM" onChange={(e) => patch({ elevenVoiceId: e.target.value.trim() || undefined })} />
              </label>
              <label>Model
                <input value={s.elevenModel ?? ''} placeholder="eleven_multilingual_v2" onChange={(e) => patch({ elevenModel: e.target.value.trim() || undefined })} />
              </label>
              <label>API key {s.keyFromEnv ? <span className="muted">(ELEVENLABS_API_KEY is set and is used instead)</span> : s.hasKey ? <span className="muted">(key set)</span> : null}
                <input type="password" autoComplete="off" value={key} placeholder={s.hasKey ? 'Enter a new key to replace it' : 'Paste your key'} onChange={(e) => setKey(e.target.value)} />
              </label>
              {s.hasKey && !s.keyFromEnv && <button type="button" disabled={busy} onClick={() => void save(true)}>Remove stored key</button>}
            </>
          )}
          <label>Sample text
            <input value={sample} maxLength={300} onChange={(e) => setSample(e.target.value)} />
            {s.provider === 'elevenlabs' && <span className="muted">Each sample spends ElevenLabs credits.</span>}
          </label>
          <div className="dialog-buttons">
            {playing === 'playing'
              ? <button type="button" onClick={stopSample}>■ Stop</button>
              : <button type="button" disabled={busy || playing === 'loading' || !sample.trim()} onClick={() => void playSample()}>{playing === 'loading' ? 'Generating...' : '▶ Play sample'}</button>}
            <span style={{ flex: 1 }} />
            <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className="on" disabled={busy} onClick={() => void save()}>Save</button>
          </div>
        </div>
      )}
    </Dialog>
  );
};
