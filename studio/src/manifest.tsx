import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { StudioManifest } from '@studio/contract';
import { AuthError, api } from './session';
import { Welcome } from './projects/Welcome';

type Boot = { manifest: StudioManifest; previewOrigin: string; project: string };
type Loaded = Boot | { manifest: null; previewOrigin: string; project: null };
const Ctx = createContext<Boot | null>(null);

/**
 * Raised on the window when the project changed (agent turn done / undo / another project opened): the manifest is
 * re-read from studio.json.
 */
export const PROJECT_CHANGED = 'studio:project-changed';

/**
 * Loads studio.json (as data, via /api/manifest) and the preview address. The shell never imports project code:
 * the project only runs inside the sandboxed preview iframe. With no project open it shows the Welcome screen;
 * the children are remounted per project (fresh player, chat and preview iframe).
 */
export const ManifestProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [boot, setBoot] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    let project: string | null | undefined;
    try {
      const c = await api('/api/config');
      const cj = await c.json();
      project = cj.project ?? null;
      if (project === null) { setBoot({ manifest: null, previewOrigin: cj.previewOrigin, project: null }); setError(null); return; }
      const m = await api('/api/manifest');
      const mj = await m.json();
      if (!m.ok) throw new Error(mj.error ?? 'Could not read studio.json.');
      setBoot({ manifest: mj, previewOrigin: cj.previewOrigin, project: project as string });
      setError(null);
    } catch (e) {
      // Keep showing the last good manifest on a refresh failure of the same project (e.g. studio.json mid-edit);
      // never show another project's manifest under the new one's name.
      const msg = e instanceof AuthError ? e.message : e instanceof Error ? e.message : String(e);
      setBoot((cur) => {
        if (cur && (project === undefined || cur.project === project)) return cur;
        setError(msg);
        return null;
      });
    }
  }, []);

  useEffect(() => {
    void load();
    const on = () => { void load(); };
    window.addEventListener(PROJECT_CHANGED, on);
    return () => window.removeEventListener(PROJECT_CHANGED, on);
  }, [load]);

  if (!boot) return error ? <Welcome error={error} /> : <div className="boot">Loading…</div>;
  if (boot.project === null) return <Welcome />;
  return <Ctx.Provider value={boot}><React.Fragment key={boot.project}>{children}</React.Fragment></Ctx.Provider>;
};

/** Folder name of the open project (under projects/). */
export const useProjectName = (): string => {
  const v = useContext(Ctx);
  if (!v) throw new Error('ManifestProvider missing');
  return v.project;
};
export const useManifest = (): StudioManifest => {
  const v = useContext(Ctx);
  if (!v) throw new Error('ManifestProvider missing');
  return v.manifest;
};
export const usePreviewOrigin = (): string => {
  const v = useContext(Ctx);
  if (!v) throw new Error('ManifestProvider missing');
  return v.previewOrigin;
};
