import React, { useEffect, useRef, useState } from 'react';
import { valueAt, type KeyPoint } from '@studio/contract';
import { addPoint, addRange, deletePoint, movePoint, valueToY, yToValue, type Bounds } from './automationModel';

const DRAG_PX = 4;
const PAD = 4;

type Props = {
  points: KeyPoint[];
  lo: number; hi: number;
  fallback: number; // value of the line when there are no points
  fps: number; totalFrames: number; pps: number; height: number;
  color: string;
  format(value: number): string;
  /** `commit` is false while dragging (live preview) and true when the edit is finished (save it). */
  onChange(points: KeyPoint[], commit: boolean): void;
  rangeArmed?: boolean; onRangeDone?(): void;
  label: string;
};

const mmss = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;

/**
 * Keyframed automation line drawn over a timeline row (a DAW "rubber band"). Only the line and its points take
 * pointer events, so clips underneath stay usable.
 *  - click the line: add a point with the current value (the curve does not change), then drag to move it
 *  - drag a point: value vertically, frame horizontally (kept between its neighbours)
 *  - double-click or right-click a point: delete it
 *  - Range (armed button) or Alt+drag over the row: add boundary points at the range start and end
 */
export const AutomationLane: React.FC<Props> = ({ points, lo, hi, fallback, fps, totalFrames, pps, height, color, format, onChange, rangeArmed, onRangeDone, label }) => {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ frame: number; value: number } | null>(null);
  const [alt, setAlt] = useState(false);
  const [draft, setDraft] = useState<{ a: number; b: number } | null>(null);
  const pts = useRef(points);
  pts.current = points;
  const bounds: Bounds = { lo, hi, total: totalFrames };
  const width = (totalFrames / fps) * pps;
  const px = (frame: number) => (frame / fps) * pps;
  const py = (v: number) => valueToY(v, lo, hi, height, PAD);

  useEffect(() => { // Alt arms range dragging
    const on = (e: KeyboardEvent) => { if (e.key === 'Alt') setAlt(e.type === 'keydown'); };
    const off = () => setAlt(false);
    window.addEventListener('keydown', on);
    window.addEventListener('keyup', on);
    window.addEventListener('blur', off);
    return () => { window.removeEventListener('keydown', on); window.removeEventListener('keyup', on); window.removeEventListener('blur', off); };
  }, []);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { frame: Math.round(((e.clientX - r.left) / pps) * fps), y: e.clientY - r.top };
  };

  /** Drags point `index` of `start`; commits when it was actually moved (or `force`, for a freshly added point). */
  const drag = (e: React.PointerEvent, start: KeyPoint[], index: number, force: boolean) => {
    e.stopPropagation();
    e.preventDefault();
    const [x0, y0] = [e.clientX, e.clientY];
    let cur = start;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX && Math.abs(ev.clientY - y0) < DRAG_PX) return;
      moved = true;
      const { frame, y } = local(ev);
      cur = movePoint(start, index, frame, yToValue(y, lo, hi, height, PAD), bounds);
      setTip(cur[index]);
      onChange(cur, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (moved || force) onChange(cur, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onLineDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { frame } = local(e);
    const r = addPoint(pts.current, frame, fallback, bounds);
    if (r.points === pts.current) { drag(e, r.points, r.index, false); return; }
    onChange(r.points, false);
    drag(e, r.points, r.index, true);
  };

  const onRangeDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const a = local(e).frame;
    const x0 = e.clientX;
    let moved = false;
    let b = a;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) > DRAG_PX) moved = true;
      b = local(ev).frame;
      if (moved) setDraft({ a, b });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDraft(null);
      if (moved) onChange(addRange(pts.current, a, b, fallback, bounds), true);
      onRangeDone?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const sample = (frame: number) => valueAt(points, frame, fallback);
  const line = points.length
    ? [[0, sample(0)], ...points.map((p) => [p.frame, p.value]), [totalFrames, sample(totalFrames)]]
    : [[0, fallback], [totalFrames, fallback]];
  const d = line.map(([f, v], i) => `${i ? 'L' : 'M'}${px(f).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
  const showRange = !!rangeArmed || alt;
  const tipX = tip ? px(tip.frame) : 0;

  return (
    <div className="tl-auto" ref={box} style={{ width, height }}>
      <svg width={width} height={height} aria-label={`${label} automation`}>
        <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray={points.length ? undefined : '4 3'} opacity={points.length ? 1 : 0.6} />
        <path d={d} className="tl-auto-hit" fill="none" stroke="transparent" strokeWidth={10}
          onPointerDown={onLineDown}
          onPointerMove={(e) => { const f = Math.min(totalFrames, Math.max(0, local(e).frame)); setTip({ frame: f, value: sample(f) }); }}
          onPointerLeave={() => setTip(null)} />
        {points.map((p, i) => (
          <circle key={p.frame} className="tl-auto-pt" cx={px(p.frame)} cy={py(p.value)} r={4.5} fill="#10131a" stroke={color} strokeWidth={2}
            onPointerDown={(e) => { if (e.button === 0) drag(e, pts.current, i, false); }}
            onPointerEnter={() => setTip(p)} onPointerLeave={() => setTip(null)}
            onDoubleClick={(e) => { e.stopPropagation(); setTip(null); onChange(deletePoint(pts.current, i), true); }}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setTip(null); onChange(deletePoint(pts.current, i), true); }} />
        ))}
      </svg>
      {draft && <div className="tl-auto-range" style={{ left: px(Math.min(draft.a, draft.b)), width: Math.abs(px(draft.b - draft.a)) }} />}
      {showRange && <div className="tl-auto-capture" title="Drag to mark a range" onPointerDown={onRangeDown} />}
      {tip && (
        <div className="tl-auto-tip" style={{ left: Math.min(tipX + 10, Math.max(0, width - 120)), top: Math.max(0, py(tip.value) - 26) }}>
          f{tip.frame} · {mmss(tip.frame / fps)} · {format(tip.value)}
        </div>
      )}
    </div>
  );
};
