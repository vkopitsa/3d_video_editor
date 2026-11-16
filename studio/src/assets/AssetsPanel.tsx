import React, { useCallback, useEffect, useRef, useState } from 'react';
import { assetUrl, endAssetDrag, startAssetDrag, deleteAsset, listAssets, renameAsset, uploadAsset } from './assetsApi';
import { groupAssets, type AssetInfo } from './group';
import { ADD_ASSET } from '../menu/menuModel';
import { AlertDialog, Dialog } from '../menu/dialogs';
import { showLeftTab } from '../left/LeftTabs';
import { addTag } from '../tags/store';
import { studioToken, WS_UNAUTHORIZED } from '../session';

const PROJECT_CHANGED_WS = 'project-changed';

export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const baseName = (p: string) => p.split('/').pop() ?? p;

type Meta = { duration?: number; w?: number; h?: number };
type Modal = { kind: 'rename'; a: AssetInfo } | { kind: 'delete'; a: AssetInfo } | { kind: 'alert'; message: string } | null;

const Row: React.FC<{
  a: AssetInfo; playing: boolean; menuOpen: boolean;
  onPlay(): void; onMenu(): void; onRename(): void; onDelete(): void; onUse(): void;
}> = ({ a, playing, menuOpen, onPlay, onMenu, onRename, onDelete, onUse }) => {
  const [meta, setMeta] = useState<Meta>({});
  useEffect(() => {
    let live = true;
    if (a.kind === 'audio') {
      const el = new Audio();
      el.preload = 'metadata';
      el.onloadedmetadata = () => { if (live && isFinite(el.duration)) setMeta({ duration: el.duration }); };
      el.src = assetUrl(a.path);
      return () => { live = false; el.onloadedmetadata = null; el.removeAttribute('src'); };
    }
    return () => { live = false; };
  }, [a.kind, a.path]);
  const info = a.kind === 'audio'
    ? [meta.duration !== undefined ? fmtDur(meta.duration) : null, fmtSize(a.size)]
    : a.kind === 'image' ? [meta.w ? `${meta.w}×${meta.h}` : null, fmtSize(a.size)] : [fmtSize(a.size)];
  return (
    <li className="asset-row" draggable={a.kind === 'audio'}
      onDragStart={a.kind === 'audio' ? (e) => startAssetDrag(e.dataTransfer, a.path) : undefined}
      onDragEnd={a.kind === 'audio' ? endAssetDrag : undefined}>
      {a.kind === 'image'
        ? <img className="asset-thumb" src={assetUrl(a.path)} alt="" onLoad={(e) => setMeta({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        : <span className="asset-icon" aria-hidden>{a.kind === 'audio' ? '♪' : '▤'}</span>}
      <div className="asset-text">
        <div className="asset-name" title={a.path}>{baseName(a.path)}</div>
        <div className="asset-meta muted">{info.filter(Boolean).join(' · ')}</div>
      </div>
      {a.kind === 'audio' && <button type="button" className="asset-play" aria-label={playing ? `Stop ${baseName(a.path)}` : `Play ${baseName(a.path)}`} onClick={onPlay}>{playing ? '■' : '▶'}</button>}
      <div className="asset-menu">
        <button type="button" className="asset-more" aria-label={`Actions for ${baseName(a.path)}`} aria-haspopup="menu" aria-expanded={menuOpen} onClick={(e) => { e.stopPropagation(); onMenu(); }}>⋯</button>
        {menuOpen && (
          <ul className="menu-list asset-menu-list" role="menu">
            {([['Ask Claude to use it', onUse], ['Rename…', onRename], ['Delete…', onDelete]] as const).map(([label, fn]) => (
              <li key={label} role="menuitem" tabIndex={0} className="menu-item" onClick={fn}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } }}>{label}</li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
};

const RenameDialog: React.FC<{ a: AssetInfo; onDone(): void; onClose(): void }> = ({ a, onDone, onClose }) => {
  const [name, setName] = useState(baseName(a.path));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true); setError(null);
    try { await renameAsset(a.path, name.trim()); onDone(); onClose(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); setBusy(false); }
  };
  return (
    <Dialog title="Rename asset" onClose={onClose} locked={busy}>
      <form className="dialog-form" onSubmit={submit}>
        <label>New name<input value={name} autoFocus disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
        <div className="dialog-hint">The extension must stay the same; the name is cleaned to letters, digits, dots, dashes and underscores.</div>
        {error && <div className="dialog-error" role="alert">{error}</div>}
        <div className="dialog-buttons">
          <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="on" disabled={busy || !name.trim()}>Rename</button>
        </div>
      </form>
    </Dialog>
  );
};

const DeleteDialog: React.FC<{ a: AssetInfo; onDone(): void; onClose(): void }> = ({ a, onDone, onClose }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true); setError(null);
    try { await deleteAsset(a.path); onDone(); onClose(); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); setBusy(false); }
  };
  return (
    <Dialog title="Delete asset" onClose={onClose} locked={busy}>
      <p>Delete <code>public/{a.path}</code>? Project code that loads it will break.</p>
      {error && <div className="dialog-error" role="alert">{error}</div>}
      <div className="dialog-buttons">
        <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="on danger" onClick={go} disabled={busy}>Delete</button>
      </div>
    </Dialog>
  );
};

export const AssetsPanel: React.FC = () => {
  const [list, setList] = useState<AssetInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const reload = useCallback(async () => {
    try { setList(await listAssets()); setError(null); }
    catch (e) { setList([]); setError(e instanceof Error ? e.message : String(e)); }
  }, []);

  const stop = useCallback(() => { audio.current?.pause(); audio.current = null; setPlaying(null); }, []);

  useEffect(() => { void reload(); }, [reload]);

  // assets-changed / project-changed from the server keep the list fresh.
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    let ws: WebSocket | undefined;
    const connect = () => {
      ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(studioToken())}`);
      ws.onopen = () => { void reload(); };
      ws.onclose = (ev) => { if (!closed && ev.code !== WS_UNAUTHORIZED) timer = setTimeout(connect, 1000); };
      ws.onmessage = (ev) => {
        try {
          const m = JSON.parse(ev.data);
          if (m.type === 'assets-changed' || m.type === PROJECT_CHANGED_WS) { if (m.type === PROJECT_CHANGED_WS) stop(); void reload(); }
        } catch { /* ignore */ }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws?.close(); };
  }, [reload, stop]);

  useEffect(() => () => { audio.current?.pause(); }, []);

  const upload = useCallback(async (files: File[]) => {
    for (const f of files) {
      setUploading((n) => n + 1);
      try {
        const r = await uploadAsset(f);
        if (r.warning) setNotice(r.warning);
      } catch (e) {
        setModal({ kind: 'alert', message: `${f.name}: ${e instanceof Error ? e.message : String(e)}` });
      } finally { setUploading((n) => n - 1); }
    }
    void reload();
  }, [reload]);

  // File → Add asset…
  useEffect(() => {
    const on = () => { showLeftTab('assets'); input.current?.click(); };
    window.addEventListener(ADD_ASSET, on);
    return () => window.removeEventListener(ADD_ASSET, on);
  }, []);

  // Close the row menu on any outside click or Escape.
  useEffect(() => {
    if (menu === null) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onDown = (e: MouseEvent) => { if (!(e.target as Element).closest?.('.asset-menu')) close(); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [menu]);

  const play = (a: AssetInfo) => {
    if (playing === a.path) { stop(); return; }
    stop();
    const el = new Audio(assetUrl(a.path));
    el.onended = () => { if (audio.current === el) { audio.current = null; setPlaying(null); } };
    audio.current = el;
    setPlaying(a.path);
    el.play().catch(() => { if (audio.current === el) { audio.current = null; setPlaying(null); } });
  };

  const g = groupAssets(list);
  const groups: [string, AssetInfo[]][] = [['Audio', g.audio], ['Images', g.image], ['Other', g.other]];

  return (
    <div className={`assets-panel${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void upload([...e.dataTransfer.files]); }}>
      <div className="assets-head">
        <button type="button" className="on" onClick={() => input.current?.click()}>+ Add asset</button>
        {uploading > 0 && <span className="muted"><span className="spinner" /> Uploading…</span>}
        <input ref={input} type="file" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; void upload(fs); }} />
      </div>
      {notice && <div className="assets-notice" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>×</button></div>}
      {error && <div className="dialog-error" role="alert">{error}</div>}
      <div className="assets-list">
        {groups.map(([label, items]) => items.length > 0 && (
          <section key={label}>
            <h3>{label}</h3>
            <ul className="asset-rows">
              {items.map((a) => (
                <Row key={a.path} a={a} playing={playing === a.path} menuOpen={menu === a.path}
                  onPlay={() => play(a)} onMenu={() => setMenu(menu === a.path ? null : a.path)}
                  onRename={() => { setMenu(null); setModal({ kind: 'rename', a }); }}
                  onDelete={() => { setMenu(null); setModal({ kind: 'delete', a }); }}
                  onUse={() => { setMenu(null); addTag({ kind: 'asset', path: `public/${a.path}` }); showLeftTab('chat'); }} />
              ))}
            </ul>
          </section>
        ))}
        {!error && list.length === 0 && <div className="muted assets-empty">No assets yet.</div>}
      </div>
      <div className="assets-drop">Drop audio or images here</div>
      {modal?.kind === 'rename' && <RenameDialog a={modal.a} onDone={() => void reload()} onClose={() => setModal(null)} />}
      {modal?.kind === 'delete' && <DeleteDialog a={modal.a} onDone={() => { if (playing === modal.a.path) stop(); void reload(); }} onClose={() => setModal(null)} />}
      {modal?.kind === 'alert' && <AlertDialog title="Could not add the asset" message={modal.message} onClose={() => setModal(null)} />}
    </div>
  );
};
