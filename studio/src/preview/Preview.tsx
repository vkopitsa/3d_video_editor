import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PickEvent, Quality } from '@studio/contract';
import { PROJECT_CHANGED, useManifest, usePreviewOrigin } from '../manifest';
import { usePlayerInternal } from './usePlayer';
import { Controls } from './Controls';
import { RenderControls, StillOverlay } from '../render/RenderControls';
import { partText } from '../tags/partTag';
import { parseFromPreview, post, type FromPreview } from '../../shared/bridge';

type Props = { quality?: Quality; editor?: boolean; onPick?: (e: PickEvent) => void };

/** Test hooks (window.__studio*) only exist with ?debug=1. */
const DEBUG = new URLSearchParams(location.search).get('debug') === '1';

/** The preview is served on another origin (port) and sandboxed without allow-same-origin: no token, no cookie, no /api or WS. */
const PreviewInner: React.FC<Props> = ({ quality = 'draft', editor = true, onPick }) => {
  const m = useManifest();
  const previewOrigin = usePreviewOrigin();
  const { sendRef, frameRef, rateRef, loopRef, sync } = usePlayerInternal();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const mRef = useRef(m);
  mRef.current = m;
  const settings = useRef({ quality, editor });
  settings.current = { quality, editor };

  const src = useMemo(() => {
    const u = new URL(previewOrigin);
    // Always a different host name than the shell's, so even cookies cannot be shared.
    u.hostname = location.hostname === '127.0.0.1' ? 'localhost' : '127.0.0.1';
    u.searchParams.set('parent', location.origin);
    if (DEBUG) u.searchParams.set('debug', '1');
    return u.href;
  }, [previewOrigin]);

  useEffect(() => {
    const send = (msg: Parameters<typeof post>[1]) => {
      const w = frame.current?.contentWindow;
      // A sandboxed (opaque-origin) document can only be addressed with '*'. Commands carry no secrets.
      if (w) post(w, msg, '*');
    };
    sendRef.current = send;
    const hideTip = () => { if (tip.current) { tip.current.style.display = 'none'; tip.current.textContent = ''; } };
    // Debug proxy, exposed once the Player inside the iframe reported in (so scripts never seek into the void).
    const exposeDebug = () => {
      if (!DEBUG) return;
      (window as unknown as { __studioPlayer?: unknown }).__studioPlayer = {
        seekTo: (f: number) => send({ type: 'seek', frame: f }),
        play: () => send({ type: 'play' }), pause: () => send({ type: 'pause' }),
        getCurrentFrame: () => frameRef.current,
      };
    };
    const onMessage = (ev: MessageEvent) => {
      // Sandboxed documents have the opaque origin "null"; the source window pins it to OUR iframe.
      if (ev.source !== frame.current?.contentWindow || ev.origin !== 'null') return;
      const man = mRef.current;
      const msg: FromPreview | null = parseFromPreview(ev.data, { durationInFrames: man.durationInFrames, partIds: new Set(man.parts.map((p) => p.id)) });
      if (!msg) return;
      switch (msg.type) {
        case 'ready':
          send({ type: 'init', frame: frameRef.current, rate: rateRef.current, loop: loopRef.current, ...settings.current });
          break;
        case 'state': sync({ frame: msg.frame, playing: msg.playing }); exposeDebug(); break;
        case 'pick': onPickRef.current?.(msg.event); break;
        // Replayed on this window; useShortcuts only runs playback/view actions for such (untrusted) events.
        case 'key': window.dispatchEvent(new KeyboardEvent('keydown', { key: msg.key, ctrlKey: msg.ctrlKey, altKey: msg.altKey, shiftKey: msg.shiftKey, metaKey: msg.metaKey })); break;
        case 'hover': {
          const el = tip.current;
          if (!el) break;
          if (!msg.event) { hideTip(); break; }
          el.textContent = partText(man, msg.event.partId, msg.event.instance);
          el.style.display = 'block';
          el.style.transform = `translate(${msg.x + 14}px, ${msg.y + 16}px)`;
          break;
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      sendRef.current = null;
      if (DEBUG) delete (window as unknown as { __studioPlayer?: unknown }).__studioPlayer;
    };
  }, [sendRef, frameRef, rateRef, loopRef, sync]);

  useEffect(() => { sendRef.current?.({ type: 'quality', quality }); }, [quality, sendRef]);

  // public/ is not covered by the preview's HMR: tell it when project files change so cached captions are refetched.
  useEffect(() => {
    const on = () => sendRef.current?.({ type: 'files-changed' });
    window.addEventListener(PROJECT_CHANGED, on);
    return () => window.removeEventListener(PROJECT_CHANGED, on);
  }, [sendRef]);

  return (
    <div className="preview">
      <div className="preview-stage" ref={box}>
        <div className="hover-tip" ref={tip} />
        <iframe
          ref={frame}
          className="preview-frame"
          title="Preview"
          src={src}
          sandbox="allow-scripts"
          allow="autoplay" // play arrives via postMessage (no user gesture in the frame); without this, audio is blocked and the Player pauses
          referrerPolicy="no-referrer"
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
  const mf = useManifest();
  // A new composition size reloads the iframe (its Player takes the size from the bundled studio.json); the frame survives.
  return <PreviewInner key={`${key}:${mf.width}x${mf.height}`} {...props} />;
};
