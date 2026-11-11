import { useCallback, useEffect, useRef, useState } from 'react';
import type { Tag } from '../../shared/tags';

export type ChatItem =
  | { kind: 'user'; text: string; tags: Tag[]; local?: number }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; summary: string }
  | { kind: 'approval'; id: string; tool: string; summary: string; answer?: boolean }
  | { kind: 'info'; text: string; error?: boolean }
  | { kind: 'done'; commit: string | null; ok: boolean; seconds: number; files: number; undone?: boolean };

export function tagLabel(t: Tag): string {
  if (t.kind === 'part') return t.instance !== undefined ? `${t.label} #${t.instance}` : t.label;
  if (t.kind === 'scene') return `Scene: ${t.label}`;
  return `${t.start.toFixed(1)}s–${t.end.toFixed(1)}s`;
}

const TOKEN_KEY = 'studio.token';
function studioToken(): string {
  try {
    const t = new URLSearchParams(location.search).get('token');
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    return t ?? sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch { return ''; }
}

export function useChat() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const optimistic = useRef<number | null>(null); // local id of the ask bubble awaiting acceptance
  const nextLocal = useRef(1);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const push = (it: ChatItem) => setItems((cur) => [...cur, it]);
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(studioToken())}`);
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onclose = () => { setConnected(false); if (!closed) timer = setTimeout(connect, 1000); };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        switch (m.type) {
          case 'state':
            setBusy(!!m.working);
            setItems((cur) => {
              const have = new Set(cur.filter((i) => i.kind === 'approval').map((i) => (i as { id: string }).id));
              const add = (m.pendingApprovals as { id: string; tool: string; summary: string }[])
                .filter((a) => !have.has(a.id)).map((a) => ({ kind: 'approval' as const, ...a }));
              return add.length ? [...cur, ...add] : cur;
            });
            break;
          case 'resolved':
            setItems((cur) => cur.map((it) => (it.kind === 'approval' && it.id === m.id && it.answer === undefined ? { ...it, answer: m.allow } : it)));
            break;
          case 'text':
            setItems((cur) => {
              const last = cur[cur.length - 1];
              if (last?.kind === 'assistant') return [...cur.slice(0, -1), { ...last, text: last.text + m.text }];
              return [...cur, { kind: 'assistant', text: m.text }];
            });
            break;
          case 'tool': push({ kind: 'tool', name: m.name, summary: m.summary }); break;
          case 'approval': optimistic.current = null; push({ kind: 'approval', id: m.id, tool: m.tool, summary: m.summary }); break;
          case 'done': optimistic.current = null; setBusy(false); push({ kind: 'done', commit: m.commit, ok: m.ok, seconds: m.seconds, files: m.files }); break;
          case 'error': push({ kind: 'info', text: m.message, error: true }); setBusy(false); break;
          case 'notice':
            if (m.reverted) {
              setBusy(false);
              // The undone turn and every later turn were reverted.
              setItems((cur) => {
                const at = cur.findIndex((it) => it.kind === 'done' && it.commit === m.undone);
                return [...cur.map((it, i) => (at >= 0 && i >= at && it.kind === 'done' ? { ...it, undone: true } : it)), { kind: 'info' as const, text: m.message }];
              });
            } else push({ kind: 'info', text: m.message });
            break;
          case 'busy': {
            const local = optimistic.current;
            optimistic.current = null;
            setBusy(!!m.working);
            setItems((cur) => [...cur.filter((it) => !(it.kind === 'user' && local !== null && it.local === local)), { kind: 'info', text: m.message, error: true }]);
            break;
          }
        }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); wsRef.current?.close(); };
  }, []);

  const send = (msg: unknown) => wsRef.current?.readyState === 1 && wsRef.current.send(JSON.stringify(msg));

  const ask = useCallback((text: string, tags: Tag[]) => {
    const local = nextLocal.current++;
    optimistic.current = local;
    setItems((cur) => [...cur, { kind: 'user', text, tags, local }]);
    setBusy(true);
    send({ type: 'ask', text, tags });
  }, []);
  const approve = useCallback((id: string, allow: boolean) => {
    setItems((cur) => cur.map((it) => (it.kind === 'approval' && it.id === id ? { ...it, answer: allow } : it)));
    send({ type: 'approve', id, allow });
  }, []);
  const cancel = useCallback(() => { send({ type: 'cancel' }); }, []);
  const undo = useCallback((commit: string) => { setBusy(true); send({ type: 'undo', commit }); }, []);

  return { items, busy, connected, ask, approve, undo, cancel };
}
