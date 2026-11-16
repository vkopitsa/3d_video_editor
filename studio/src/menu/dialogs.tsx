import React, { useEffect, useRef, useState } from 'react';
import { api } from '../session';
import { parseFrameRange, projectNameError } from './menuModel';
import { FORMAT_PRESETS, formatOf, validateSize, validateCamera, CAMERA_LIMITS, type CameraSettings } from '@studio/contract';
import { PROJECT_CHANGED, useManifest } from '../manifest';
import type { Result } from '../projects/useProject';

/** Modal frame: Escape or a click on the backdrop closes it unless `locked` (e.g. while a project is created). */
export const Dialog: React.FC<{ title: string; onClose(): void; locked?: boolean; children: React.ReactNode; className?: string }> = ({ title, onClose, locked, children, className }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !locked) { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, onClose]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>('input, button.on, button');
    first?.focus();
  }, []);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !locked) onClose(); }}>
      <div className={`dialog ${className ?? ''}`} role="dialog" aria-modal="true" aria-label={title} ref={box}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
};

export const NewProjectDialog: React.FC<{ existing: string[]; onCreate(name: string, title: string): Promise<Result>; onClose(): void }> = ({ existing, onCreate, onClose }) => {
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [touched, setTouched] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = projectNameError(name, existing);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid || creating) return;
    setCreating(true);
    setError(null);
    const r = await onCreate(name, title.trim());
    setCreating(false);
    if (r.ok) onClose(); else setError(r.error);
  };
  return (
    <Dialog title="New project" onClose={onClose} locked={creating}>
      <form className="dialog-form" onSubmit={submit}>
        <label>
          Folder name
          <div className="dialog-path"><span className="muted">projects/</span>
            <input value={name} autoFocus disabled={creating} aria-invalid={touched && !!invalid} placeholder="my-video"
              onChange={(e) => { setName(e.target.value); setTouched(true); }} />
          </div>
        </label>
        <div className={`dialog-hint ${touched && invalid ? 'bad' : ''}`}>
          {touched && invalid ? invalid : 'Lowercase letters, digits and dashes; 2–40 characters.'}
        </div>
        <label>
          <span>Title <span className="muted">(optional)</span></span>
          <input value={title} disabled={creating} placeholder={name || 'My video'} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="muted">An empty scene with a camera and a light: 1920×1080, 30 fps, 10 s.</div>
        {creating && <div className="working"><span className="spinner" /> Creating projects/{name} and installing packages. This can take a minute…</div>}
        {error && <div className="dialog-error" role="alert">{error}</div>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose} disabled={creating}>Cancel</button>
          <button type="submit" className="on" disabled={creating || (touched && !!invalid)}>Create</button>
        </div>
      </form>
    </Dialog>
  );
};

export const RenderRangeDialog: React.FC<{ durationInFrames: number; onRender(frames: string): void; onClose(): void }> = ({ durationInFrames, onRender, onClose }) => {
  const [text, setText] = useState(`0-${durationInFrames - 1}`);
  const r = parseFrameRange(text, durationInFrames);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!r.ok) return;
    onRender(r.frames);
    onClose();
  };
  return (
    <Dialog title="Render range" onClose={onClose}>
      <form className="dialog-form" onSubmit={submit}>
        <label>
          Frames (first-last, inclusive)
          <input value={text} autoFocus aria-invalid={!r.ok} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className={`dialog-hint ${r.ok ? '' : 'bad'}`}>{r.ok ? `Frames 0 to ${durationInFrames - 1} exist.` : r.error}</div>
        <div className="dialog-buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="on" disabled={!r.ok}>Render</button>
        </div>
      </form>
    </Dialog>
  );
};

/** Aspect-ratio picker: presets with an outlined rectangle icon, or Free with width/height. Saved to studio.json. */
export const FormatDialog: React.FC<{ onClose(): void }> = ({ onClose }) => {
  const m = useManifest();
  const [free, setFree] = useState(formatOf(m.width, m.height) === 'free');
  const [w, setW] = useState(String(m.width));
  const [h, setH] = useState(String(m.height));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const err = free ? validateSize(Number(w), Number(h)) : null;
  const save = async (width: number, height: number) => {
    setSaving(true); setError(null);
    try {
      const r = await api('/api/format', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ width, height }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error ?? 'Could not change the format.'); setSaving(false); return; }
      window.dispatchEvent(new Event(PROJECT_CHANGED));
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setSaving(false); }
  };
  const cur = formatOf(m.width, m.height);
  return (
    <Dialog title="Video format" onClose={onClose} locked={saving}>
      <div className="dialog-form">
        <div className="format-seg" role="radiogroup" aria-label="Aspect ratio">
          {FORMAT_PRESETS.map((p) => {
            const k = 22 / Math.max(p.w, p.h);
            return (
              <button key={p.id} type="button" role="radio" aria-checked={!free && cur === p.id} disabled={saving}
                className={!free && cur === p.id ? 'on' : ''} onClick={() => { setFree(false); void save(p.width, p.height); }}>
                <span className="format-icon" style={{ width: p.w * k, height: p.h * k }} />
                <span>{p.id}</span>
              </button>
            );
          })}
          <button type="button" role="radio" aria-checked={free} disabled={saving} className={free ? 'on' : ''} onClick={() => setFree(true)}>
            <span className="format-icon free" /><span>Free</span>
          </button>
        </div>
        {free && (
          <>
            <div className="format-free">
              <label>Width<input type="number" step={2} value={w} aria-invalid={!!err} onChange={(e) => setW(e.target.value)} /></label>
              <label>Height<input type="number" step={2} value={h} aria-invalid={!!err} onChange={(e) => setH(e.target.value)} /></label>
            </div>
            <div className={`dialog-hint ${err ? 'bad' : ''}`}>{err ?? 'Even whole numbers, 16 to 7680 pixels.'}</div>
          </>
        )}
        {!free && <div className="dialog-hint">Current size: {m.width} x {m.height}</div>}
        {error && <div className="dialog-error">{error}</div>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose} disabled={saving}>{free ? 'Cancel' : 'Close'}</button>
          {free && <button type="button" className="on" disabled={!!err || saving} onClick={() => void save(Number(w), Number(h))}>Apply</button>}
        </div>
      </div>
    </Dialog>
  );
};

const Slider: React.FC<{ label: string; value: number; min: number; max: number; step: number; disabled?: boolean; onChange(v: number): void }> = ({ label, value, min, max, step, disabled, onChange }) => (
  <label className="camera-row">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    <input type="number" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

export const CameraDialog: React.FC<{ onClose(): void }> = ({ onClose }) => {
  const m = useManifest();
  const [distance, setDistance] = useState(m.camera?.distance ?? 1);
  const [auto, setAuto] = useState(m.camera?.fov === undefined);
  const [fov, setFov] = useState(m.camera?.fov ?? 38);
  const [heightOffset, setHeightOffset] = useState(m.camera?.heightOffset ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keys = m.camera?.keys; // animation keyframes (Timeline > Camera row) survive Apply and Reset
  const camera: CameraSettings = { distance, ...(auto ? {} : { fov }), heightOffset, ...(keys?.length ? { keys } : {}) };
  const err = validateCamera(camera);
  const save = async (body: CameraSettings | null) => {
    setSaving(true); setError(null);
    try {
      const r = await api('/api/camera', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ camera: body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error ?? 'Could not change the camera.'); setSaving(false); return; }
      window.dispatchEvent(new Event(PROJECT_CHANGED));
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setSaving(false); }
  };
  const L = CAMERA_LIMITS;
  return (
    <Dialog title="Camera" onClose={onClose} locked={saving}>
      <div className="dialog-form">
        <Slider label="Distance (×)" value={distance} min={L.distance[0]} max={L.distance[1]} step={0.05} disabled={saving} onChange={setDistance} />
        <Slider label="Field of view (°)" value={fov} min={L.fov[0]} max={L.fov[1]} step={1} disabled={saving || auto} onChange={setFov} />
        <label className="camera-auto"><input type="checkbox" checked={auto} disabled={saving} onChange={(e) => setAuto(e.target.checked)} /> Auto (project default field of view)</label>
        <Slider label="Height offset" value={heightOffset} min={L.heightOffset[0]} max={L.heightOffset[1]} step={0.1} disabled={saving} onChange={setHeightOffset} />
        <div className={`dialog-hint ${err ? 'bad' : ''}`}>{err ?? (m.height > m.width ? 'Tip: for 9:16 try distance 1.6.' : 'Distance 1 and auto field of view keep the original framing.')}</div>
        {error && <div className="dialog-error">{error}</div>}
        <div className="dialog-buttons">
          <button type="button" disabled={saving} onClick={() => void save(keys?.length ? { keys } : null)}>Reset</button>
          <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="on" disabled={!!err || saving} onClick={() => void save(camera)}>Apply</button>
        </div>
      </div>
    </Dialog>
  );
};

type About = { studio: string; remotion: string | null; project: string | null; projectPath: string | null };

export const AboutDialog: React.FC<{ onClose(): void }> = ({ onClose }) => {
  const [about, setAbout] = useState<About | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api('/api/about')
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? 'Could not read versions.'); if (live) setAbout(j); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, []);
  return (
    <Dialog title="About Studio" onClose={onClose}>
      {error && <div className="dialog-error" role="alert">{error}</div>}
      {!about && !error && <div className="muted">Loading…</div>}
      {about && (
        <>
          <p>Studio {about.studio} — an editor for code-driven Remotion videos with Claude.</p>
          <dl className="about-list">
            <dt>Project</dt><dd>{about.project ?? <span className="muted">none open</span>}</dd>
            {about.projectPath && <><dt>Path</dt><dd><code>{about.projectPath}</code></dd></>}
            <dt>Remotion</dt><dd>{about.remotion ?? <span className="muted">not installed</span>}</dd>
          </dl>
        </>
      )}
      <div className="dialog-buttons"><button className="on" onClick={onClose}>OK</button></div>
    </Dialog>
  );
};

export const AlertDialog: React.FC<{ title: string; message: string; onClose(): void }> = ({ title, message, onClose }) => (
  <Dialog title={title} onClose={onClose}>
    <p className="dialog-error" role="alert">{message}</p>
    <div className="dialog-buttons"><button className="on" onClick={onClose}>OK</button></div>
  </Dialog>
);
