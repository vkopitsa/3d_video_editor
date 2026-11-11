import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type RenderUi = {
  running: 'render' | 'still' | null;
  done: number;
  total: number;
  startedAt?: number;
  outputPath: string | null;
  error: { reason: string; stderrTail: string } | null;
  notice: string | null;
  stillUrl: string | null;
  startRender(frames?: string): void;
  cancel(): void;
  finalStill(frame: number): void;
  dismissStill(): void;
  dismissResult(): void;
};

const Ctx = createContext<RenderUi | null>(null);

const TOKEN_KEY = 'studio.token';
const token = () => { try { return sessionStorage.getItem(TOKEN_KEY) ?? new URLSearchParams(location.search).get('token') ?? ''; } catch { return ''; } };

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, string> }> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-studio-token': token() },
    body: JSON.stringify(body),
  });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}

export const RenderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [s, setS] = useState<{ running: 'render' | 'still' | null; done: number; total: number; startedAt?: number }>({ running: null, done: 0, total: 0 });
  const [outputPath, setOutputPath] = useState<string | null>(null);
  const [error, setError] = useState<RenderUi['error']>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stillUrl, setStillUrl] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(token())}`);
      wsRef.current = ws;
      ws.onclose = () => { if (!closed) timer = setTimeout(connect, 1000); };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        switch (m.type) {
          case 'render-state': setS({ running: m.running, done: m.done, total: m.total, startedAt: m.startedAt }); break;
          case 'render-progress': setS((c) => ({ ...c, done: m.done, total: m.total })); break;
          case 'render-done': setOutputPath(m.path); break;
          case 'render-failed': setError({ reason: m.reason, stderrTail: m.stderrTail }); break;
          case 'render-cancelled': setNotice('Render cancelled. Finished chunks are kept, so the next render can resume.'); break;
          case 'busy': setNotice(m.message); break;
        }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); wsRef.current?.close(); };
  }, []);

  const startRender = useCallback((frames?: string) => {
    setOutputPath(null); setError(null); setNotice(null);
    void post('/api/render', frames ? { frames } : {}).then((r) => { if (!r.ok) setNotice(r.data.error ?? 'Could not start the render.'); });
  }, []);
  const cancel = useCallback(() => { if (wsRef.current?.readyState === 1) wsRef.current.send(JSON.stringify({ type: 'cancel-render' })); }, []);
  const finalStill = useCallback((frame: number) => {
    setError(null); setNotice(null);
    void post('/api/still', { frame }).then((r) => {
      if (r.ok) setStillUrl(r.data.url);
      else setError({ reason: 'Final still failed', stderrTail: r.data.error ?? '' });
    });
  }, []);

  const value = useMemo<RenderUi>(() => ({
    ...s, outputPath, error, notice, stillUrl, startRender, cancel, finalStill,
    dismissStill: () => setStillUrl(null),
    dismissResult: () => { setOutputPath(null); setError(null); setNotice(null); },
  }), [s, outputPath, error, notice, stillUrl, startRender, cancel, finalStill]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useRender(): RenderUi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRender needs <RenderProvider>');
  return v;
}

export function etaText(done: number, total: number, startedAt: number | undefined, now = Date.now()): string {
  if (!startedAt || done <= 0 || total <= done) return '';
  const sec = Math.round(((now - startedAt) / done) * (total - done) / 1000);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
  return h ? `${h}h ${m}m left` : m ? `${m}m ${r}s left` : `${r}s left`;
}
