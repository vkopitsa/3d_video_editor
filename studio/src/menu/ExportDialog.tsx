import React, { useEffect, useState } from 'react';
import { api, studioToken, WS_UNAUTHORIZED } from '../session';
import { Dialog } from './dialogs';

type Info = { captionLangs: string[]; voiceLangs: string[]; render: { file: string; stale: boolean } | null; hasMusic: boolean };
type Prog = { running: boolean; step: string; stepIndex: number; steps: number };
type Done = { dir: string; files: { name: string; size: number }[] };

const mb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** File > Export…: captions, caption voice and the video, written to projects/<name>/exports/<stamp>/. */
export const ExportDialog: React.FC<{ projectPath: string; onClose(): void }> = ({ projectPath, onClose }) => {
  const [info, setInfo] = useState<Info | null>(null);
  const [captions, setCaptions] = useState(true);
  const [voice, setVoice] = useState(true);
  const [video, setVideo] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [rerender, setRerender] = useState(false);
  const [prog, setProg] = useState<Prog | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const running = !!prog?.running;

  useEffect(() => {
    void api('/api/export/info').then((r) => r.json()).then(setInfo, (e) => setError(String(e)));
  }, []);

  useEffect(() => {
    let closed = false;
    const ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(studioToken())}`);
    ws.onclose = (ev) => { if (!closed && ev.code !== WS_UNAUTHORIZED) setError((e) => e ?? 'Lost the connection to Studio.'); };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.type === 'export-state') setProg({ running: m.running, step: m.step, stepIndex: m.stepIndex, steps: m.steps });
      else if (m.type === 'export-done') setDone({ dir: m.dir, files: m.files });
      else if (m.type === 'export-failed') setError(m.reason);
      else if (m.type === 'export-cancelled') setError('Export cancelled.');
    };
    return () => { closed = true; ws.close(); };
  }, []);

  const hasVoice = !!info && info.voiceLangs.length > 0;
  const needsRender = !!info && (rerender || !info.render || info.render.stale);
  const nothing = !(captions && !!info?.captionLangs.length) && !(voice && hasVoice) && !video;

  const start = async () => {
    setError(null); setDone(null); setStarted(true);
    const r = await api('/api/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ captions, voice: voice && hasVoice, video, includeAudio, rerender }) });
    if (!r.ok) { setStarted(false); setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not start the export.'); }
  };
  const cancel = () => { /* handled over the shared ws by the server on cancel-render */
    const ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(studioToken())}`);
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'cancel-render' })); setTimeout(() => ws.close(), 200); };
  };

  return (
    <Dialog title="Export" onClose={onClose} locked={running}>
      <div className="dialog-form">
        {!info && !error && <div className="muted">Loading…</div>}
        {info && !started && (
          <>
            <label className="check"><input type="checkbox" checked={captions} disabled={!info.captionLangs.length} onChange={(e) => setCaptions(e.target.checked)} /> Captions files ({info.captionLangs.length ? info.captionLangs.join(', ') : 'none'})</label>
            {hasVoice && <label className="check"><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> Caption voice files ({info.voiceLangs.join(', ')})</label>}
            <label className="check"><input type="checkbox" checked={video} onChange={(e) => setVideo(e.target.checked)} /> Video</label>
            <label className="check sub"><input type="checkbox" checked={includeAudio} disabled={!video} onChange={(e) => setIncludeAudio(e.target.checked)} /> Include audio in video <span className="muted">(music and effects, not the caption voice{info.hasMusic ? '' : '; none on the timeline'})</span></label>
            <label className="check sub"><input type="checkbox" checked={rerender} disabled={!video} onChange={(e) => setRerender(e.target.checked)} /> Re-render first</label>
            {video && <div className="dialog-hint">{needsRender ? (info.render ? (rerender ? 'The video will be rendered again (the GPU is busy for about 13 minutes).' : 'The last render is out of date, so the video will be rendered first (about 13 minutes).') : 'There is no render yet, so the video will be rendered first (about 13 minutes).') : `Using the up-to-date render ${info.render?.file}.`}</div>}
            <div className="dialog-hint">Saved to <code>{projectPath}/exports/&lt;date-time&gt;/</code></div>
          </>
        )}
        {started && !done && !error && (
          <div className="working"><span className="spinner" /> {prog?.step || 'Starting…'}{prog && prog.steps > 1 ? ` (step ${Math.min(prog.stepIndex + 1, prog.steps)} of ${prog.steps})` : ''}</div>
        )}
        {done && (
          <div>
            <div>Exported to <code>{projectPath}/{done.dir}/</code></div>
            <ul>{done.files.map((f) => <li key={f.name}>{f.name} <span className="muted">{mb(f.size)}</span></li>)}</ul>
          </div>
        )}
        {error && <div className="dialog-error" role="alert">{error}</div>}
        <div className="dialog-buttons">
          {running ? <button type="button" onClick={cancel}>Cancel export</button>
            : <>
              <button type="button" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
              {!done && <button type="button" className="on" disabled={!info || nothing || started && !error} onClick={start}>Export</button>}
            </>}
        </div>
      </div>
    </Dialog>
  );
};
