import { describe, expect, it } from 'vitest';
import { isVoiceTrackId, parseVoiceClipId, voiceClipId, voiceTrackId } from './voiceTrack';

describe('voiceTrack ids', () => {
  it('builds ids', () => {
    expect(voiceTrackId('uk')).toBe('voice-uk');
    expect(voiceClipId('pt-BR', 3)).toBe('voice-pt-BR-3');
    expect(isVoiceTrackId('voice-uk')).toBe(true);
    expect(isVoiceTrackId('track-1')).toBe(false);
  });
  it('round-trips clip ids', () => {
    expect(parseVoiceClipId(voiceClipId('pt-BR', 12))).toEqual({ lang: 'pt-BR', cueIndex: 12 });
    expect(parseVoiceClipId('clip-abc')).toBeNull();
    expect(parseVoiceClipId('voice-uk')).toBeNull();
  });
});
