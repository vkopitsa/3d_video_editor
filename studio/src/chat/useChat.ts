import { useCallback, useEffect, useRef, useState } from 'react';
import type { Tag } from '../../shared/tags';

export type ChatItem =
  | { kind: 'user'; text: string; tags: Tag[] }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; summary: string }
  | { kind: 'approval'; id: string; tool: string; summary: string; answer?: boolean }
  | { kind: 'info'; text: string; error?: boolean }
  | { kind: 'done'; commit: string | null; ok: boolean; seconds: number; files: number };

export function tagLabel(t: Tag): string {
  if (t.kind === 'part') return t.instance !== undefined ? `${t.label} #${t.instance}` : t.label;
  if (t.kind === 'scene') return `Scene: ${t.label}`;
  return `${t.start.toFixed(1)}s–${t.end.toFixed(1)}s`;
}

export function useChat() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const push = (it: ChatItem) => setItems((cur) => [...cur, it]);
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onclose = () => { setConnected(false); setBusy(false); if (!closed) timer = setTimeout(connect, 1000); };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        switch (m.type) {
          case 'text':
            setItems((cur) => {
              const last = cur[cur.length - 1];
              if (last?.kind === 'assistant') return [...cur.slice(0, -1), { ...last, text: last.text + m.text }];
              return [...cur, { kind: 'assistant', text: m.text }];
            });
            break;
          case 'tool': push({ kind: 'tool', name: m.name, summary: m.summary }); break;
          case 'approval': push({ kind: 'approval', id: m.id, tool: m.tool, summary: m.summary }); break;
          case 'done': setBusy(false); push({ kind: 'done', commit: m.commit, ok: m.ok, seconds: m.seconds, files: m.files }); break;
          case 'error': push({ kind: 'info', text: m.message, error: true }); setBusy(false); break;
          case 'notice': push({ kind: 'info', text: m.message }); if (m.reverted) setBusy(false); break;
          case 'busy': push({ kind: 'info', text: m.message, error: true }); break;
        }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); wsRef.current?.close(); };
  }, []);

  const send = (msg: unknown) => wsRef.current?.readyState === 1 && wsRef.current.send(JSON.stringify(msg));

  const ask = useCallback((text: string, tags: Tag[]) => {
    setItems((cur) => [...cur, { kind: 'user', text, tags }]);
    setBusy(true);
    send({ type: 'ask', text, tags });
  }, []);
  const approve = useCallback((id: string, allow: boolean) => {
    setItems((cur) => cur.map((it) => (it.kind === 'approval' && it.id === id ? { ...it, answer: allow } : it)));
    send({ type: 'approve', id, allow });
  }, []);
  const undo = useCallback((commit: string) => { setBusy(true); send({ type: 'undo', commit }); }, []);

  return { items, busy, connected, ask, approve, undo };
}
