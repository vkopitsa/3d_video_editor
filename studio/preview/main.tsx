import './static-base'; // first: sets remotion_staticBase before any project code evaluates
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerRef } from '@remotion/player';
import type { HoverEvent, PickEvent, Quality } from '@studio/contract';
import { CAPTIONS_CHANGED_EVENT } from '@studio/contract';
import { Video, manifest as m } from '@project';
import { parseToPreview, post, trustedParentOrigin, type FromPreview, type ToPreview } from '../shared/bridge';

/**
 * The sandboxed preview page: this is where project (agent-written) code runs. It is served from its own origin
 * and framed with sandbox="allow-scripts", so it has no access to the Studio token, cookie, API or WebSocket.
 * It only talks to the shell through postMessage (see shared/bridge.ts).
 */
const parentOrigin = trustedParentOrigin(location.search);
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
const toShell = (msg: FromPreview) => { if (parentOrigin && window.parent !== window) post(window.parent, msg, parentOrigin); };

type Init = Extract<ToPreview, { type: 'init' }>;

const App: React.FC = () => {
  const [init, setInit] = useState<Init | null>(null);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const [quality, setQuality] = useState<Quality>('draft');
  const playerRef = useRef<PlayerRef>(null);
  const playing = useRef(false);
  const hovering = useRef<HoverEvent | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const raf = useRef(0);
  const queued = useRef<ToPreview[]>([]); // commands that arrive before the Player has mounted

  // Commands from the shell: only from the parent window, and only well-formed ones.
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== window.parent || ev.origin !== parentOrigin) return;
      const msg = parseToPreview(ev.data);
      if (!msg) return;
      const p = playerRef.current;
      if (!p && msg.type !== 'init' && msg.type !== 'rate' && msg.type !== 'loop' && msg.type !== 'quality' && msg.type !== 'files-changed') { queued.current.push(msg); return; }
      switch (msg.type) {
        case 'init': setInit(msg); setRate(msg.rate); setLoop(msg.loop); setQuality(msg.quality); break;
        case 'seek': p?.seekTo(Math.min(msg.frame, m.durationInFrames - 1)); break;
        case 'play': p?.play(); break;
        case 'pause': p?.pause(); break;
        case 'rate': setRate(msg.rate); break;
        case 'loop': setLoop(msg.loop); break;
        case 'quality': setQuality(msg.quality); break;
        case 'files-changed': window.dispatchEvent(new Event(CAPTIONS_CHANGED_EVENT)); break;
      }
    };
    // Keys pressed while the preview has focus go to the shell, which runs the playback shortcuts.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.preventDefault();
      toShell({ type: 'key', key: e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKey);
    toShell({ type: 'ready' });
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey); };
  }, []);

  // Player -> shell state.
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const state = (frame: number) => toShell({ type: 'state', frame, playing: playing.current });
    const onFrame = (e: { detail: { frame: number } }) => state(e.detail.frame);
    const onPlay = () => { playing.current = true; state(p.getCurrentFrame()); };
    const onPause = () => { playing.current = false; state(p.getCurrentFrame()); };
    for (const q of queued.current.splice(0)) {
      if (q.type === 'seek') p.seekTo(Math.min(q.frame, m.durationInFrames - 1));
      else if (q.type === 'play') p.play();
      else if (q.type === 'pause') p.pause();
    }
    state(p.getCurrentFrame()); // tells the shell the Player is mounted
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
  }, [init]);

  // Hover goes to the shell (tooltip is drawn there); position is coalesced to one message per animation frame.
  const flushHover = useCallback(() => {
    raf.current = 0;
    const h = hovering.current;
    toShell({ type: 'hover', event: h, x: pointer.current.x, y: pointer.current.y });
    document.body.style.cursor = h ? 'pointer' : '';
  }, []);
  const schedule = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(flushHover); }, [flushHover]);
  const onHover = useCallback((h: HoverEvent | null) => {
    const changed = h?.partId !== hovering.current?.partId || h?.instance !== hovering.current?.instance;
    hovering.current = h;
    if (changed || h) schedule();
  }, [schedule]);
  const onPick = useCallback((e: PickEvent) => toShell({ type: 'pick', event: e }), []);

  const editor = init?.editor ?? true;
  const inputProps = useMemo(() => ({ editor, quality, onPick, onHover: editor ? onHover : undefined }), [editor, quality, onPick, onHover]);

  if (!init) return null;
  return (
    <div
      style={{ width: '100%', height: '100%' }}
      onPointerMove={(e) => { pointer.current = { x: e.clientX, y: e.clientY }; if (hovering.current) schedule(); }}
      onPointerLeave={() => { hovering.current = null; schedule(); }}
    >
      <Player
        ref={playerRef}
        component={Video}
        inputProps={inputProps}
        compositionWidth={m.width}
        compositionHeight={m.height}
        fps={m.fps}
        durationInFrames={m.durationInFrames}
        initialFrame={Math.min(init.frame, m.durationInFrames - 1)}
        playbackRate={rate}
        loop={loop}
        controls={false}
        clickToPlay={false}
        spaceKeyToPlayOrPause={false}
        acknowledgeRemotionLicense
        numberOfSharedAudioTags={32}
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
