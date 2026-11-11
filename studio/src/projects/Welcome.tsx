import React, { useState } from 'react';
import { MenuBar } from '../menu/MenuBar';
import { AlertDialog, NewProjectDialog } from '../menu/dialogs';
import { useProject } from './useProject';

/** No project open: menu bar plus a centre panel to create one or open an existing one. */
export const Welcome: React.FC<{ error?: string }> = ({ error }) => {
  const p = useProject();
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const busy = p.working ? 'Claude is still working on a request.' : p.rendering ? 'A render is running.' : undefined;
  return (
    <div className="shell welcome-shell">
      <header className="top"><MenuBar /></header>
      <main className="welcome">
        <div className="welcome-card">
          <h1>Studio</h1>
          <p className="muted">An editor for code-driven Remotion videos with Claude.</p>
          {error && <p className="dialog-error" role="alert">{error}</p>}
          <button className="on" disabled={!!busy} title={busy} onClick={() => { void p.refresh(); setCreating(true); }}>New project…</button>
          <h3>Open a project</h3>
          {p.projects.length === 0 && <div className="muted">No projects yet.</div>}
          <ul className="welcome-list">
            {p.projects.map((x) => (
              <li key={x.name}>
                <button disabled={!!busy} title={busy} onClick={async () => { const r = await p.open(x.name); if (!r.ok) setFailed(r.error); }}>
                  <strong>{x.title}</strong> <span className="muted">projects/{x.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </main>
      {creating && <NewProjectDialog existing={p.projects.map((x) => x.name)} onCreate={p.create} onClose={() => setCreating(false)} />}
      {failed && <AlertDialog title="Could not open the project" message={failed} onClose={() => setFailed(null)} />}
    </div>
  );
};
