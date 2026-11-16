import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useManifest } from '../manifest';
import { fmtTime, useTimeFormat } from '../timeFormat';
import { api } from '../session';
import { usePlayer } from '../preview/usePlayer';
import { addTag, useTags } from '../tags/store';
import { sceneTag } from '../tags/partTag';
import { cameraParamPoints, parseSrt, voiceClipId, voiceTrackId, type AudioTrack, type CameraParam, type Cue } from '@studio/contract';
import { AudioRows, addAssetClip } from './AudioRows';
import { AudioHead, CameraHead, EyeHead } from './TrackHeads';
import { AutomationLane } from './AutomationLane';
import { CAMERA_LANES } from './automationModel';
import { useCameraKeys } from './useCameraKeys';
import { addTrack, deleteClip, ensureVoiceTrack, findClip, patchClip, removeTrack, updateTrack } from './audioModel';
import { useAudioTracks } from './useAudioTracks';
import { VoiceActions, VoiceSettingsDialog, useVoiceActions } from './voice';

const TICKS = [1, 2, 5, 10, 15, 30, 60, 120];
const MAX_PPS = 200;
const DRAG_PX = 4;
const HIDDEN_KEY = 'studio:timeline-hidden-rows';

/** Editor-only row visibility, kept in localStorage (which may be unavailable). */
function useHiddenRows() {
  const [hidden, setHidden] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '{}') ?? {}; } catch { return {}; }
  });
  const toggle = (row: string) => setHidden((h) => {
    const next = { ...h, [row]: !h[row] };
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)); } catch { /* not persisted */ }
    return next;
  });
  return { hidden, toggle };
}

type CueTrack = { key: string; label: string; cues: Cue[]; lang?: string };

/** Cues of every caption language, active first (refetched whenever the manifest reloads, e.g. after a chat turn). */
function useSubtitles(): CueTrack[] {
  const m = useManifest();
  const [tracks, setTracks] = useState<CueTrack[]>([]);
  useEffect(() => {
    const langs = m.captions?.languages ?? [];
    if (!m.subtitles && !langs.length) { setTracks([]); return; }
    let live = true;
    const text = (url: string) => api(url).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    const active = m.captions?.active;
    const ordered = active && langs.includes(active) ? [active, ...langs.filter((l) => l !== active)] : langs;
    const jobs = ordered.length
      ? ordered.map((l) => text(`/api/captions/${encodeURIComponent(l)}`).then((t) => ({ key: l === ordered[0] ? 'subs' : `subs:${l}`, label: `Captions (${l})`, cues: parseSrt(t), lang: l })))
      : [text('/api/subtitles').then((t) => ({ key: 'subs', label: 'Subtitles', cues: parseSrt(t) }))];
    Promise.all(jobs).then((t) => live && setTracks(t));
    return () => { live = false; };
  }, [m]);
  return tracks;
}

export const Timeline: React.FC = () => {
  const m = useManifest();
  const tf = useTimeFormat();
  const p = usePlayer();
  const { tags } = useTags();
  const subTracks = useSubtitles();
  const total = m.durationInFrames / m.fps;
  const scroller = useRef<HTMLDivElement>(null);
  const [pps, setPps] = useState(8);
  const [fitted, setFitted] = useState(false);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const dHeld = useRef(false);
  const dragEnd = useRef<(() => void) | null>(null); // tears down the active window drag listeners
  useEffect(() => () => dragEnd.current?.(), []);
  const { hidden, toggle } = useHiddenRows();
  const audio = useAudioTracks();
  const [selected, setSelected] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const cam = useCameraKeys();
  const [camParam, setCamParam] = useState<CameraParam>('distance');
  const [rangeLane, setRangeLane] = useState<string | null>(null); // lane whose Range helper is armed
  const lane = CAMERA_LANES.find((l) => l.param === camParam)!;
  const sel = selected ? findClip(audio.data, selected) : null;
  const voice = useVoiceActions(audio.settle, audio.reload, setAudioError);
  const [voiceSettings, setVoiceSettings] = useState<string | null>(null);
  const [cueMenu, setCueMenu] = useState<{ x: number; y: number; lang: string; cue: number; kbd?: boolean } | null>(null);
  const cueTrigger = useRef<HTMLElement | null>(null); // cue that opened the menu from the keyboard, refocused on close
  const menuRef = useRef<HTMLDivElement>(null);
  const [cueFocus, setCueFocus] = useState<Record<string, number>>({}); // roving tabindex: one tab stop per caption row
  const importTarget = useRef<{ lang: string; cue: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Caption languages get a nested voice row (bound to audio track voice-<lang>); other tracks keep the normal list.
  const voiceLangs = subTracks.flatMap((t) => (t.lang ? [t.lang] : []));
  const isNested = (t: AudioTrack) => voiceLangs.some((l) => voiceTrackId(l) === t.id);
  const viewData = useMemo(() => voiceLangs.reduce(ensureVoiceTrack, audio.data), [audio.data, voiceLangs.join('|')]);
  const plainTracks = audio.data.tracks.filter((t) => !isNested(t));
  const audioHeadProps = (t: AudioTrack, ensure?: string) => ({
    track: t, rangeArmed: rangeLane === t.id, onRange: () => setRangeLane((r) => (r === t.id ? null : t.id)),
    onChange: (patch: Partial<Omit<AudioTrack, 'id' | 'clips'>>) => audio.set(updateTrack(ensure ? ensureVoiceTrack(audio.latest.current, ensure) : audio.latest.current, t.id, patch)),
    onAssetDrop: (src: string) => {
      if (ensure) audio.set(ensureVoiceTrack(audio.latest.current, ensure), false);
      addAssetClip(audio.latest, audio.set, t.id, src, Math.round(p.time * m.fps), m.fps, m.durationInFrames)
        .then(setSelected, (err) => setAudioError(`Could not add ${src}: ${err instanceof Error ? err.message : String(err)}`));
    },
    onDelete: () => {
      if (t.clips.length && !window.confirm(`Delete "${t.name}" and its ${t.clips.length} clip(s)?`)) return;
      if (sel && t.clips.some((c) => c.id === sel.clip.id)) setSelected(null);
      audio.set(removeTrack(audio.latest.current, t.id));
    },
  });
  useEffect(() => { // close the cue menu on Escape / any click / scroll
    if (!cueMenu) return;
    const close = () => setCueMenu(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); cueTrigger.current?.focus(); } };
    window.addEventListener('pointerdown', close); window.addEventListener('keydown', key); window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', key); window.removeEventListener('scroll', close, true); };
  }, [cueMenu]);

  useEffect(() => { // keyboard-opened menu takes focus
    if (cueMenu?.kbd) menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [cueMenu]);
  const openCueFromKey = (el: HTMLElement, lang: string, cue: number) => {
    const r = el.getBoundingClientRect();
    cueTrigger.current = el;
    setCueMenu({ x: r.left, y: r.bottom, lang, cue, kbd: true });
  };
  const onCueKey = (e: React.KeyboardEvent<HTMLElement>, key: string, lang: string | undefined, i: number) => {
    if (e.target !== e.currentTarget) return;
    if (lang && (e.key === 'Enter' || e.key === ' ' || e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
      e.preventDefault();
      openCueFromKey(e.currentTarget, lang, i);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const n = (e.key === 'ArrowRight' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling) as HTMLElement | null;
      if (n) { e.preventDefault(); n.focus(); }
    }
  };
  const onMenuKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  const minPps = () => Math.max(1, (scroller.current?.clientWidth ?? 800) / total);
  useEffect(() => { // fit the whole video initially
    if (!fitted && scroller.current && scroller.current.clientWidth > 0) { setPps(minPps()); setFitted(true); }
  });

  useEffect(() => { // keep the whole video reachable when the panel widens (no empty gap right of the end)
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setPps((cur) => Math.max(cur, minPps())));
    ro.observe(el);
    return () => ro.disconnect();
  }, [total]);

  const zoom = useCallback((factor: number, anchorX?: number) => {
    const el = scroller.current;
    setPps((cur) => {
      const next = Math.min(MAX_PPS, Math.max(minPps(), cur * factor));
      if (el) {
        const ax = anchorX ?? el.clientWidth / 2;
        const t = (el.scrollLeft + ax) / cur;
        requestAnimationFrame(() => { el.scrollLeft = t * next - ax; });
      }
      return next;
    });
  }, [total]);

  useEffect(() => { // ctrl+wheel zoom needs a non-passive listener
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - el.getBoundingClientRect().left);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom]);

  useEffect(() => { // D key arms range dragging
    const isD = (e: KeyboardEvent) => e.key.toLowerCase() === 'd' && !/input|textarea/i.test((e.target as HTMLElement)?.tagName ?? '');
    const dn = (e: KeyboardEvent) => { if (isD(e)) dHeld.current = true; };
    const up = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'd') dHeld.current = false; };
    window.addEventListener('keydown', dn);
    const blur = () => { dHeld.current = false; }; // keyup is lost when the window loses focus
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  useEffect(() => { // Delete removes the selected clip
    const on = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || !selected || /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? '')) return;
      audio.set(deleteClip(audio.latest.current, selected));
      setSelected(null);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [selected, audio.set, audio.latest]);

  const timeAt = (clientX: number) => {
    const el = scroller.current!;
    const t = (clientX - el.getBoundingClientRect().left + el.scrollLeft) / pps;
    return Math.min(total, Math.max(0, t));
  };
  const seekTime = (t: number) => p.seek(Math.round(t * m.fps));
  const snap = (t: number) => Math.round(t * 10) / 10;

  /** Drag on the ruler (or D+drag on any row) makes a range; a plain click on the ruler seeks. */
  const onRulerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const a = timeAt(x0);
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) > DRAG_PX) moved = true;
      if (moved) setDrag({ a, b: timeAt(ev.clientX) });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      dragEnd.current = null;
    };
    const cancel = () => { cleanup(); setDrag(null); };
    const up = (ev: PointerEvent) => {
      cleanup();
      setDrag(null);
      if (moved) {
        const [s, t] = [snap(a), snap(timeAt(ev.clientX))].sort((x, y) => x - y);
        if (t > s) addTag({ kind: 'range', start: s, end: t });
      } else seekTime(a);
    };
    dragEnd.current?.();
    dragEnd.current = cleanup;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  const onRowDown = (e: React.PointerEvent) => {
    if (!dHeld.current) return;
    e.preventDefault();
    e.stopPropagation();
    onRulerDown(e);
  };
  // Capture phase so D+drag wins over clip clicks.
  const rowCapture = (e: React.PointerEvent) => { if (dHeld.current) onRowDown(e); };

  const onPlayheadDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => seekTime(timeAt(ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      dragEnd.current = null;
    };
    dragEnd.current?.();
    dragEnd.current = up;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const step = useMemo(() => TICKS.find((s) => s * pps >= 70) ?? 120, [pps]);
  const ticks = useMemo(() => Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step), [total, step]);
  const x = (t: number) => t * pps;
  const rangeTags = tags.flatMap((t) => (t.kind === 'range' ? [t] : []));
  const sceneTagged = new Set(tags.flatMap((t) => (t.kind === 'scene' ? [t.sceneId] : [])));

  return (
    <div className="timeline-ui">
      <div className="tl-bar">
        <h3>Timeline</h3>
        <span className="muted">Drag the ruler or hold D and drag to tag a range</span>
        <span className="spacer" />
        {sel && (
          <span className="tl-sel">
            <span className="muted">{sel.clip.src.split('/').pop()}</span>
            <input type="range" min={0} max={100} aria-label="Clip volume" value={Math.round(sel.clip.volume * 100)}
              onChange={(e) => audio.set(patchClip(audio.latest.current, sel.clip.id, { volume: Number(e.target.value) / 100 }))} />
            <span>{Math.round(sel.clip.volume * 100)}%</span>
            <button type="button" aria-label="Delete clip" onClick={() => { audio.set(deleteClip(audio.latest.current, sel.clip.id)); setSelected(null); }}>Delete</button>
          </span>
        )}
        <button aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}>-</button>
        <button aria-label="Zoom in" onClick={() => zoom(1.5)}>+</button>
      </div>
      {(audioError || audio.error || cam.error) && (
        <div className="dialog-error" role="alert">{audioError ?? audio.error ?? cam.error}
          <button type="button" aria-label="Dismiss" onClick={() => { setAudioError(null); audio.clearError(); cam.clearError(); }}>×</button></div>
      )}
      <div className="tl-body">
      <div className="tl-heads">
        <div className="tl-head-ruler" />
        <EyeHead label="Scenes" className="scenes" hidden={!!hidden.scenes} onToggle={() => toggle('scenes')} />
        {subTracks.map((t) => (
          <React.Fragment key={t.key}>
            <EyeHead label={t.label} className="subs" hidden={!!hidden[t.key]} onToggle={() => toggle(t.key)}
              collapsed={t.lang ? !!hidden[`voice:${t.lang}`] : undefined} onCollapse={t.lang ? () => toggle(`voice:${t.lang}`) : undefined} />
            {t.lang && !hidden[`voice:${t.lang}`] && viewData.tracks.filter((v) => v.id === voiceTrackId(t.lang!)).map((v) => (
              <AudioHead key={v.id} {...audioHeadProps(v, t.lang)}
                extra={<VoiceActions lang={t.lang!} busy={voice.busy} onGenerate={(c, label) => void voice.generate(t.lang!, c, label)} onClear={() => void voice.clear(t.lang!)} onSettings={() => setVoiceSettings(t.lang!)} />} />
            ))}
          </React.Fragment>
        ))}
        <CameraHead param={camParam} onParam={(p) => { setCamParam(p); setRangeLane(null); }} rangeArmed={rangeLane === 'camera'} onRange={() => setRangeLane((r) => (r === 'camera' ? null : 'camera'))} />
        {plainTracks.map((t) => <AudioHead key={t.id} {...audioHeadProps(t)} />)}
        <button type="button" className="tl-add-track" aria-label="Add audio track" onClick={() => audio.set(addTrack(audio.latest.current))}>+</button>
      </div>
      <div className="tl-scroll" ref={scroller}>
        <div className="tl-content" style={{ width: x(total) }} onPointerDownCapture={rowCapture}>
          <div className="tl-ruler" onPointerDown={onRulerDown}>
            {ticks.map((t) => (
              <div key={t} className="tl-tick" style={{ left: x(t) }}><span>{fmtTime(t, tf)}</span></div>
            ))}
            {rangeTags.map((r) => (
              <div key={`${r.start}-${r.end}`} className="tl-range" style={{ left: x(r.start), width: x(r.end - r.start) }} />
            ))}
            {drag && <div className="tl-range drafting" style={{ left: x(Math.min(drag.a, drag.b)), width: Math.abs(x(drag.b - drag.a)) }} />}
          </div>
          <div className="tl-row scenes">
            {!hidden.scenes && m.scenes.map((s) => (
              <button
                key={s.id}
                className={`tl-clip${sceneTagged.has(s.id) ? ' tagged' : ''}${s.role ? ` role-${s.role}` : ''}`}
                style={{ left: x(s.start), width: x(s.end - s.start) - 1 }}
                title={`${s.label} (${fmtTime(s.start, tf)}–${fmtTime(s.end, tf)})${s.role ? `. ${s.role[0].toUpperCase()}${s.role.slice(1)}${s.purpose ? `: ${s.purpose}` : ''}` : ''}`}
                onClick={() => addTag(sceneTag(s))}
              >
                {s.label}
              </button>
            ))}
          </div>
          {subTracks.map((t) => (
            <React.Fragment key={t.key}>
              <div className="tl-row subs">
                {!hidden[t.key] && t.cues.map((c, i) => (
                  <div key={`${i}-${c.start}`} className={`tl-cue${t.lang && audio.data.tracks.some((v) => v.clips.some((cl) => cl.id === voiceClipId(t.lang!, i))) ? ' has-voice' : ''}`}
                    style={{ left: x(c.start), width: Math.max(2, x(c.end - c.start) - 1) }} title={t.lang ? `${c.text}\n(right-click: generate or import voice)` : c.text}
                    {...(t.lang ? {
                      role: 'button', 'aria-haspopup': 'menu' as const, 'aria-label': `Caption ${i + 1}: ${c.text}`,
                      tabIndex: Math.min(cueFocus[t.key] ?? 0, t.cues.length - 1) === i ? 0 : -1,
                      onFocus: () => setCueFocus((f) => (f[t.key] === i ? f : { ...f, [t.key]: i })),
                      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => onCueKey(e, t.key, t.lang, i),
                    } : {})}
                    onContextMenu={t.lang ? (e) => { e.preventDefault(); cueTrigger.current = null; setCueMenu({ x: e.clientX, y: e.clientY, lang: t.lang!, cue: i }); } : undefined}>
                    {c.text}
                  </div>
                ))}
              </div>
              {t.lang && !hidden[`voice:${t.lang}`] && (
                <AudioRows data={viewData} set={audio.set} latest={audio.latest} fps={m.fps} totalFrames={m.durationInFrames} pps={pps}
                  timeAt={timeAt} selected={selected} onSelect={setSelected} onError={setAudioError}
                  rangeLane={rangeLane} onRangeDone={() => setRangeLane(null)} filter={(v) => v.id === voiceTrackId(t.lang!)} />
              )}
            </React.Fragment>
          ))}
          <div className="tl-row cam">
            <AutomationLane key={camParam} label={`Camera ${lane.label}`} points={cameraParamPoints(cam.settings, camParam)}
              lo={lane.lo} hi={lane.hi} fallback={cam.settings?.[camParam] ?? lane.fallback} fps={m.fps} totalFrames={m.durationInFrames} pps={pps} height={40} color="#4fc3f7"
              format={(v) => `${lane.label} ${Math.round(v * 100) / 100}${lane.unit}`}
              rangeArmed={rangeLane === 'camera'} onRangeDone={() => setRangeLane(null)}
              onChange={(pts, commit) => cam.edit(camParam, pts, commit)} />
          </div>
          <AudioRows data={audio.data} filter={(v) => !isNested(v)} set={audio.set} latest={audio.latest} fps={m.fps} totalFrames={m.durationInFrames} pps={pps}
            timeAt={timeAt} selected={selected} onSelect={setSelected} onError={setAudioError}
            rangeLane={rangeLane} onRangeDone={() => setRangeLane(null)} />
          <div className="tl-playhead" style={{ left: x(p.time) }}>
            <div className="tl-playhead-handle" style={{ left: Math.min(Math.max(-8, -(x(p.time) + 2)), x(total) - x(p.time) - 16) }} onPointerDown={onPlayheadDown} />
          </div>
        </div>
      </div>
      </div>
      {cueMenu && (
        <div className="tl-cue-menu" role="menu" ref={menuRef} onKeyDown={onMenuKey} style={{ left: Math.max(0, Math.min(cueMenu.x, window.innerWidth - 180)), top: Math.max(0, Math.min(cueMenu.y, window.innerHeight - 90)) }} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" role="menuitem" disabled={!!voice.busy} onClick={() => { const c = cueMenu; setCueMenu(null); void voice.generate(c.lang, [c.cue], 'Generating voice...'); }}>Generate voice</button>
          <button type="button" role="menuitem" disabled={!!voice.busy} onClick={() => { importTarget.current = { lang: cueMenu.lang, cue: cueMenu.cue }; setCueMenu(null); fileInput.current?.click(); }}>Import audio file…</button>
        </div>
      )}
      <input ref={fileInput} type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac" hidden aria-label="Import voice audio file"
        onChange={(e) => {
          const f = e.target.files?.[0]; const t = importTarget.current;
          e.target.value = '';
          if (f && t) void voice.importFile(t.lang, t.cue, f);
        }} />
      {voiceSettings && <VoiceSettingsDialog lang={voiceSettings} onClose={() => setVoiceSettings(null)} />}
    </div>
  );
};
