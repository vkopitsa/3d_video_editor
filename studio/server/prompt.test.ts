import { describe, expect, it } from 'vitest';
import type { StudioManifest } from '@studio/contract';
import { buildPrompt, buildSystemAppend } from './prompt';

const manifest = {
  scenes: [{ id: 'drive', label: 'Drive', start: 125, end: 152 }], parts: [],
} as unknown as StudioManifest;

describe('buildPrompt', () => {
  it('renders user text, context and rules', () => {
    const out = buildPrompt(
      'make teeth sharper',
      [
        { kind: 'part', partId: 'sprocket-left', label: 'Left sprocket', instance: 12, frame: 4590, time: 153, sceneId: 'drive' },
        { kind: 'range', start: 10, end: 20 },
      ],
      manifest,
      { 'sprocket-left': { file: 'src/Main.tsx', line: 412 } },
    );
    expect(out.startsWith('make teeth sharper\n')).toBe(true);
    expect(out).toContain('Context:');
    expect(out).toContain('- Part "Left sprocket" (sprocket-left), instance 12, at 02:33 (frame 4590), scene drive 125–152s, source src/Main.tsx:412');
    expect(out).toContain('- Time range 10–20s');
    expect(out).not.toContain('Rules:');
  });
  it('puts rules, skills and project instructions in the system append', () => {
    const out = buildSystemAppend('Skills (follow when relevant):\n\nS', 'be nice');
    for (const w of ['Rules:', 'deterministic', 'scene timings', 'part ids stable', 'inside the project', 'public/captions/<lang>.srt', 'mcp__studio__get_context']) expect(out).toContain(w);
    expect(out).toContain('Skills (follow when relevant):');
    expect(out.endsWith('# Project instructions (CLAUDE.md)\nbe nice')).toBe(true);
    expect(buildSystemAppend('', '')).not.toContain('Project instructions');
    expect(buildSystemAppend('', '')).not.toContain('view_frame');
    expect(buildSystemAppend('', '', true)).toContain('view_frame');
  });
  it('handles missing source and instance', () => {
    const out = buildPrompt('x', [{ kind: 'part', partId: 'a', label: 'A', frame: 30, time: 1, sceneId: 'nope' }], manifest, { a: null });
    expect(out).toContain('- Part "A" (a), at 00:01 (frame 30), scene nope, source unknown');
  });
  it('lists asset tags with the staticFile hint', () => {
    const out = buildPrompt('x', [{ kind: 'asset', path: 'public/audio/x.mp3' }], manifest, {});
    expect(out).toContain('- Asset: public/audio/x.mp3 (use staticFile("audio/x.mp3"))');
  });
});
