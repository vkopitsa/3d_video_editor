import { useCallback, useEffect, useRef, useState } from 'react';
import { EMPTY_AUDIO_TRACKS, type AudioTracksData } from '@studio/contract';
import { api } from '../session';
import { PROJECT_CHANGED } from '../manifest';

const DEBOUNCE_MS = 400;

/**
 * audio-tracks.json through /api/audio-tracks. `set(next)` updates the UI at once; `save: true` (default) also
 * schedules a debounced, serialized PUT. A refused PUT shows its error and reloads the server's version.
 */
export function useAudioTracks() {
  const [data, setData] = useState<AudioTracksData>(EMPTY_AUDIO_TRACKS);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(data);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const dirty = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await api('/api/audio-tracks');
      if (!r.ok) throw new Error('Could not load audio tracks.');
      const d = await r.json();
      latest.current = d;
      setData(d);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Files changed on disk (agent turn, undo, hand edit): re-read unless an edit of ours is pending or being saved.
  useEffect(() => {
    const on = () => { if (!timer.current && !inflight.current) void load(); };
    window.addEventListener(PROJECT_CHANGED, on);
    return () => window.removeEventListener(PROJECT_CHANGED, on);
  }, [load]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (inflight.current) { dirty.current = true; return; }
    inflight.current = true;
    try {
      const r = await api('/api/audio-tracks', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(latest.current) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(typeof j.error === 'string' ? j.error : `Could not save audio tracks (${r.status}).`);
        dirty.current = false;
        await load();
      } else setError(j.warning ?? null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally {
      inflight.current = false;
      if (dirty.current) { dirty.current = false; void flush(); }
    }
  }, [load]);

  const set = useCallback((next: AudioTracksData, save = true) => {
    latest.current = next;
    setData(next);
    if (!save) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), DEBOUNCE_MS);
  }, [flush]);

  useEffect(() => () => { if (timer.current) void flush(); }, [flush]); // save a pending change on unmount

  /** Saves any pending edit and waits for the save to finish (so a server-side change does not race a stale PUT). */
  const settle = useCallback(async () => {
    if (timer.current) await flush();
    while (inflight.current) await new Promise((r) => setTimeout(r, 40));
  }, [flush]);

  return { data, set, latest, reload: load, settle, error, clearError: () => setError(null) };
}
