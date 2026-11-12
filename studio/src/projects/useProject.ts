import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, studioToken, WS_UNAUTHORIZED } from '../session';
import { PROJECT_CHANGED } from '../manifest';
import { clearTags } from '../tags/store';
import type { ProjectInfo } from '../menu/menuModel';

export type Result = { ok: true } | { ok: false; error: string };

export type ProjectApi = {
  /** Name of the open project (folder under projects/), null when none is open, undefined until known. */
  project: string | null | undefined;
  projects: ProjectInfo[];
  /** Claude turn running (as far as this tab can tell from the socket). */
  working: boolean;
  /** A render or final still running in the open project. */
  rendering: boolean;
  open(name: string): Promise<Result>;
  create(name: string, title: string): Promise<Result>;
  close(): Promise<Result>;
  refresh(): Promise<void>;
  undoLast(): boolean;
};

const Ctx = createContext<ProjectApi | null>(null);

async function post(url: string, body?: unknown): Promise<Result> {
  try {
    const r = await api(url, body === undefined ? { method: 'POST' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) return { ok: true };
    const j = await r.json().catch(() => ({}));
    return { ok: false, error: typeof j.error === 'string' ? j.error : `Request failed (${r.status}).` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Which project is open, the list of projects, and the busy state the menu needs. Owns one socket that follows
 * `project-changed`: a switch clears tags and re-reads the manifest (the shell below
 * ManifestProvider is remounted per project, which reloads the preview iframe and empties the chat; the saved frame is keyed by project, so it starts at 0).
 */
export const ProjectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [project, setProject] = useState<string | null | undefined>(undefined);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [working, setWorking] = useState(false);
  const [renderRunning, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const rendering = renderRunning || exporting;
  const current = useRef<string | null | undefined>(undefined);
  const wsRef = useRef<WebSocket | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r = await api('/api/projects');
      if (r.ok) setProjects(await r.json());
    } catch { /* keep the last list */ }
  }, []);

  /** Idempotent: called by the socket and by successful open/new/close requests. */
  const changed = useCallback((name: string | null) => {
    const first = current.current === undefined;
    if (current.current === name) return;
    current.current = name;
    setProject(name);
    if (!first) {
      clearTags();
      window.dispatchEvent(new Event(PROJECT_CHANGED));
    }
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const sync = async () => {
      try {
        const r = await api('/api/config');
        if (r.ok) changed((await r.json()).project ?? null);
      } catch { /* the socket retry will try again */ }
    };
    const connect = () => {
      const ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(studioToken())}`);
      wsRef.current = ws;
      ws.onopen = () => { void sync(); };
      ws.onclose = (ev) => { if (!closed && ev.code !== WS_UNAUTHORIZED) timer = setTimeout(connect, 1000); };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        switch (m.type) {
          case 'project-changed': setWorking(false); setRendering(false); setExporting(false); changed(m.name ?? null); break;
          case 'files-changed': window.dispatchEvent(new Event(PROJECT_CHANGED)); break;
          case 'state': setWorking(!!m.working); break;
          case 'busy': setWorking(!!m.working); break;
          case 'text': case 'tool': case 'approval': setWorking(true); break;
          case 'done': case 'error': case 'notice': setWorking(false); break;
          case 'render-state': setRendering(m.running !== null); break;
          case 'export-state': setExporting(!!m.running); break;
        }
      };
    };
    void sync();
    connect();
    return () => { closed = true; clearTimeout(timer); wsRef.current?.close(); };
  }, [changed]);

  const open = useCallback(async (name: string) => {
    const r = await post('/api/project/open', { name });
    if (r.ok) changed(name);
    return r;
  }, [changed]);
  const create = useCallback(async (name: string, title: string) => {
    const r = await post('/api/project/new', title ? { name, title } : { name });
    if (r.ok) changed(name);
    else void refresh();
    return r;
  }, [changed, refresh]);
  const close = useCallback(async () => {
    const r = await post('/api/project/close');
    if (r.ok) changed(null);
    return r;
  }, [changed]);
  const undoLast = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify({ type: 'undo-last' }));
    setWorking(true);
    return true;
  }, []);

  const value = useMemo<ProjectApi>(() => ({ project, projects, working, rendering, open, create, close, refresh, undoLast }),
    [project, projects, working, rendering, open, create, close, refresh, undoLast]);
  return React.createElement(Ctx.Provider, { value }, children);
};

export function useProject(): ProjectApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useProject needs <ProjectProvider>');
  return v;
}
