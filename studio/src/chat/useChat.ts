import { useCallback, useEffect, useRef, useState } from 'react';
import type { Tag } from '../../shared/tags';
import type { ApprovalDetail } from '../../server/approvalDetail';
import type { ContextUsage } from '../../shared/contextUsage';
import { api, studioToken, WS_UNAUTHORIZED } from '../session';
import { downscaleImage, type Pending } from './attachments';
import { PROJECT_CHANGED } from '../manifest';

export type SentAttachment = { name: string; kind: string; previewUrl?: string };
export type ChatInfo = { id: string; title: string; updatedAt: number };

export type ChatItem =
  | { kind: 'user'; text: string; tags: Tag[]; attachments?: SentAttachment[] }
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

/** Pure: the latest context usage in a live message or a replayed history (null for an empty history). */
export function applyContext(cur: ContextUsage | null, m: any): ContextUsage | null {
  if (m.type === 'context') return m.usage as ContextUsage;
  if (m.type === 'history') return (m.events as any[]).reduce<ContextUsage | null>((acc, e) => (e.type === 'context' ? e.usage : acc), null);
  if (m.type === 'project-changed') return null;
  return cur;
}

/** Pure: folds one server message into the chat items (live messages and replayed history alike). */
export function applyEvent(cur: ChatItem[], m: any): ChatItem[] {
  switch (m.type) {
    case 'user': return [...cur, { kind: 'user', text: m.text, tags: m.tags ?? [], ...(m.attachments?.length ? { attachments: m.attachments } : {}) }];
    case 'state': {
      const have = new Set(cur.filter((i) => i.kind === 'approval').map((i) => (i as { id: string }).id));
      const add = (m.pendingApprovals as { id: string; tool: string; summary: string; detail?: ApprovalDetail }[])
        .filter((a) => !have.has(a.id)).map((a) => ({ kind: 'approval' as const, ...a }));
      return add.length ? [...cur, ...add] : cur;
    }
    case 'resolved': return cur.map((it) => (it.kind === 'approval' && it.id === m.id && it.answer === undefined ? { ...it, answer: m.allow } : it));
    case 'text': {
      const last = cur[cur.length - 1];
      if (last?.kind === 'assistant') return [...cur.slice(0, -1), { ...last, text: last.text + m.text }];
      return [...cur, { kind: 'assistant', text: m.text }];
    }
    case 'tool': return [...cur, { kind: 'tool', name: m.name, summary: m.summary }];
    case 'approval': return cur.some((it) => it.kind === 'approval' && it.id === m.id) ? cur : [...cur, { kind: 'approval', id: m.id, tool: m.tool, summary: m.summary, detail: m.detail }];
    case 'done': return [...cur, { kind: 'done', commit: m.commit, ok: m.ok, seconds: m.seconds, files: m.files }];
    case 'error': case 'busy': return [...cur, { kind: 'info', text: m.message, error: true }];
    case 'notice':
      if (m.reverted) {
        // The undone turn and every later turn were reverted.
        const at = cur.findIndex((it) => it.kind === 'done' && it.commit === m.undone);
        return [...cur.map((it, i) => (at >= 0 && i >= at && it.kind === 'done' ? { ...it, undone: true } : it)), { kind: 'info' as const, text: m.message }];
      }
      return [...cur, { kind: 'info', text: m.message }];
    case 'history': return (m.events as unknown[]).reduce<ChatItem[]>((acc, e) => applyEvent(acc, e), []);
    default: return cur;
  }
}

async function upload(p: Pending): Promise<string> {
  const body = p.kind === 'image' ? await downscaleImage(p.blob) : p.blob;
  const r = await api(`/api/attachments?name=${encodeURIComponent(p.name)}`, { method: 'POST', body });
  const j = await r.json().catch(() => null) as { id?: string; error?: string } | null;
  if (r.ok && j?.id) return j.id;
  // Express answers an over-limit body with an HTML 413.
  throw new Error(j?.error ?? `${p.name} is too large`);
}

export function useChat() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [chats, setChats] = useState<ChatInfo[]>([]);
  const [currentChat, setCurrentChat] = useState<string | null>(null);
  const [context, setContext] = useState<ContextUsage | null>(null);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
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
        setContext((cur) => applyContext(cur, m));
        switch (m.type) {
          case 'state': setBusy(!!m.working); break;
          case 'chats': setChats(m.chats); setCurrentChat(m.current); return;
          // The server sends the new chat's history after the project changed.
          case 'project-changed': setItems([]); setBusy(false); return;
          case 'done': setBusy(false); window.dispatchEvent(new Event(PROJECT_CHANGED)); break;
          case 'error': setBusy(false); break;
          case 'busy': setBusy(!!m.working); break;
          case 'notice': if (m.reverted) { setBusy(false); window.dispatchEvent(new Event(PROJECT_CHANGED)); } break;
        }
        setItems((cur) => applyEvent(cur, m));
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

  /** Resolves true when the message was handed to the socket; false leaves the draft for the caller to keep. */
  const ask = useCallback(async (text: string, tags: Tag[], attachments: Pending[] = [], model = '', approveMode = 'ask'): Promise<boolean> => {
    const info = (t: string) => setItems((cur) => [...cur, { kind: 'info', text: t, error: true }]);
    setBusy(true);
    let ids: string[] = [];
    if (attachments.length) {
      try {
        ids = await Promise.all(attachments.map(upload));
      } catch (e) {
        setBusy(false);
        info(e instanceof Error ? e.message : 'Could not upload the attachments');
        return false;
      }
    }
    // The user bubble arrives as the server's broadcast `user` event.
    if (!send({ type: 'ask', text, tags, approveMode, ...(model ? { model } : {}), ...(ids.length ? { attachments: ids } : {}) })) {
      setBusy(false);
      info('Not connected to Studio, so your message was not sent.');
      return false;
    }
    return true;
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
  const newChat = useCallback(() => { send({ type: 'new-chat' }); }, []);
  const openChat = useCallback((id: string) => { send({ type: 'open-chat', id }); }, []);
  const deleteChat = useCallback((id: string) => { send({ type: 'delete-chat', id }); }, []);

  return { items, context, busy, connected, authFailed, chats, currentChat, ask, approve, undo, cancel, newChat, openChat, deleteChat };
}
