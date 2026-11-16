import React from 'react';
import { useManifest } from '../manifest';
import { usePlayer } from './usePlayer';
import { fmtTime, toggleTimeFormat, useTimeFormat } from '../timeFormat';
import { useShortcuts } from '../settings/shortcuts';
import { getSettings } from '../settings/store';

const RATES = [0.5, 1, 2];

export const Controls: React.FC<{ stageRef: React.RefObject<HTMLDivElement> }> = ({ stageRef }) => {
  const m = useManifest();
  const p = usePlayer();
  const total = m.durationInFrames / m.fps;
  const tf = useTimeFormat();
  const jump = () => Math.round(getSettings().jumpSeconds * m.fps);
  const step = (dir: 1 | -1) => () => { p.pause(); p.seek(p.frame + dir); };
  const speed = (dir: 1 | -1) => () => { const i = RATES.indexOf(p.rate) + dir; if (i >= 0 && i < RATES.length) p.setRate(RATES[i]); };
  useShortcuts({
    'play-pause': () => (p.playing ? p.pause() : p.play()),
    'frame-back': step(-1), 'frame-forward': step(1),
    'jump-back': () => p.seek(p.frame - jump()), 'jump-forward': () => p.seek(p.frame + jump()),
    'go-start': () => p.seek(0), 'go-end': () => p.seek(m.durationInFrames - 1),
    'toggle-loop': () => p.setLoop(!p.loop),
    'speed-down': speed(-1), 'speed-up': speed(1),
    fullscreen: () => void stageRef.current?.requestFullscreen?.(),
    'toggle-time-format': toggleTimeFormat,
  });
  return (
    <div className="controls">
      <button onClick={() => (p.playing ? p.pause() : p.play())} aria-label={p.playing ? 'Pause' : 'Play'}>
        {p.playing ? 'Pause' : 'Play'}
      </button>
      <button type="button" className="time" title="Toggle mm:ss / seconds" onClick={toggleTimeFormat}>{fmtTime(p.time, tf)} / {fmtTime(total, tf)}</button>
      <input
        className="scrub" type="range" min={0} max={m.durationInFrames - 1} value={p.frame}
        onChange={(e) => p.seek(Number(e.target.value))} aria-label="Scrub"
      />
      <div className="seg">
        {RATES.map((r) => (
          <button key={r} className={p.rate === r ? 'on' : ''} aria-pressed={p.rate === r} onClick={() => p.setRate(r)}>{r}x</button>
        ))}
      </div>
      <button className={p.loop ? 'on' : ''} aria-pressed={p.loop} onClick={() => p.setLoop(!p.loop)}>Loop</button>
      <button onClick={() => stageRef.current?.requestFullscreen?.()}>Fullscreen</button>
    </div>
  );
};
