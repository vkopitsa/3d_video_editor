import React, { useEffect, useRef, useState } from 'react';
import type { AudioClip, AudioTrack, AudioTracksData } from '@studio/contract';
import { endAssetDrag, isAssetDrag, readAssetDrag } from '../assets/assetsApi';
import { AutomationLane } from './AutomationLane';
import { addClip, addTrack, makeClip, moveClip, patchClip, trimLeft, trimRight, updateTrack } from './audioModel';
import { drawPeaks, knownDuration, loadPeaks } from './waveform';

const DRAG_PX = 4;
const ROW_H = 56;
const WAVE_H = 38; // below the name label
const baseName = (p: string) => p.split('/').pop() ?? p;

const Wave: React.FC<{ clip: AudioClip; fps: number; widthPx: number }> = ({ clip, fps, widthPx }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    loadPeaks(clip.src).then((pk) => {
      if (live && ref.current) drawPeaks(ref.current, pk, clip.trimStart / fps, clip.duration / fps);
    }).catch(() => {});
    return () => { live = false; };
  }, [clip.src, clip.trimStart, clip.duration, fps, widthPx]);
  // The bitmap is capped (browsers limit canvas size); CSS stretches it to the clip.
  return <canvas ref={ref} className="tl-wave" width={Math.min(4000, Math.max(1, Math.round(widthPx)))} height={WAVE_H} />;
};

type Props = {
  data: AudioTracksData;
  set(next: AudioTracksData, save?: boolean): void;
  latest: React.MutableRefObject<AudioTracksData>;
  fps: number; totalFrames: number; pps: number;
  timeAt(clientX: number): number;
  selected: string | null; onSelect(id: string | null): void;
  onError(message: string): void;
  rangeLane: string | null; onRangeDone(): void;
  /** Which tracks this instance draws (default: all). With a filter the "drop to add a track" row is omitted. */
  filter?: (t: AudioTrack) => boolean;
};

/** Adds the asset `src` as a clip on track `trackId` at frame `at`; returns the new clip id (null if no room). */
export async function addAssetClip(latest: Props['latest'], set: Props['set'], trackId: string, src: string, at: number, fps: number, totalFrames: number): Promise<string | null> {
  const { duration } = await loadPeaks(src);
  const clip = makeClip(src, at, duration * fps, totalFrames);
  if (clip) set(addClip(latest.current, trackId, clip));
  return clip?.id ?? null;
}

/** One row per audio track, with draggable/trimmable clips and asset drops. */
export const AudioRows: React.FC<Props> = ({ data, set, latest, fps, totalFrames, pps, timeAt, selected, onSelect, onError, rangeLane, onRangeDone, filter }) => {
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null); // track id, or 'new'
  const frameAt = (clientX: number) => Math.round(timeAt(clientX) * fps);
  const xf = (frames: number) => (frames / fps) * pps;

  const startDrag = (e: React.PointerEvent, clip: AudioClip, mode: 'move' | 'left' | 'right') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(clip.id);
    const base = latest.current;
    const owner = base.tracks.find((t) => t.clips.some((c) => c.id === clip.id))!.id;
    const [x0, y0] = [e.clientX, e.clientY];
    const grab = frameAt(x0) - clip.from;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX && Math.abs(ev.clientY - y0) < DRAG_PX) return;
      moved = true;
      setDragId(clip.id);
      const f = frameAt(ev.clientX);
      if (mode === 'move') {
        const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track-id]');
        set(moveClip(base, clip.id, row?.getAttribute('data-track-id') ?? owner, f - grab, totalFrames), false);
      } else if (mode === 'left') {
        set(patchClip(base, clip.id, trimLeft(clip, f)), false);
      } else {
        const d = knownDuration(clip.src);
        set(patchClip(base, clip.id, trimRight(clip, f, totalFrames, d === undefined ? undefined : Math.floor(d * fps))), false);
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDragId(null);
      if (moved) set(latest.current, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // One drop target for all lanes: a lane gets the clip where it is dropped; anywhere else adds a track.
  const laneOf = (e: React.DragEvent) => (e.target as Element).closest?.('[data-track-id]')?.getAttribute('data-track-id') ?? 'new';
  const onDragOver = (e: React.DragEvent) => {
    if (!isAssetDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const lane = laneOf(e);
    if (lane !== dropOn) setDropOn(lane);
  };
  const onDrop = async (e: React.DragEvent) => {
    const src = readAssetDrag(e.dataTransfer);
    setDropOn(null);
    if (!src) return;
    e.preventDefault();
    endAssetDrag();
    let trackId = laneOf(e);
    const at = frameAt(e.clientX);
    try {
      await loadPeaks(src); // decode first, so a bad file leaves no empty track behind
      if (trackId === 'new') {
        const next = addTrack(latest.current);
        trackId = next.tracks[next.tracks.length - 1].id;
        set(next, false);
      }
      onSelect(await addAssetClip(latest, set, trackId, src, at, fps, totalFrames));
    }
    catch (err) { onError(`Could not add ${baseName(src)}: ${err instanceof Error ? err.message : String(err)}`); }
  };

  return (
    <div className="tl-audio" onDragEnter={onDragOver} onDragOver={onDragOver} onDrop={(e) => void onDrop(e)}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn(null); }}>
      {(filter ? data.tracks.filter(filter) : data.tracks).map((t) => (
        <div key={t.id} className={`tl-row audio${t.muted ? ' muted' : ''}${dropOn === t.id ? ' drop' : ''}`} data-track-id={t.id}
          onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
          {t.clips.map((c) => (
            <div key={c.id} className={`tl-aclip${selected === c.id ? ' selected' : ''}${dragId === c.id ? ' dragging' : ''}`}
              style={{ left: xf(c.from), width: Math.max(4, xf(c.duration)) }} title={baseName(c.src)}
              onPointerDown={(e) => startDrag(e, c, 'move')}>
              <Wave clip={c} fps={fps} widthPx={xf(c.duration)} />
              <span className="tl-aclip-name">{baseName(c.src)}</span>
              <div className="tl-handle l" onPointerDown={(e) => startDrag(e, c, 'left')} />
              <div className="tl-handle r" onPointerDown={(e) => startDrag(e, c, 'right')} />
            </div>
          ))}
          <AutomationLane label={`${t.name} volume`} points={(t.volumeKeys ?? []).map((k) => ({ frame: k.frame, value: k.volume }))}
            lo={0} hi={1} fallback={1} fps={fps} totalFrames={totalFrames} pps={pps} height={ROW_H} color="#ffd34d"
            format={(v) => `${Math.round(v * 100)}%`}
            rangeArmed={rangeLane === t.id} onRangeDone={onRangeDone}
            onChange={(pts, commit) => set(updateTrack(latest.current, t.id, { volumeKeys: pts.length ? pts.map((p) => ({ frame: p.frame, volume: p.value })) : undefined }), commit)} />
        </div>
      ))}
      {!filter && <div className={`tl-row audio-new${dropOn === 'new' ? ' drop' : ''}`}>Drop audio here to add a track</div>}
    </div>
  );
};
