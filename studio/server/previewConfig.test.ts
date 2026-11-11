import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { previewConfig } from '../vite.preview.config';

describe('previewConfig', () => {
  it('keeps a separate dependency cache per project', () => {
    const a = previewConfig('/repo/projects/aa', 's').cacheDir!;
    const b = previewConfig('/repo/projects/bb', 's').cacheDir!;
    expect(a).not.toBe(b);
    expect(path.basename(a)).toBe('aa');
    expect(path.basename(path.dirname(a))).toBe('.vite-preview');
  });
});
