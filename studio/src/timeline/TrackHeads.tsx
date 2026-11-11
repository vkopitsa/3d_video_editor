import React from 'react';
import type { AudioTrack } from '@studio/contract';

/** Eye toggle (editor-only visibility) for the scenes and subtitles rows. */
export const EyeHead: React.FC<{ label: string; className: string; hidden: boolean; onToggle(): void }> = ({ label, className, hidden, onToggle }) => (
  <div className={`tl-head ${className}`}>
    <button type="button" className="tl-icon" aria-label={`${hidden ? 'Show' : 'Hide'} ${label}`} aria-pressed={hidden} onClick={onToggle}>{hidden ? '🙈' : '👁'}</button>
    <span className="tl-head-name">{label}</span>
  </div>
);

export const AudioHead: React.FC<{
  track: AudioTrack;
  onChange(patch: Partial<Omit<AudioTrack, 'id' | 'clips'>>): void;
  onDelete(): void;
}> = ({ track, onChange, onDelete }) => (
  <div className="tl-head audio">
    <button type="button" className="tl-icon" aria-label={`${track.muted ? 'Unmute' : 'Mute'} ${track.name}`} aria-pressed={track.muted} onClick={() => onChange({ muted: !track.muted })}>{track.muted ? '🔇' : '🔊'}</button>
    <input className="tl-head-name" aria-label="Track name" defaultValue={track.name} key={track.name}
      onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== track.name) onChange({ name: v }); else e.target.value = track.name; }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    <input className="tl-vol" type="number" min={0} max={100} step={5} aria-label={`${track.name} volume percent`} value={Math.round(track.volume * 100)}
      onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange({ volume: Math.min(100, Math.max(0, n)) / 100 }); }} />
    <span className="muted">%</span>
    <button type="button" className="tl-icon" aria-label={`Delete ${track.name}`} onClick={onDelete}>×</button>
  </div>
);
