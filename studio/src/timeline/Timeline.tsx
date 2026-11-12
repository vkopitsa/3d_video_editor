import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useManifest } from '../manifest';
import { api } from '../session';
import { usePlayer } from '../preview/usePlayer';
import { addTag, useTags } from '../tags/store';
import { sceneTag } from '../tags/partTag';
import { cameraParamPoints, parseSrt, type CameraParam, type Cue } from '@studio/contract';
import { AudioRows, addAssetClip } from './AudioRows';
import { AudioHead, CameraHead, EyeHead } from './TrackHeads';
import { AutomationLane } from './AutomationLane';
import { CAMERA_LANES } from './automationModel';
import { useCameraKeys } from './useCameraKeys';
import { addTrack, deleteClip, findClip, patchClip, removeTrack, updateTrack } from './audioModel';
import { useAudioTracks } from './useAudioTracks';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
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

type CueTrack = { key: string; label: string; cues: Cue[] };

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
      ? ordered.map((l) => text(`/api/captions/${encodeURIComponent(l)}`).then((t) => ({ key: l === ordered[0] ? 'subs' : `subs:${l}`, label: `Captions (${l})`, cues: parseSrt(t) })))
      : [text('/api/subtitles').then((t) => ({ key: 'subs', label: 'Subtitles', cues: parseSrt(t) }))];
    Promise.all(jobs).then((t) => live && setTracks(t));
    return () => { live = false; };
  }, [m]);
  return tracks;
}

export const Timeline: React.FC = () => {
  const m = useManifest();
  const p = usePlayer();
  const { tags } = useTags();
  const subTracks = useSubtitles();
  const total = m.durationInFrames / m.fps;
  const scroller = useRef<HTMLDivElement>(null);
  const [pps, setPps] = useState(8);
  const [fitted, setFitted] = useState(false);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const dHeld = useRef(false);
  const { hidden, toggle } = useHiddenRows();
  const audio = useAudioTracks();
  const [selected, setSelected] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const cam = useCameraKeys();
  const [camParam, setCamParam] = useState<CameraParam>('distance');
  const [rangeLane, setRangeLane] = useState<string | null>(null); // lane whose Range helper is armed
  const lane = CAMERA_LANES.find((l) => l.param === camParam)!;
  const sel = selected ? findClip(audio.data, selected) : null;

  const minPps = () => Math.max(1, (scroller.current?.clientWidth ?? 800) / total);
  useEffect(() => { // fit the whole video initially
    if (!fitted && scroller.current && scroller.current.clientWidth > 0) { setPps(minPps()); setFitted(true); }
  });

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
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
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
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (moved) {
        const [s, t] = [snap(a), snap(timeAt(ev.clientX))].sort((x, y) => x - y);
        if (t > s) addTag({ kind: 'range', start: s, end: t });
      } else seekTime(a);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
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
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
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
          <EyeHead key={t.key} label={t.label} className="subs" hidden={!!hidden[t.key]} onToggle={() => toggle(t.key)} />
        ))}
        <CameraHead param={camParam} onParam={(p) => { setCamParam(p); setRangeLane(null); }} rangeArmed={rangeLane === 'camera'} onRange={() => setRangeLane((r) => (r === 'camera' ? null : 'camera'))} />
        {audio.data.tracks.map((t) => (
          <AudioHead key={t.id} track={t} rangeArmed={rangeLane === t.id} onRange={() => setRangeLane((r) => (r === t.id ? null : t.id))}
            onChange={(patch) => audio.set(updateTrack(audio.latest.current, t.id, patch))}
            onAssetDrop={(src) => {
              addAssetClip(audio.latest, audio.set, t.id, src, Math.round(p.time * m.fps), m.fps, m.durationInFrames)
                .then(setSelected, (err) => setAudioError(`Could not add ${src}: ${err instanceof Error ? err.message : String(err)}`));
            }}
            onDelete={() => {
              if (t.clips.length && !window.confirm(`Delete "${t.name}" and its ${t.clips.length} clip(s)?`)) return;
              if (sel && t.clips.some((c) => c.id === sel.clip.id)) setSelected(null);
              audio.set(removeTrack(audio.latest.current, t.id));
            }} />
        ))}
        <button type="button" className="tl-add-track" aria-label="Add audio track" onClick={() => audio.set(addTrack(audio.latest.current))}>+</button>
      </div>
      <div className="tl-scroll" ref={scroller}>
        <div className="tl-content" style={{ width: x(total) }} onPointerDownCapture={rowCapture}>
          <div className="tl-ruler" onPointerDown={onRulerDown}>
            {ticks.map((t) => (
              <div key={t} className="tl-tick" style={{ left: x(t) }}><span>{mmss(t)}</span></div>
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
                className={`tl-clip${sceneTagged.has(s.id) ? ' tagged' : ''}`}
                style={{ left: x(s.start), width: x(s.end - s.start) - 1 }}
                title={`${s.label} (${mmss(s.start)}–${mmss(s.end)})`}
                onClick={() => addTag(sceneTag(s))}
              >
                {s.label}
              </button>
            ))}
          </div>
          {subTracks.map((t) => (
            <div key={t.key} className="tl-row subs">
              {!hidden[t.key] && t.cues.map((c) => (
                <div key={c.start} className="tl-cue" style={{ left: x(c.start), width: Math.max(2, x(c.end - c.start) - 1) }} title={c.text}>
                  {c.text}
                </div>
              ))}
            </div>
          ))}
          <div className="tl-row cam">
            <AutomationLane key={camParam} label={`Camera ${lane.label}`} points={cameraParamPoints(cam.settings, camParam)}
              lo={lane.lo} hi={lane.hi} fallback={cam.settings?.[camParam] ?? lane.fallback} fps={m.fps} totalFrames={m.durationInFrames} pps={pps} height={40} color="#4fc3f7"
              format={(v) => `${lane.label} ${Math.round(v * 100) / 100}${lane.unit}`}
              rangeArmed={rangeLane === 'camera'} onRangeDone={() => setRangeLane(null)}
              onChange={(pts, commit) => cam.edit(camParam, pts, commit)} />
          </div>
          <AudioRows data={audio.data} set={audio.set} latest={audio.latest} fps={m.fps} totalFrames={m.durationInFrames} pps={pps}
            timeAt={timeAt} selected={selected} onSelect={setSelected} onError={setAudioError}
            rangeLane={rangeLane} onRangeDone={() => setRangeLane(null)} />
          <div className="tl-playhead" style={{ left: x(p.time) }}>
            <div className="tl-playhead-handle" onPointerDown={onPlayheadDown} />
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
