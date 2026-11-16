import { useState } from 'react';
import { cacheHitRate, contextRows, formatTokens, type ContextUsage } from '../../shared/contextUsage';

/** Collapsible "Context" card: how much of the agent's context window this chat uses (numbers come from the SDK). */
export function ContextUsageView({ usage }: { usage: ContextUsage | null }) {
  const [open, setOpen] = useState(false);
  const rows = usage ? contextRows(usage) : [];
  return (
    <div className="ctx">
      <button aria-expanded={open} onClick={() => setOpen(!open)}>Context {open ? '▾' : '▸'}</button>
      {open && (usage ? (
        <div className="ctx-body">
          <div className="ctx-sum"><span>{Math.round(usage.percentage)}% used</span><span>{formatTokens(usage.total)} / {formatTokens(usage.window)}</span></div>
          {usage.cache && (
            <div className="ctx-sum" title="Last turn: tokens read from / written to the prompt cache">
              <span>Cache: {Math.round(cacheHitRate(usage.cache) * 100)}% hit</span>
              <span>{formatTokens(usage.cache.cacheRead)} read · {formatTokens(usage.cache.cacheWrite)} written</span>
            </div>
          )}
          <div className="ctx-bar">
            {rows.map((r, i) => <div key={i} title={r.name} style={{ width: `${r.percent}%`, background: r.color }} />)}
          </div>
          <div className="ctx-list">
            {rows.map((r, i) => (
              <div key={i} className="ctx-row">
                <span className="sq" style={{ background: r.color }} />
                <span className="nm">{r.name}</span>
                <span className="num">{formatTokens(r.tokens)} · {r.percent}%</span>
              </div>
            ))}
          </div>
        </div>
      ) : <div className="ctx-body muted">No usage yet</div>)}
    </div>
  );
}
