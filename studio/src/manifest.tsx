import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { StudioManifest } from '@studio/contract';
import { AuthError, api } from './session';

type Boot = { manifest: StudioManifest; previewOrigin: string };
const Ctx = createContext<Boot | null>(null);

/** Raised on the window when the project changed (agent turn done / undo): the manifest is re-read from studio.json. */
export const PROJECT_CHANGED = 'studio:project-changed';

/**
 * Loads studio.json (as data, via /api/manifest) and the preview address. The shell never imports project code:
 * the project only runs inside the sandboxed preview iframe.
 */
export const ManifestProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([api('/api/manifest'), api('/api/config')]);
      const mj = await m.json();
      if (!m.ok) throw new Error(mj.error ?? 'Could not read studio.json.');
      const cj = await c.json();
      setBoot({ manifest: mj, previewOrigin: cj.previewOrigin });
      setError(null);
    } catch (e) {
      // Keep showing the last good manifest on a refresh failure (e.g. studio.json mid-edit).
      setBoot((cur) => { if (!cur) setError(e instanceof AuthError ? e.message : e instanceof Error ? e.message : String(e)); return cur; });
    }
  }, []);

  useEffect(() => {
    void load();
    const on = () => { void load(); };
    window.addEventListener(PROJECT_CHANGED, on);
    return () => window.removeEventListener(PROJECT_CHANGED, on);
  }, [load]);

  if (!boot) return <div className="boot">{error ?? 'Loading…'}</div>;
  return <Ctx.Provider value={boot}>{children}</Ctx.Provider>;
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
