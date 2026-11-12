/** Ids of the generated voice-over track and its clips (one clip per caption cue). */
export const voiceTrackId = (lang: string): string => `voice-${lang}`;
export const voiceClipId = (lang: string, cueIndex: number): string => `voice-${lang}-${cueIndex}`;

/** Inverse of voiceClipId; null if `id` is not a voice clip id. */
export function parseVoiceClipId(id: string): { lang: string; cueIndex: number } | null {
  const m = /^voice-(.+)-(\d+)$/.exec(id);
  return m ? { lang: m[1], cueIndex: Number(m[2]) } : null;
}

/** True for a voice track id (`voice-<lang>`). */
export const isVoiceTrackId = (id: string): boolean => id.startsWith('voice-');
