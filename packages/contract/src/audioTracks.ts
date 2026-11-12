export type AudioClip = { id: string; src: string; from: number; trimStart: number; duration: number; volume: number };
export type VolumeKey = { frame: number; volume: number };
/** `volumeKeys`: optional volume envelope (absolute frames, sorted, unique); linear between keys, held outside them. */
export type AudioTrack = { id: string; name: string; muted: boolean; volume: number; clips: AudioClip[]; volumeKeys?: VolumeKey[] };
export type AudioTracksData = { version: 1; tracks: AudioTrack[] };

export const EMPTY_AUDIO_TRACKS: AudioTracksData = { version: 1, tracks: [] };

import { validateFrames, valueAt } from './keyframes';

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
const isUnit = (n: unknown): n is number => typeof n === 'number' && n >= 0 && n <= 1;

/** `audio/<file>`, relative, forward slashes, no `..`, no empty segments. */
export function isAudioSrc(src: unknown): boolean {
  if (typeof src !== 'string' || !src.startsWith('audio/') || src.includes('\0') || src.includes('\\')) return false;
  const parts = src.split('/');
  return parts.length >= 2 && parts.every((p) => p !== '' && p !== '.' && p !== '..');
}

/** Returns a list of human-readable errors; [] if valid. */
export function validateAudioTracks(data: unknown, durationInFrames: number): string[] {
  const errors: string[] = [];
  const d = data as { version?: unknown; tracks?: unknown } | null;
  if (!d || typeof d !== 'object') return ['audio tracks: expected an object'];
  if (d.version !== 1) errors.push('audio tracks: version must be 1');
  if (!Array.isArray(d.tracks)) return [...errors, 'audio tracks: tracks must be an array'];
  const ids = new Set<string>();
  const uniq = (kind: string, id: unknown) => {
    if (typeof id !== 'string' || id === '') { errors.push(`${kind} id must be a non-empty string`); return; }
    if (ids.has(id)) errors.push(`duplicate id "${id}"`);
    ids.add(id);
  };
  for (const t of d.tracks as Record<string, unknown>[]) {
    if (!t || typeof t !== 'object') { errors.push('track must be an object'); continue; }
    uniq('track', t.id);
    const tn = `track "${String(t.id)}"`;
    if (typeof t.name !== 'string') errors.push(`${tn}: name must be a string`);
    if (typeof t.muted !== 'boolean') errors.push(`${tn}: muted must be a boolean`);
    if (!isUnit(t.volume)) errors.push(`${tn}: volume must be between 0 and 1`);
    if (t.volumeKeys !== undefined) {
      if (!Array.isArray(t.volumeKeys)) errors.push(`${tn}: volumeKeys must be an array`);
      else {
        const ks = t.volumeKeys as Record<string, unknown>[];
        const bad = validateFrames(ks.map((k) => k?.frame), durationInFrames, `${tn}: volumeKeys`);
        if (bad) errors.push(bad);
        if (ks.some((k) => !k || typeof k !== 'object' || !isUnit(k.volume))) errors.push(`${tn}: volumeKeys volume must be between 0 and 1`);
      }
    }
    if (!Array.isArray(t.clips)) { errors.push(`${tn}: clips must be an array`); continue; }
    for (const c of t.clips as Record<string, unknown>[]) {
      if (!c || typeof c !== 'object') { errors.push(`${tn}: clip must be an object`); continue; }
      uniq('clip', c.id);
      const cn = `clip "${String(c.id)}"`;
      if (!isAudioSrc(c.src)) errors.push(`${cn}: src must be a relative path under audio/`);
      if (!isInt(c.from) || c.from < 0) errors.push(`${cn}: from must be an integer >= 0`);
      if (!isInt(c.trimStart) || c.trimStart < 0) errors.push(`${cn}: trimStart must be an integer >= 0`);
      if (!isInt(c.duration) || c.duration <= 0) errors.push(`${cn}: duration must be an integer > 0`);
      if (!isUnit(c.volume)) errors.push(`${cn}: volume must be between 0 and 1`);
      if (isInt(c.from) && isInt(c.duration) && c.from + c.duration > durationInFrames) errors.push(`${cn}: extends past the end of the video`);
    }
  }
  return errors;
}

/** Envelope multiplier (0..1) of a track at an absolute frame; 1 when the track has no keys. */
export function envelopeAt(track: Pick<AudioTrack, 'volumeKeys'>, frame: number): number {
  return track.volumeKeys?.length ? valueAt(track.volumeKeys.map((k) => ({ frame: k.frame, value: k.volume })), frame, 1) : 1;
}

/**
 * Volume of a clip at `localFrame` (frames since the clip's Sequence start, as Remotion passes to a `volume` callback):
 * track.volume x envelope(absolute frame) x clip.volume. Pure.
 */
export function clipVolumeAt(track: Pick<AudioTrack, 'volume' | 'volumeKeys'>, clip: Pick<AudioClip, 'from' | 'volume'>, localFrame: number): number {
  return track.volume * envelopeAt(track, clip.from + localFrame) * clip.volume;
}
