import React, { useEffect, useRef, useState } from 'react';
import { api } from '../session';
import { parseFrameRange, projectNameError } from './menuModel';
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
