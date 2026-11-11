import React from 'react';
import { useManifest } from '../manifest';
import { usePlayer } from './usePlayer';

const mmss = (s: number) => {
  const t = Math.floor(s);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const RATES = [0.5, 1, 2];

export const Controls: React.FC<{ stageRef: React.RefObject<HTMLDivElement> }> = ({ stageRef }) => {
  const m = useManifest();
  const p = usePlayer();
  const total = m.durationInFrames / m.fps;
  return (
    <div className="controls">
      <button onClick={() => (p.playing ? p.pause() : p.play())} aria-label={p.playing ? 'Pause' : 'Play'}>
        {p.playing ? 'Pause' : 'Play'}
      </button>
      <span className="time">{mmss(p.time)} / {mmss(total)}</span>
      <input
        className="scrub" type="range" min={0} max={m.durationInFrames - 1} value={p.frame}
        onChange={(e) => p.seek(Number(e.target.value))} aria-label="Scrub"
      />
      <div className="seg">
        {RATES.map((r) => (
          <button key={r} className={p.rate === r ? 'on' : ''} onClick={() => p.setRate(r)}>{r}x</button>
        ))}
      </div>
      <button className={p.loop ? 'on' : ''} onClick={() => p.setLoop(!p.loop)}>Loop</button>
      <button onClick={() => stageRef.current?.requestFullscreen?.()}>Fullscreen</button>
    </div>
  );
};
