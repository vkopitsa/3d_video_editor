import React, { useEffect, useMemo, useRef } from 'react';
import { Player } from '@remotion/player';
import type { PickEvent, Quality } from '@studio/contract';
import { Video } from '@project';
import { useManifest } from '../manifest';
import { usePlayerInternal } from './usePlayer';
import { Controls } from './Controls';

type Props = { quality?: Quality; editor?: boolean; onPick?: (e: PickEvent) => void };

export const Preview: React.FC<Props> = ({ quality = 'draft', editor = true, onPick }) => {
  const m = useManifest();
  const { playerRef, initialFrame, rate, loop, sync } = usePlayerInternal();
  const box = useRef<HTMLDivElement>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const inputProps = useMemo(
    () => ({ editor, quality, onPick: (e: PickEvent) => onPickRef.current?.(e) }),
    [editor, quality],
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
    (window as unknown as { __studioPlayer?: unknown }).__studioPlayer = p;
    return () => {
      p.removeEventListener('frameupdate', onFrame);
      p.removeEventListener('play', onPlay);
      p.removeEventListener('pause', onPause);
      p.removeEventListener('ended', onPause);
    };
  }, [playerRef, sync]);

  return (
    <div className="preview">
      <div className="preview-stage" ref={box}>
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
      </div>
      <Controls stageRef={box} />
    </div>
  );
};
