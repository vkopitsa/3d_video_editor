import React, { useEffect, useRef, useState } from 'react';
import type { AudioClip, AudioTrack, AudioTracksData } from '@studio/contract';
import { endAssetDrag, isAssetDrag, readAssetDrag } from '../assets/assetsApi';
import { AutomationLane } from './AutomationLane';
import { addClip, makeClip, moveClip, patchClip, trimLeft, trimRight, updateTrack } from './audioModel';
import { drawPeaks, knownDuration, loadPeaks } from './waveform';

const DRAG_PX = 4;
const ROW_H = 40;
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
  return <canvas ref={ref} className="tl-wave" width={Math.min(4000, Math.max(1, Math.round(widthPx)))} height={ROW_H} />;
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
};

/** One row per audio track, with draggable/trimmable clips and asset drops. */
export const AudioRows: React.FC<Props> = ({ data, set, latest, fps, totalFrames, pps, timeAt, selected, onSelect, onError, rangeLane, onRangeDone }) => {
  const [dragId, setDragId] = useState<string | null>(null);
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
      setDragId(null);
      if (moved) set(latest.current, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onDrop = async (e: React.DragEvent, t: AudioTrack) => {
    const src = readAssetDrag(e.dataTransfer);
    if (!src) return;
    e.preventDefault();
    endAssetDrag();
    const at = frameAt(e.clientX);
    try {
      const { duration } = await loadPeaks(src);
      const clip = makeClip(src, at, duration * fps, totalFrames);
      if (clip) set(addClip(latest.current, t.id, clip));
      onSelect(clip?.id ?? null);
    } catch (err) { onError(`Could not add ${baseName(src)}: ${err instanceof Error ? err.message : String(err)}`); }
  };

  return (
    <>
      {data.tracks.map((t) => (
        <div key={t.id} className={`tl-row audio${t.muted ? ' muted' : ''}`} data-track-id={t.id}
          onDragEnter={(e) => { if (isAssetDrag(e.dataTransfer)) e.preventDefault(); }}
          onDragOver={(e) => { if (isAssetDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={(e) => void onDrop(e, t)}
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
    </>
  );
};
