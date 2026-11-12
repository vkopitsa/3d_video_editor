import { voiceTrackId, type AudioClip, type AudioTrack, type AudioTracksData } from '@studio/contract';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const addTrack = (d: AudioTracksData, id = newId('track')): AudioTracksData => ({
  ...d, tracks: [...d.tracks, { id, name: `Audio ${d.tracks.length + 1}`, muted: false, volume: 1, clips: [] }],
});
export const removeTrack = (d: AudioTracksData, id: string): AudioTracksData => ({ ...d, tracks: d.tracks.filter((t) => t.id !== id) });
export const updateTrack = (d: AudioTracksData, id: string, patch: Partial<Omit<AudioTrack, 'id' | 'clips'>>): AudioTracksData => ({
  ...d, tracks: d.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
});

/** New clip of `frames` (source length) at `from`, clamped into [0, total]; null if no room. */
export function makeClip(src: string, from: number, frames: number, total: number, id = newId('clip')): AudioClip | null {
  const start = clamp(Math.round(from), 0, Math.max(0, total - 1));
  const duration = Math.min(Math.max(1, Math.round(frames)), total - start);
  return duration >= 1 ? { id, src, from: start, trimStart: 0, duration, volume: 1 } : null;
}

export const addClip = (d: AudioTracksData, trackId: string, clip: AudioClip): AudioTracksData => ({
  ...d, tracks: d.tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, clip] } : t)),
});

export const findClip = (d: AudioTracksData, clipId: string): { track: AudioTrack; clip: AudioClip } | null => {
  for (const track of d.tracks) { const clip = track.clips.find((c) => c.id === clipId); if (clip) return { track, clip }; }
  return null;
};

/** Replaces a clip's fields in place (same track). */
export const patchClip = (d: AudioTracksData, clipId: string, patch: Partial<Omit<AudioClip, 'id'>>): AudioTracksData => ({
  ...d, tracks: d.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) })),
});

export const deleteClip = (d: AudioTracksData, clipId: string): AudioTracksData => ({
  ...d, tracks: d.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) })),
});

/** Moves a clip to `toTrackId` starting at frame `from` (clamped so it stays inside the video). */
export function moveClip(d: AudioTracksData, clipId: string, toTrackId: string, from: number, total: number): AudioTracksData {
  const f = findClip(d, clipId);
  if (!f || !d.tracks.some((t) => t.id === toTrackId)) return d;
  const moved = { ...f.clip, from: clamp(Math.round(from), 0, total - f.clip.duration) };
  return { ...d, tracks: d.tracks.map((t) => {
    const clips = t.clips.filter((c) => c.id !== clipId);
    return { ...t, clips: t.id === toTrackId ? [...clips, moved] : clips };
  }) };
}

/** Left-edge trim: the clip's start moves to `newFrom`, trimStart follows; the end stays put. */
export function trimLeft(c: AudioClip, newFrom: number): AudioClip {
  const end = c.from + c.duration;
  const lo = Math.max(0, c.from - c.trimStart); // cannot reveal audio before the file's start
  const f = clamp(Math.round(newFrom), lo, end - 1);
  return { ...c, from: f, trimStart: c.trimStart + (f - c.from), duration: end - f };
}

/** Right-edge trim: the end moves to `newEnd`, bounded by the video end and (if known) the file's length. */
export function trimRight(c: AudioClip, newEnd: number, total: number, srcFrames?: number): AudioClip {
  const max = Math.min(total, srcFrames === undefined ? Infinity : c.from + (srcFrames - c.trimStart));
  const end = clamp(Math.round(newEnd), c.from + 1, Math.max(c.from + 1, max));
  return { ...c, duration: end - c.from };
}

/** Adds the (empty) generated-voice track `voice-<lang>` if missing. */
export const ensureVoiceTrack = (d: AudioTracksData, lang: string): AudioTracksData =>
  d.tracks.some((t) => t.id === voiceTrackId(lang)) ? d
    : { ...d, tracks: [...d.tracks, { id: voiceTrackId(lang), name: `Voice (${lang})`, muted: false, volume: 1, clips: [] }] };
