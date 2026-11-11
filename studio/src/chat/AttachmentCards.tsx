import React from 'react';
import type { SentAttachment } from './useChat';

const ICON: Record<string, string> = { pdf: '📄', text: '📝', image: '🖼' };

const Card: React.FC<{ a: SentAttachment; onRemove?: () => void }> = ({ a, onRemove }) => (
  <div className={`att-card${a.previewUrl ? ' has-thumb' : ''}`} title={a.name}>
    {a.previewUrl ? <img src={a.previewUrl} alt={a.name} /> : <span className="att-icon">{ICON[a.kind] ?? '📎'}</span>}
    <span className="att-name">{a.name}</span>
    {onRemove && <button aria-label={`Remove ${a.name}`} onClick={onRemove}>✕</button>}
  </div>
);

export const AttachmentCards: React.FC<{ items: SentAttachment[]; onRemove?: (i: number) => void }> = ({ items, onRemove }) => (
  <div className="att-cards">
    {items.map((a, i) => <Card key={i} a={a} onRemove={onRemove && (() => onRemove(i))} />)}
  </div>
);
