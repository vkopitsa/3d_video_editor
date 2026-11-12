import React from 'react';
import type { AudioTrack, CameraParam } from '@studio/contract';
import { CAMERA_LANES } from './automationModel';
import { endAssetDrag, isAssetDrag, readAssetDrag } from '../assets/assetsApi';

/** Eye toggle (editor-only visibility) for the scenes and subtitles rows. */
export const EyeHead: React.FC<{ label: string; className: string; hidden: boolean; onToggle(): void; collapsed?: boolean; onCollapse?(): void }> = ({ label, className, hidden, onToggle, collapsed, onCollapse }) => (
  <div className={`tl-head ${className}`}>
    {onCollapse && <button type="button" className="tl-icon" aria-label={`${collapsed ? 'Expand' : 'Collapse'} voice of ${label}`} aria-expanded={!collapsed} onClick={onCollapse}>{collapsed ? '▸' : '▾'}</button>}
    <button type="button" className="tl-icon" aria-label={`${hidden ? 'Show' : 'Hide'} ${label}`} aria-pressed={hidden} onClick={onToggle}>{hidden ? '🙈' : '👁'}</button>
    <span className="tl-head-name">{label}</span>
  </div>
);

export const AudioHead: React.FC<{
  track: AudioTrack;
  onChange(patch: Partial<Omit<AudioTrack, 'id' | 'clips'>>): void;
  onDelete(): void;
  rangeArmed: boolean;
  onRange(): void;
  /** An asset dropped on the header (added at the playhead). */
  onAssetDrop(src: string): void;
  /** Extra controls on a second line (the voice row's generate buttons); also marks the head as nested. */
  extra?: React.ReactNode;
}> = ({ track, onChange, onDelete, rangeArmed, onRange, onAssetDrop, extra }) => (
  <div className={`tl-head audio${extra ? ' voice' : ''}`} title="Drop an audio asset here to add it at the playhead"
    onDragEnter={(e) => { if (isAssetDrag(e.dataTransfer)) e.preventDefault(); }}
    onDragOver={(e) => { if (isAssetDrag(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
    onDrop={(e) => { const src = readAssetDrag(e.dataTransfer); if (!src) return; e.preventDefault(); endAssetDrag(); onAssetDrop(src); }}>
    <button type="button" className="tl-icon" aria-label={`${track.muted ? 'Unmute' : 'Mute'} ${track.name}`} aria-pressed={track.muted} onClick={() => onChange({ muted: !track.muted })}>{track.muted ? '🔇' : '🔊'}</button>
    <input className="tl-head-name" aria-label="Track name" defaultValue={track.name} key={track.name}
      onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== track.name) onChange({ name: v }); else e.target.value = track.name; }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    <input className="tl-vol" type="number" min={0} max={100} step={5} aria-label={`${track.name} volume percent`} value={Math.round(track.volume * 100)}
      onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange({ volume: Math.min(100, Math.max(0, n)) / 100 }); }} />
    <span className="muted">%</span>
    <button type="button" className="tl-icon range" aria-label={`Range on ${track.name} volume line`} aria-pressed={rangeArmed} title="Range: drag over the row to add boundary points to the volume line (or hold Alt and drag)" onClick={onRange}>⇔</button>
    <button type="button" className="tl-icon" aria-label={`Delete ${track.name}`} onClick={onDelete}>×</button>
    {extra && <div className="tl-voice-actions">{extra}</div>}
  </div>
);

/** Camera row header: which parameter's line the lane shows, and the Range helper. */
export const CameraHead: React.FC<{ param: CameraParam; onParam(p: CameraParam): void; rangeArmed: boolean; onRange(): void }> = ({ param, onParam, rangeArmed, onRange }) => (
  <div className="tl-head cam">
    <span className="tl-head-name">Camera</span>
    <select aria-label="Camera parameter" value={param} onChange={(e) => onParam(e.target.value as CameraParam)}>
      {CAMERA_LANES.map((l) => <option key={l.param} value={l.param}>{l.label}</option>)}
    </select>
    <button type="button" className="tl-icon range" aria-label="Range on camera line" aria-pressed={rangeArmed} title="Range: drag over the row to add boundary points to the line (or hold Alt and drag)" onClick={onRange}>⇔</button>
  </div>
);
