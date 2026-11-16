import React, { useEffect, useState } from 'react';
import { etaText, useRender } from './useRender';

/** Render progress, result and error panels (preview toolbar). Render actions live in the Render menu. */
export const RenderControls: React.FC = () => {
  const r = useRender();
  const [, tick] = useState(0);
  useEffect(() => {
    if (r.running !== 'render') return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [r.running]);

  const pct = r.total ? Math.floor((r.done / r.total) * 100) : 0;
  if (!r.running && !r.outputPath && !r.notice && !r.error) return null;
  return (
    <div className="render-controls">
      <div className="render-row">
        {r.running === 'still' && <span className="render-pct">Rendering still…</span>}
        {r.running === 'render' && (
          <>
            <div className="progress" role="progressbar" aria-label="Render progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="render-pct">{pct}% {etaText(r.done, r.total, r.startedAt)}</span>
            <button onClick={r.cancel}>Cancel</button>
          </>
        )}
      </div>
      {r.outputPath && <div className="render-ok">Render finished: <code>{r.outputPath}</code> <button onClick={r.dismissResult}>OK</button></div>}
      {r.notice && <div className="render-note">{r.notice} <button onClick={r.dismissResult}>OK</button></div>}
      {r.error && (
        <div className="render-error" role="alert">
          <strong>{r.error.reason}</strong>
          {r.error.stderrTail && <pre>{r.error.stderrTail}</pre>}
          <button onClick={r.dismissResult}>Dismiss</button>
        </div>
      )}
    </div>
  );
};

/** Final-quality PNG shown over the preview until dismissed. */
export const StillOverlay: React.FC = () => {
  const r = useRender();
  if (!r.stillUrl) return null;
  return (
    <div className="still-overlay">
      <img src={r.stillUrl} alt="Final still" />
      <button className="still-close" onClick={r.dismissStill}>Dismiss final still</button>
    </div>
  );
};
