import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../session';

type Kv = { key: string; value: string };
type Server = {
  name: string; type: 'stdio' | 'http' | 'sse'; enabled: boolean; trusted: boolean;
  command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string>;
  auth?: 'signed_in' | 'signed_out' | 'expired';
};
type Form = { editing: boolean; name: string; type: Server['type']; command: string; args: string; url: string; kv: Kv[]; enabled: boolean; trusted: boolean };

const JSON_HEADERS = { 'content-type': 'application/json' };
const EMPTY: Form = { editing: false, name: '', type: 'stdio', command: '', args: '', url: '', kv: [], enabled: true, trusted: false };
const NAME = /^[a-zA-Z0-9_-]{1,40}$/;

/** One argument per line. */
export const parseArgs = (s: string): string[] => s.split('\n').map((l) => l.trim()).filter(Boolean);
const toRecord = (kv: Kv[]) => Object.fromEntries(kv.filter((r) => r.key.trim()).map((r) => [r.key.trim(), r.value]));

function toForm(s: Server): Form {
  const kv = Object.entries(s.type === 'stdio' ? s.env ?? {} : s.headers ?? {}).map(([key, value]) => ({ key, value }));
  return { editing: true, name: s.name, type: s.type, command: s.command ?? '', args: (s.args ?? []).join('\n'), url: s.url ?? '', kv, enabled: s.enabled, trusted: s.trusted };
}
function toBody(f: Form) {
  const base = { name: f.name, type: f.type, enabled: f.enabled, trusted: f.trusted };
  return f.type === 'stdio'
    ? { ...base, command: f.command, args: parseArgs(f.args), env: toRecord(f.kv) }
    : { ...base, url: f.url, headers: toRecord(f.kv) };
}

/** MCP server list and editor; shown in the Settings dialog's MCP servers tab. `onBusy` lets the dialog lock while a request runs. */
export const McpPanel: React.FC<{ onClose(): void; onBusy?(busy: boolean): void }> = ({ onClose, onBusy }) => {
  const [servers, setServers] = useState<Server[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);

  const call = useCallback(async (path: string, init?: RequestInit): Promise<any | null> => {
    setBusy(true); setError(null);
    try {
      const r = await api(path, init);
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setError(body.error ?? 'Request failed.'); return null; }
      return body;
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return null; }
    finally { setBusy(false); }
  }, []);

  useEffect(() => { void call('/api/mcp').then((b) => b && setServers(b.servers)); }, [call]);

  // After the sign-in popup finishes (it posts a message) or the user comes back to this window, refresh the status.
  useEffect(() => {
    const refetch = () => { void api('/api/mcp').then((r) => r.json()).then((b) => b?.servers && setServers(b.servers)).catch(() => {}); };
    const onMsg = (e: MessageEvent) => { if (e.origin === location.origin && e.data?.type === 'studio-mcp-auth') refetch(); };
    window.addEventListener('message', onMsg);
    window.addEventListener('focus', refetch);
    return () => { window.removeEventListener('message', onMsg); window.removeEventListener('focus', refetch); };
  }, []);

  const signIn = async (s: Server) => {
    const b = await call(`/api/mcp/${encodeURIComponent(s.name)}/auth`, { method: 'POST' });
    if (!b) return;
    if (b.authorizeUrl) window.open(b.authorizeUrl, 'studio-mcp-auth', 'width=520,height=720');
    else void call('/api/mcp').then((l) => l && setServers(l.servers));
  };
  const signOut = (s: Server) => mutate(`/api/mcp/${encodeURIComponent(s.name)}/auth`, { method: 'DELETE' });

  const mutate = async (path: string, init: RequestInit) => {
    const b = await call(path, init);
    if (b) setServers(b.servers);
    return !!b;
  };
  const flag = (s: Server, patch: { enabled?: boolean; trusted?: boolean }) =>
    mutate(`/api/mcp/${encodeURIComponent(s.name)}/flags`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(patch) });
  const save = async () => {
    if (!form) return;
    const ok = form.editing
      ? await mutate(`/api/mcp/${encodeURIComponent(form.name)}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(toBody(form)) })
      : await mutate('/api/mcp', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(toBody(form)) });
    if (ok) setForm(null);
  };
  const remove = async (name: string) => {
    if (await mutate(`/api/mcp/${encodeURIComponent(name)}`, { method: 'DELETE' })) setConfirmDel(null);
  };

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const setKv = (i: number, patch: Partial<Kv>) => setForm((f) => (f ? { ...f, kv: f.kv.map((r, j) => (j === i ? { ...r, ...patch } : r)) } : f));
  const nameErr = form && !form.editing && form.name && (!NAME.test(form.name) || form.name.includes('__') ? 'Use letters, digits, "_" and "-".' : servers?.some((s) => s.name === form.name) ? 'Already exists.' : null);
  const valid = !!form && NAME.test(form.name) && !form.name.includes('__') && !nameErr && (form.type === 'stdio' ? !!form.command.trim() : !!form.url.trim());

  return (
      <div className="dialog-form">
        <div className="dialog-hint">
          A stdio server runs a local command with your user's privileges. Tool calls from a server ask for your approval,
          unless you mark it <strong>trusted</strong>, which skips approvals for all of its tools. Values of environment variables
          and headers are stored in your per-user Studio config folder (outside the project, not committed, not readable by Claude) and are shown masked.
        </div>
        {!form && (
          <>
            {servers && !servers.length && <div className="dialog-hint">No MCP servers yet.</div>}
            {servers?.map((s) => (
              <div className="cap-bar" key={s.name}>
                <strong>{s.name}</strong>
                <span className="muted">{s.type === 'stdio' ? `${s.command} ${(s.args ?? []).join(' ')}` : s.url}</span>
                <label className="cap-check"><span><input type="checkbox" checked={s.enabled} disabled={busy} onChange={(e) => void flag(s, { enabled: e.target.checked })} /> Enabled</span></label>
                <label className="cap-check"><span><input type="checkbox" checked={s.trusted} disabled={busy} onChange={(e) => void flag(s, { trusted: e.target.checked })} /> Trusted</span></label>
                {s.type !== 'stdio' && (
                  <>
                    <span className="muted">{s.auth === 'signed_in' ? 'Signed in' : s.auth === 'expired' ? 'Sign-in expired' : 'Signed out'}</span>
                    {s.auth === 'signed_in' || s.auth === 'expired'
                      ? <button disabled={busy} onClick={() => void signOut(s)}>Sign out</button>
                      : null}
                    {s.auth !== 'signed_in' && <button disabled={busy} onClick={() => void signIn(s)}>Sign in</button>}
                  </>
                )}
                <button disabled={busy} onClick={() => { setError(null); setConfirmDel(null); setForm(toForm(s)); }}>Edit</button>
                {confirmDel === s.name ? (
                  <>
                    <span>Delete "{s.name}"?</span>
                    <button className="on" disabled={busy} onClick={() => void remove(s.name)}>Yes, delete</button>
                    <button disabled={busy} onClick={() => setConfirmDel(null)}>Cancel</button>
                  </>
                ) : <button disabled={busy} onClick={() => setConfirmDel(s.name)}>Delete</button>}
              </div>
            ))}
          </>
        )}
        {form && (
          <>
            <div className="cap-bar">
              <label>Name<input value={form.name} disabled={form.editing} aria-invalid={!!nameErr} onChange={(e) => set({ name: e.target.value })} /></label>
              <label>Type
                <select value={form.type} disabled={form.editing} onChange={(e) => set({ type: e.target.value as Server['type'], kv: [] })}>
                  <option value="stdio">stdio (local command)</option>
                  <option value="http">http</option>
                  <option value="sse">sse</option>
                </select>
              </label>
              <label className="cap-check"><span><input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Enabled</span></label>
              <label className="cap-check"><span><input type="checkbox" checked={form.trusted} onChange={(e) => set({ trusted: e.target.checked })} /> Trusted (skip approvals)</span></label>
            </div>
            {nameErr && <div className="dialog-hint bad">{nameErr}</div>}
            {form.type === 'stdio' ? (
              <>
                <label>Command<input value={form.command} placeholder="npx" onChange={(e) => set({ command: e.target.value })} /></label>
                <label>Arguments (one per line)<textarea rows={3} value={form.args} onChange={(e) => set({ args: e.target.value })} /></label>
              </>
            ) : (
              <label>URL<input value={form.url} placeholder="https://example.com/mcp" onChange={(e) => set({ url: e.target.value })} /></label>
            )}
            <div>{form.type === 'stdio' ? 'Environment variables' : 'Headers'}</div>
            {form.kv.map((r, i) => (
              <div className="cap-bar" key={i}>
                <input aria-label="Key" value={r.key} placeholder={form.type === 'stdio' ? 'NAME' : 'Authorization'} onChange={(e) => setKv(i, { key: e.target.value })} />
                <input aria-label="Value" type="password" autoComplete="off" value={r.value} onChange={(e) => setKv(i, { value: e.target.value })} />
                <button onClick={() => set({ kv: form.kv.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <div className="cap-bar"><button onClick={() => set({ kv: [...form.kv, { key: '', value: '' }] })}>Add row</button></div>
            {form.editing && <div className="dialog-hint">A value shown as ******** keeps the stored secret; type a new value to replace it.</div>}
          </>
        )}
        {error && <div className="dialog-error">{error}</div>}
        <div className="dialog-buttons">
          {form ? (
            <>
              <button disabled={busy} onClick={() => { setForm(null); setError(null); }}>Back</button>
              <button className="on" disabled={busy || !valid} onClick={() => void save()}>{form.editing ? 'Save' : 'Add server'}</button>
            </>
          ) : (
            <>
              <button onClick={onClose} disabled={busy}>Close</button>
              <button className="on" disabled={busy || !servers} onClick={() => { setError(null); setForm({ ...EMPTY }); }}>Add server</button>
            </>
          )}
        </div>
      </div>
  );
};
