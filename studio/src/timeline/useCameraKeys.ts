import { useCallback, useEffect, useRef, useState } from 'react';
import type { CameraKey, CameraParam, CameraSettings, KeyPoint } from '@studio/contract';
import { api } from '../session';
import { PROJECT_CHANGED, useManifest } from '../manifest';
import { setCameraParamPoints } from './automationModel';

const DEBOUNCE_MS = 600;

/**
 * Camera keyframes (studio.json `camera.keys`). `edit` updates the lane at once; a finished edit (`commit`) schedules
 * a debounced, serialized POST /api/camera, which commits to git. A refused save (busy, invalid) shows its error and
 * falls back to the server's version.
 */
export function useCameraKeys() {
  const m = useManifest();
  const [local, setLocal] = useState<CameraKey[] | undefined>(undefined); // undefined: show the manifest's keys
  const [error, setError] = useState<string | null>(null);
  const settings = useRef<CameraSettings | undefined>(m.camera);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const dirty = useRef(false);
  const pending = useRef(false);

  if (local === undefined) settings.current = m.camera;
  useEffect(() => { if (!pending.current && !inflight.current) setLocal(undefined); }, [m]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (inflight.current) { dirty.current = true; return; }
    inflight.current = true; pending.current = false;
    try {
      const r = await api('/api/camera', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ camera: settings.current ?? null }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(typeof j.error === 'string' ? j.error : `Could not save the camera (${r.status}).`); dirty.current = false; setLocal(undefined); }
      else setError(null);
      window.dispatchEvent(new Event(PROJECT_CHANGED));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); dirty.current = false; setLocal(undefined); }
    finally {
      inflight.current = false;
      if (dirty.current) { dirty.current = false; void flush(); } else if (!pending.current) setTimeout(() => setLocal(undefined), 1500);
    }
  }, []);

  const edit = useCallback((param: CameraParam, pts: KeyPoint[], commit: boolean) => {
    const keys = setCameraParamPoints(settings.current, param, pts);
    settings.current = { ...settings.current, keys };
    setLocal(keys);
    if (!commit) { pending.current = true; return; }
    pending.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), DEBOUNCE_MS);
  }, [flush]);

  useEffect(() => () => { if (timer.current) void flush(); }, [flush]); // save a pending change on unmount

  return { settings: settings.current, edit, error, clearError: () => setError(null) };
}
