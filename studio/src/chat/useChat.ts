import { useCallback, useEffect, useRef, useState } from 'react';
import type { Tag } from '../../shared/tags';
import type { ApprovalDetail } from '../../server/approvalDetail';
import { studioToken, WS_UNAUTHORIZED } from '../session';
import { PROJECT_CHANGED } from '../manifest';

export type ChatItem =
  | { kind: 'user'; text: string; tags: Tag[]; local?: number }
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; summary: string }
  | { kind: 'approval'; id: string; tool: string; summary: string; detail?: ApprovalDetail; answer?: boolean }
  | { kind: 'info'; text: string; error?: boolean }
  | { kind: 'done'; commit: string | null; ok: boolean; seconds: number; files: number; undone?: boolean };

export function tagLabel(t: Tag): string {
  if (t.kind === 'part') return t.instance !== undefined ? `${t.label} #${t.instance}` : t.label;
  if (t.kind === 'scene') return `Scene: ${t.label}`;
  if (t.kind === 'asset') return t.path.split('/').pop() ?? t.path;
  return `${t.start.toFixed(1)}s–${t.end.toFixed(1)}s`;
}

export function useChat() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);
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
      ws.onopen = () => { setConnected(true); setAuthFailed(false); };
      ws.onclose = (ev) => {
        setConnected(false);
        // A missing/stale token will never work on retry: say what to do instead of "Connecting…" forever.
        if (ev.code === WS_UNAUTHORIZED) { setAuthFailed(true); return; }
        if (!closed) timer = setTimeout(connect, 1000);
      };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        switch (m.type) {
          case 'state':
            setBusy(!!m.working);
            setItems((cur) => {
              const have = new Set(cur.filter((i) => i.kind === 'approval').map((i) => (i as { id: string }).id));
              const add = (m.pendingApprovals as { id: string; tool: string; summary: string; detail?: ApprovalDetail }[])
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
          // The conversation belonged to the previous project.
          case 'project-changed': optimistic.current = null; setItems([]); setBusy(false); break;
          case 'approval': optimistic.current = null; push({ kind: 'approval', id: m.id, tool: m.tool, summary: m.summary, detail: m.detail }); break;
          case 'done': optimistic.current = null; setBusy(false); window.dispatchEvent(new Event(PROJECT_CHANGED)); push({ kind: 'done', commit: m.commit, ok: m.ok, seconds: m.seconds, files: m.files }); break;
          case 'error': push({ kind: 'info', text: m.message, error: true }); setBusy(false); break;
          case 'notice':
            if (m.reverted) {
              setBusy(false);
              window.dispatchEvent(new Event(PROJECT_CHANGED));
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

  /** False when the socket is down: nothing was sent. */
  const send = (msg: unknown): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };

  const ask = useCallback((text: string, tags: Tag[]) => {
    const local = nextLocal.current++;
    optimistic.current = local;
    setItems((cur) => [...cur, { kind: 'user', text, tags, local }]);
    setBusy(true);
    if (!send({ type: 'ask', text, tags })) {
      setBusy(false);
      setItems((cur) => [...cur.filter((it) => !(it.kind === 'user' && it.local === local)), { kind: 'info', text: 'Not connected to Studio, so your message was not sent.', error: true }]);
    }
  }, []);
  const approve = useCallback((id: string, allow: boolean) => {
    // Never mark the card answered unless the answer actually left: otherwise the server waits on a card the user
    // believes is done. The card stays pending and the answer can be repeated once the socket is back.
    if (!send({ type: 'approve', id, allow })) {
      setItems((cur) => [...cur, { kind: 'info', text: 'Not connected to Studio, so your answer was not sent. Wait for it to reconnect and answer again.', error: true }]);
      return;
    }
    setItems((cur) => cur.map((it) => (it.kind === 'approval' && it.id === id ? { ...it, answer: allow } : it)));
  }, []);
  const cancel = useCallback(() => { send({ type: 'cancel' }); }, []);
  const undo = useCallback((commit: string) => { setBusy(true); send({ type: 'undo', commit }); }, []);

  return { items, busy, connected, authFailed, ask, approve, undo, cancel };
}
