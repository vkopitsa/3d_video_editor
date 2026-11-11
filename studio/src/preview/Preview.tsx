import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player } from '@remotion/player';
import type { HoverEvent, PickEvent, Quality } from '@studio/contract';
import { Video } from '@project';
import { useManifest } from '../manifest';
import { usePlayerInternal } from './usePlayer';
import { Controls } from './Controls';
import { RenderControls, StillOverlay } from '../render/RenderControls';

type Props = { quality?: Quality; editor?: boolean; onPick?: (e: PickEvent) => void };

/** Test hooks (window.__studio*) only exist with ?debug=1. */
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';

const PreviewInner: React.FC<Props> = ({ quality = 'draft', editor = true, onPick }) => {
  const m = useManifest();
  const { playerRef, frameRef, rate, loop, sync } = usePlayerInternal();
  const initialFrame = useRef(frameRef.current).current; // captured once per Preview mount
  const box = useRef<HTMLDivElement>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const tip = useRef<HTMLDivElement>(null);
  // Hover is handled imperatively (DOM only) so it never re-renders the Player.
  const onHover = useCallback((h: HoverEvent | null) => {
    const el = tip.current;
    if (!el) return;
    const label = h ? (m.parts.find((p) => p.id === h.partId)?.label ?? h.partId) : '';
    el.textContent = h ? (h.instance !== undefined ? `${label} #${h.instance}` : label) : '';
    el.style.display = h ? 'block' : 'none';
    if (box.current) box.current.style.cursor = h ? 'pointer' : '';
  }, [m]);
  const onMove = (e: React.PointerEvent) => {
    const el = tip.current;
    const r = box.current?.getBoundingClientRect();
    if (el && r && el.style.display === 'block') el.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 16}px)`;
  };
  const inputProps = useMemo(
    () => ({ editor, quality, onPick: (e: PickEvent) => onPickRef.current?.(e), onHover: editor ? onHover : undefined }),
    [editor, quality, onHover],
  );

  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => sync({ frame: e.detail.frame });
    const onPlay = () => sync({ playing: true });
    const onPause = () => sync({ playing: false });
    p.addEventListener('frameupdate', onFrame);
    p.addEventListener('play', onPlay);
    p.addEventListener('pause', onPause);
    p.addEventListener('ended', onPause);
    if (DEBUG) (window as unknown as { __studioPlayer?: unknown }).__studioPlayer = p;
    return () => {
      p.removeEventListener('frameupdate', onFrame);
      p.removeEventListener('play', onPlay);
      p.removeEventListener('pause', onPause);
      p.removeEventListener('ended', onPause);
    };
  }, [playerRef, sync]);

  return (
    <div className="preview">
      <div className="preview-stage" ref={box} onPointerMove={onMove}>
        <div className="hover-tip" ref={tip} />
        <Player
          ref={playerRef}
          component={Video}
          inputProps={inputProps}
          compositionWidth={m.width}
          compositionHeight={m.height}
          fps={m.fps}
          durationInFrames={m.durationInFrames}
          initialFrame={initialFrame}
          playbackRate={rate}
          loop={loop}
          controls={false}
          clickToPlay={false}
          acknowledgeRemotionLicense
          style={{ width: '100%', height: '100%' }}
        />
        <StillOverlay />
      </div>
      <Controls stageRef={box} />
      <RenderControls />
    </div>
  );
};

/** Remountable wrapper: window.__studioRemountPreview() simulates a Preview-only remount (used by verify scripts). */
export const Preview: React.FC<Props> = (props) => {
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (!DEBUG) return;
    (window as unknown as { __studioRemountPreview?: () => void }).__studioRemountPreview = () => setKey((k) => k + 1);
  }, []);
  return <PreviewInner key={key} {...props} />;
};
