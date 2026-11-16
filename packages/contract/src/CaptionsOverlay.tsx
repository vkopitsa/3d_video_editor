import React, { useEffect, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { cueAt, isLangCode, parseSrt, type Cue } from './captions';

/** Dispatched on window (by the Studio preview) when caption files may have changed; Captions then refetches. */
export const CAPTIONS_CHANGED_EVENT = 'studio:captions-changed';

/**
 * Burned-in captions: loads public/captions/<lang>.srt once and shows the cue for the current frame.
 * Pure function of the frame; renders nothing when the file is missing or unreadable.
 */
export const Captions: React.FC<{ lang?: string; style?: React.CSSProperties }> = ({ lang, style }) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const [cues, setCues] = useState<Cue[]>([]);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const on = () => setVersion((v) => v + 1);
    window.addEventListener(CAPTIONS_CHANGED_EVENT, on);
    return () => window.removeEventListener(CAPTIONS_CHANGED_EVENT, on);
  }, []);
  useEffect(() => {
    if (!lang || !isLangCode(lang)) return;
    const handle = delayRender(`captions ${lang}`);
    let live = true;
    fetch(staticFile(`captions/${lang}.srt`), { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => { if (live) setCues(parseSrt(t)); })
      .catch(() => {})
      .finally(() => continueRender(handle));
    return () => { live = false; };
  }, [lang, version]);
  const cue = cueAt(cues, frame / fps);
  if (!cue) return null;
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: height * 0.06, pointerEvents: 'none' }}>
      <div style={{
        maxWidth: '82%', padding: '0.3em 0.7em', borderRadius: '0.25em', textAlign: 'center', whiteSpace: 'pre-wrap',
        background: 'rgba(0,0,0,0.65)', color: '#fff', fontFamily: 'system-ui, sans-serif', fontSize: height * 0.045, lineHeight: 1.25,
        ...style,
      }}>{cue.text}</div>
    </AbsoluteFill>
  );
};
