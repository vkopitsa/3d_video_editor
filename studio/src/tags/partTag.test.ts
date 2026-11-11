import { describe, expect, it } from 'vitest';
import type { StudioManifest } from '@studio/contract';
import { makePartTag, partText } from './partTag';
import { tagLabel } from '../chat/useChat';

const m = {
  fps: 30, scenes: [{ id: 's', label: 'S', start: 0, end: 10 }],
  parts: [{ id: 'steps', label: 'Steps', group: 'g', instanced: true, instanceLabel: 'Step' }, { id: 'truss', label: 'Truss', group: 'g' }],
} as unknown as StudioManifest;

describe('hover tooltip and chip share one label', () => {
  it('instanced part reads "Step #4" in both', () => {
    expect(partText(m, 'steps', 4)).toBe('Step #4');
    expect(tagLabel(makePartTag(m, 'steps', 0, 4))).toBe('Step #4');
  });
  it('plain parts and unknown ids use the label / id', () => {
    expect(partText(m, 'truss')).toBe('Truss');
    expect(tagLabel(makePartTag(m, 'truss', 0))).toBe('Truss');
    expect(partText(m, 'gone')).toBe('gone');
  });
});
