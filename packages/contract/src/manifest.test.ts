import { describe, expect, it } from 'vitest';
import { validateManifest, type StudioManifest } from './manifest';

const base = (): StudioManifest => ({
  id: 'escalator', title: 'Escalator', compositionId: 'Escalator',
  fps: 30, width: 1920, height: 1080, durationInFrames: 9000,
  scenes: [
    { id: 'intro', label: 'Intro', start: 0, end: 40 },
    { id: 'main', label: 'Main', start: 40, end: 300 },
  ],
  parts: [
    { id: 'sprocket-left', label: 'Sprocket L', group: 'drive' },
    { id: 'sprocket-right', label: 'Sprocket R', group: 'drive' },
  ],
  scripts: { render: 'render', still: 'still', typecheck: 'typecheck' },
});

describe('validateManifest', () => {
  it('accepts a valid manifest', () => {
    expect(validateManifest(base())).toEqual([]);
  });
  it('reports a gap between scenes', () => {
    const m = base();
    m.scenes[1] = { ...m.scenes[1], start: 41 };
    expect(validateManifest(m)).toHaveLength(1);
  });
  it('reports an overlap between scenes', () => {
    const m = base();
    m.scenes[1] = { ...m.scenes[1], start: 39 };
    expect(validateManifest(m)).toHaveLength(1);
  });
  it('reports a duplicate part id', () => {
    const m = base();
    m.parts[1] = { ...m.parts[1], id: 'sprocket-left' };
    expect(validateManifest(m)).toHaveLength(1);
  });
  it('reports a non kebab-case id', () => {
    const m = base();
    m.parts[0] = { ...m.parts[0], id: 'Sprocket_L' };
    expect(validateManifest(m)).toHaveLength(1);
  });
  it('reports scenes not covering the duration', () => {
    const m = base();
    m.scenes[1] = { ...m.scenes[1], end: 200 };
    expect(validateManifest(m)).toHaveLength(1);
  });
  it('validates captions', () => {
    const m = base();
    m.captions = { languages: ['uk', 'en'], active: 'uk', burnIn: true };
    expect(validateManifest(m)).toEqual([]);
    m.captions = { languages: ['uk', '../x', 'uk'], active: 'fr' };
    expect(validateManifest(m)).toHaveLength(3);
  });
  it('accepts story fields on a scene and rejects an unknown role', () => {
    const m = base();
    m.scenes[0] = { ...m.scenes[0], role: 'hook', purpose: 'why it matters', energy: 'peak' };
    expect(validateManifest(m)).toEqual([]);
    m.scenes[1] = { ...m.scenes[1], role: 'intro' as never };
    expect(validateManifest(m)).toHaveLength(1);
  });
});
