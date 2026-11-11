import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useManifest } from '../manifest';
import type { ToPreview } from '../../shared/bridge';

const FRAME_KEY = 'studio.frame';

const loadFrame = (max: number): number => {
  try {
    const n = Number(sessionStorage.getItem(FRAME_KEY));
    return Number.isFinite(n) ? Math.min(Math.max(0, Math.round(n)), max) : 0;
  } catch { return 0; }
};
const saveFrame = (f: number) => { try { sessionStorage.setItem(FRAME_KEY, String(f)); } catch { /* ignore */ } };
/** A different project starts at frame 0: the next PlayerProvider mount reads this. */
export const resetSavedFrame = () => saveFrame(0);

export type PlayerApi = {
  frame: number; time: number;
  seek(frame: number): void; play(): void; pause(): void;
  playing: boolean; rate: number; setRate(r: number): void;
  loop: boolean; setLoop(l: boolean): void;
};
type Internal = PlayerApi & {
  /** Set by <Preview> to the function that posts a command into the sandboxed iframe (null while it is not ready). */
  sendRef: React.MutableRefObject<((m: ToPreview) => void) | null>;
  /** Latest known frame; sent to a (re)loaded preview so it resumes where it was. */
  frameRef: React.MutableRefObject<number>;
  rateRef: React.MutableRefObject<number>;
  loopRef: React.MutableRefObject<boolean>;
  sync(patch: { frame?: number; playing?: boolean }): void;
};

const Ctx = createContext<Internal | null>(null);

/**
 * Playback state of the preview. The Player lives in a sandboxed iframe: this mirrors its frame/playing state
 * (reported over postMessage) and sends it commands. The current frame survives reloads via sessionStorage.
 */
export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { fps, durationInFrames } = useManifest();
  const sendRef = useRef<((m: ToPreview) => void) | null>(null);
  const frameRef = useRef<number>(loadFrame(durationInFrames - 1));
  const rateRef = useRef(1);
  const loopRef = useRef(false);
  const [frame, setFrame] = useState(frameRef.current);
  const [playing, setPlaying] = useState(false);
  const [rate, setRateState] = useState(1);
  const [loop, setLoopState] = useState(false);

  const sync = useCallback((p: { frame?: number; playing?: boolean }) => {
    if (p.frame !== undefined) { frameRef.current = p.frame; setFrame(p.frame); saveFrame(p.frame); }
    if (p.playing !== undefined) setPlaying(p.playing);
  }, []);
  const seek = useCallback((f: number) => {
    const n = Math.min(Math.max(0, Math.round(f)), durationInFrames - 1);
    sync({ frame: n });
    sendRef.current?.({ type: 'seek', frame: n });
  }, [durationInFrames, sync]);
  const play = useCallback(() => sendRef.current?.({ type: 'play' }), []);
  const pause = useCallback(() => sendRef.current?.({ type: 'pause' }), []);
  const setRate = useCallback((r: number) => { rateRef.current = r; setRateState(r); sendRef.current?.({ type: 'rate', rate: r }); }, []);
  const setLoop = useCallback((l: boolean) => { loopRef.current = l; setLoopState(l); sendRef.current?.({ type: 'loop', loop: l }); }, []);

  const value = useMemo<Internal>(() => ({
    frame, time: frame / fps, seek, play, pause, playing, rate, setRate, loop, setLoop,
    sendRef, frameRef, rateRef, loopRef, sync,
  }), [frame, fps, seek, play, pause, playing, rate, loop, setRate, setLoop, sync]);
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
