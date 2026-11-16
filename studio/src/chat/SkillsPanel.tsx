import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, studioToken, WS_UNAUTHORIZED } from '../session';
import type { SkillInfo } from '../../server/skills';

const PROJECT_CHANGED = 'project-changed';

async function call(path: string, body?: unknown): Promise<void> {
  const r = await api(path, body === undefined ? { method: 'POST' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Request failed (${r.status})`);
}

const skillUrl = (s: Pick<SkillInfo, 'name' | 'scope'>, action: string) =>
  `/api/skills/${encodeURIComponent(s.name)}/${action}${s.scope === 'global' ? '?scope=global' : ''}`;
const key = (s: SkillInfo) => `${s.scope}:${s.name}`;

/**
 * Project and global skills (global: repo-root .studio/skills, shared by every project): toggle, add (paste or .md
 * file) and delete. Enabled skills are added to each request; a project skill hides a global one of the same name.
 */
export const SkillsPanel: React.FC = () => {
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [global, setGlobal] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    try {
      const r = await api('/api/skills');
      setSkills(r.ok ? await r.json() : []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    void reload();
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    let ws: WebSocket | undefined;
    const connect = () => {
      ws = new WebSocket(`ws://${location.host}/ws?token=${encodeURIComponent(studioToken())}`);
      ws.onopen = () => { void reload(); };
      ws.onclose = (ev) => { if (!closed && ev.code !== WS_UNAUTHORIZED) timer = setTimeout(connect, 1000); };
      ws.onmessage = (ev) => {
        try { const m = JSON.parse(ev.data); if (m.type === 'skills-changed' || m.type === PROJECT_CHANGED) void reload(); } catch { /* ignore */ }
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws?.close(); };
  }, [reload]);

  const act = async (fn: () => Promise<void>) => {
    setError('');
    try { await fn(); await reload(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const loadFile = async (f: File) => {
    const text = await f.text();
    setContent(text);
    if (!name.trim()) {
      const m = /^---\r?\n[\s\S]*?^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m.exec(text);
      if (m) setName(m[1]);
    }
  };

  const add = () => act(async () => {
    await call(global ? '/api/skills?scope=global' : '/api/skills', { name: name.trim(), content });
    setName('');
    setContent('');
  });

  return (
    <div className="skills">
      <button aria-expanded={open} onClick={() => setOpen(!open)}>Skills ({skills.filter((s) => s.enabled && !s.overridden).length}/{skills.length})</button>
      {open && (
        <div className="skills-panel">
          {skills.length === 0 && <div className="muted">No skills yet. Enabled skills are added to every request.</div>}
          {skills.map((s) => (
            <div key={key(s)} className="skill-row">
              <label title={s.overridden ? 'Hidden by the project skill of the same name.' : s.description}>
                <input type="checkbox" checked={s.enabled} onChange={(e) => act(() => call(skillUrl(s, 'enabled'), { enabled: e.target.checked }))} />
                {' '}<b style={s.overridden ? { textDecoration: 'line-through' } : undefined}>{s.name}</b>
                {s.scope === 'global' && <span className="muted"> [global]</span>}
                {' '}<span className="muted">{s.description}</span>
              </label>
              {confirm === key(s)
                ? <span><button className="danger" onClick={() => { setConfirm(null); void act(() => call(skillUrl(s, 'delete'))); }}>Delete?</button><button onClick={() => setConfirm(null)}>Keep</button></span>
                : <button aria-label={`Delete ${s.scope === 'global' ? 'global ' : ''}${s.name}`} onClick={() => setConfirm(key(s))}>×</button>}
            </div>
          ))}
          <input aria-label="Skill name" value={name} placeholder="skill-name" onChange={(e) => setName(e.target.value)} />
          <textarea aria-label="SKILL.md content" value={content} placeholder="SKILL.md content (optional frontmatter: name, description)" onChange={(e) => setContent(e.target.value)} />
          <div className="row">
            <input ref={fileRef} type="file" accept=".md,text/markdown" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadFile(f); }} />
            <label title="Global skills live in the repo-root .studio/skills and apply to every project."><input type="checkbox" checked={global} onChange={(e) => setGlobal(e.target.checked)} /> Global</label>
            <button onClick={() => fileRef.current?.click()}>Load file…</button>
            <button className="on" disabled={!name.trim() || !content.trim()} onClick={add}>Add skill</button>
          </div>
          {error && <div className="att-errors" role="alert">{error}</div>}
        </div>
      )}
    </div>
  );
};
