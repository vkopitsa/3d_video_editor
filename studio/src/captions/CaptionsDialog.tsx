import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime, isLangCode, parseSrt, parseTime, toSrt } from '@studio/contract';
import { api } from '../session';
import { PROJECT_CHANGED, useManifest } from '../manifest';
import { usePlayer } from '../preview/usePlayer';
import { Dialog } from '../menu/dialogs';
import { showLeftTab } from '../left/LeftTabs';

/** Raised to put text in the chat input without sending it. */
export const CHAT_PREFILL = 'studio:chat-prefill';
export const prefillChat = (text: string) => { showLeftTab('chat'); window.dispatchEvent(new CustomEvent(CHAT_PREFILL, { detail: text })); };

type Info = { languages: string[]; active?: string; burnIn: boolean };
type Row = { start: string; end: string; text: string };
const JSON_HEADERS = { 'content-type': 'application/json' };

/** Rows -> SRT text, or an error naming the first bad row. */
export function rowsToSrt(rows: Row[]): { ok: true; srt: string } | { ok: false; error: string } {
  const cues = [];
  for (let i = 0; i < rows.length; i++) {
    const start = parseTime(rows[i].start), end = parseTime(rows[i].end);
    if (start === null || end === null) return { ok: false, error: `Cue ${i + 1}: use HH:MM:SS,mmm or seconds.` };
    if (end < start) return { ok: false, error: `Cue ${i + 1}: the end is before the start.` };
    cues.push({ start, end, text: rows[i].text.trim() });
  }
  return { ok: true, srt: toSrt(cues) };
}

export const CaptionsDialog: React.FC<{ onClose(): void }> = ({ onClose }) => {
  const player = usePlayer();
  const { fps } = useManifest();
  const fileInput = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [lang, setLang] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newLang, setNewLang] = useState('');
  const [copyFrom, setCopyFrom] = useState('');

  const call = useCallback(async (path: string, init?: RequestInit): Promise<{ ok: boolean; body: any }> => {
    setBusy(true); setError(null);
    try {
      const r = await api(path, init);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) setError(body.error ?? 'Request failed.');
      return { ok: r.ok, body };
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return { ok: false, body: {} }; }
    finally { setBusy(false); }
  }, []);

  const loadLang = useCallback(async (l: string | null) => {
    setLang(l); setDirty(false);
    if (!l) { setRows([]); return; }
    try {
      const r = await api(`/api/captions/${l}`);
      const cues = r.ok ? parseSrt(await r.text()) : [];
      setRows(cues.map((c) => ({ start: formatTime(c.start), end: formatTime(c.end), text: c.text })));
    } catch { setRows([]); }
  }, []);

  const reload = useCallback(async (select?: string | null) => {
    const { ok, body } = await call('/api/captions');
    if (!ok) return;
    const i = body as Info;
    setInfo(i);
    await loadLang(select !== undefined ? select : i.active ?? i.languages[0] ?? null);
  }, [call, loadLang]);
  useEffect(() => { void reload(); }, [reload]);

  const changed = () => window.dispatchEvent(new Event(PROJECT_CHANGED));
  const guard = () => !dirty || window.confirm('Discard unsaved caption edits?');
  const put = async (body: object, l: string) => {
    const r = await call(`/api/captions/${l}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(body) });
    if (r.ok) { changed(); await reload(l); }
  };
  const save = async () => {
    if (!lang) return;
    const r = rowsToSrt(rows);
    if (!r.ok) { setError(r.error); return; }
    await put({ srt: r.srt }, lang);
  };
  const settings = async (s: object) => { const r = await call('/api/captions/settings', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(s) }); if (r.ok) { changed(); setInfo((i) => (i ? { ...i, ...(r.body as Info) } : i)); } };
  const add = async () => {
    if (!guard()) return;
    const r = await call('/api/captions', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ lang: newLang, ...(copyFrom ? { copyFrom } : {}) }) });
    if (r.ok) { setNewLang(''); changed(); await reload(newLang); }
  };
  const remove = async () => {
    if (!lang || !window.confirm(`Delete the "${lang}" captions? This commits the deletion.`)) return;
    const r = await call(`/api/captions/${lang}`, { method: 'DELETE' });
    if (r.ok) { changed(); await reload(null); }
  };
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    const l = lang ?? (isLangCode(newLang) ? newLang : null);
    if (!l) { setError('Pick a language or enter a new language code first.'); return; }
    if (lang && !window.confirm(`Replace the "${l}" captions with ${f.name}?`)) return;
    await put({ text: await f.text(), format: /\.vtt$/i.test(f.name) ? 'vtt' : 'srt' }, l);
  };
  const setRow = (i: number, patch: Partial<Row>) => { setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x))); setDirty(true); };
  const addCue = () => {
    const last = rows.length ? parseTime(rows[rows.length - 1].end) ?? 0 : 0;
    const start = rows.length && player.time < last ? last : player.time;
    setRows((r) => [...r, { start: formatTime(start), end: formatTime(start + 3), text: '' }]); setDirty(true);
  };
  const ask = () => {
    const to = isLangCode(newLang) ? newLang : null;
    const from = info?.active ?? info?.languages[0];
    prefillChat(to && from ? `Translate the captions from ${from} to ${to}. Keep the same timings.` : 'Create captions for the video. Keep each cue short and in sync with the narration.');
    onClose();
  };
  const dl = (f: 'srt' | 'vtt') => lang && (
    <button disabled={busy} onClick={async () => {
      const r = await api(`/api/captions/${lang}?format=${f}&download=1`);
      if (!r.ok) { setError('Could not export.'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await r.blob()); a.download = `${lang}.${f}`; a.click(); URL.revokeObjectURL(a.href);
    }}>Export {f.toUpperCase()}</button>
  );
  const langs = info?.languages ?? [];
  const newErr = newLang && !isLangCode(newLang) ? 'Use a code like en, uk or pt-BR.' : newLang && langs.includes(newLang) ? 'Already exists.' : null;

  return (
    <Dialog title="Captions" onClose={() => { if (guard()) onClose(); }} locked={busy} className="captions-dialog">
      <div className="dialog-form">
        <div className="cap-bar">
          <label>Language
            <select value={lang ?? ''} disabled={busy || !langs.length} onChange={(e) => { if (guard()) void loadLang(e.target.value); }}>
              {!langs.length && <option value="">none yet</option>}
              {langs.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label>Active (timeline, burn-in)
            <select value={info?.active ?? ''} disabled={busy || !langs.length} onChange={(e) => void settings({ active: e.target.value })}>
              {langs.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label className="cap-check"><span><input type="checkbox" checked={!!info?.burnIn} disabled={busy || !langs.length} onChange={(e) => void settings({ burnIn: e.target.checked })} /> Burn into video</span></label>
          <button disabled={busy || !lang} onClick={() => void remove()}>Remove</button>
        </div>
        <div className="cap-bar">
          <label>New language<input value={newLang} aria-invalid={!!newErr} placeholder="en" onChange={(e) => setNewLang(e.target.value)} /></label>
          <label>Copy timings from
            <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">empty</option>
              {langs.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <button disabled={busy || !newLang || !!newErr} onClick={() => void add()}>Add language</button>
        </div>
        {newErr && <div className="dialog-hint bad">{newErr}</div>}
        <div className="cap-table" role="table" aria-label="Cues">
          {rows.map((r, i) => (
            <div className="cap-row" key={i} role="row">
              <input value={r.start} aria-label="Start" aria-invalid={parseTime(r.start) === null} onChange={(e) => setRow(i, { start: e.target.value })} />
              <input value={r.end} aria-label="End" aria-invalid={parseTime(r.end) === null} onChange={(e) => setRow(i, { end: e.target.value })} />
              <textarea value={r.text} aria-label="Text" rows={2} onChange={(e) => setRow(i, { text: e.target.value })} />
              <button title="Jump to start" onClick={() => { const t = parseTime(r.start); if (t !== null) player.seek(Math.round(t * fps)); }}>Jump</button>
              <button title="Delete cue" onClick={() => { setRows((x) => x.filter((_, j) => j !== i)); setDirty(true); }}>Delete</button>
            </div>
          ))}
          {lang && !rows.length && <div className="dialog-hint">No cues yet.</div>}
        </div>
        {error && <div className="dialog-error">{error}</div>}
        <div className="cap-bar">
          <button disabled={busy || !lang} onClick={addCue}>Add cue</button>
          <button disabled={busy} onClick={() => fileInput.current?.click()}>Import SRT/VTT</button>
          <input ref={fileInput} type="file" accept=".srt,.vtt" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
          {dl('srt')}{dl('vtt')}
          <button disabled={busy} onClick={ask}>Ask chat</button>
        </div>
        <div className="dialog-buttons">
          <button onClick={() => { if (guard()) onClose(); }}>Close</button>
          <button className="on" disabled={busy || !lang || !dirty} onClick={() => void save()}>Save</button>
        </div>
      </div>
    </Dialog>
  );
};
