import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { PlayerRef } from '@remotion/player';
import { useManifest } from '../manifest';

const FRAME_KEY = 'studio.frame';

const loadFrame = (max: number): number => {
  try {
    const n = Number(sessionStorage.getItem(FRAME_KEY));
    return Number.isFinite(n) ? Math.min(Math.max(0, Math.round(n)), max) : 0;
  } catch { return 0; }
};
const saveFrame = (f: number) => { try { sessionStorage.setItem(FRAME_KEY, String(f)); } catch { /* ignore */ } };

export type PlayerApi = {
  frame: number; time: number;
  seek(frame: number): void; play(): void; pause(): void;
  playing: boolean; rate: number; setRate(r: number): void;
  loop: boolean; setLoop(l: boolean): void;
};
type Internal = PlayerApi & {
  playerRef: React.RefObject<PlayerRef>;
  /** Latest known frame; read at Preview mount so a Preview-only remount resumes where it was. */
  frameRef: React.MutableRefObject<number>;
  sync(patch: { frame?: number; playing?: boolean }): void;
};

const Ctx = createContext<Internal | null>(null);

/** Owns the Remotion Player ref and playback state. The current frame survives reloads/HMR via sessionStorage. */
export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { fps, durationInFrames } = useManifest();
  const playerRef = useRef<PlayerRef>(null);
  const frameRef = useRef<number>(loadFrame(durationInFrames - 1));
  const [frame, setFrame] = useState(frameRef.current);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);

  const sync = useCallback((p: { frame?: number; playing?: boolean }) => {
    if (p.frame !== undefined) { frameRef.current = p.frame; setFrame(p.frame); saveFrame(p.frame); }
    if (p.playing !== undefined) setPlaying(p.playing);
  }, []);
  const seek = useCallback((f: number) => playerRef.current?.seekTo(Math.min(Math.max(0, Math.round(f)), durationInFrames - 1)), [durationInFrames]);
  const play = useCallback(() => playerRef.current?.play(), []);
  const pause = useCallback(() => playerRef.current?.pause(), []);

  const value = useMemo<Internal>(() => ({
    frame, time: frame / fps, seek, play, pause, playing, rate, setRate, loop, setLoop,
    playerRef, frameRef, sync,
  }), [frame, fps, seek, play, pause, playing, rate, loop, sync]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const usePlayer = (): PlayerApi => {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return v;
};
export const usePlayerInternal = (): Internal => {
  const v = useContext(Ctx);
  if (!v) throw new Error('PlayerProvider missing');
  return v;
};
