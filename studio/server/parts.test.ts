import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffParts, resolvePartSource } from './parts';

describe('resolvePartSource', () => {
  it('finds file and line, both quote styles, multi-line props', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'parts-'));
    await mkdir(path.join(dir, 'src/sub'), { recursive: true });
    await writeFile(path.join(dir, 'src/Main.tsx'), 'a\nb\n<Part id="x" label="X" />\n');
    await writeFile(path.join(dir, 'src/sub/B.tsx'), "\n<Part\n  label='B' id='b-1'\n/>\n");
    expect(await resolvePartSource(dir, 'x')).toEqual({ file: 'src/Main.tsx', line: 3 });
    expect(await resolvePartSource(dir, 'b-1')).toEqual({ file: 'src/sub/B.tsx', line: 2 });
    expect(await resolvePartSource(dir, 'nope')).toBeNull();
  });
  it('returns null without src dir', async () => {
    expect(await resolvePartSource(await mkdtemp(path.join(tmpdir(), 'parts-')), 'x')).toBeNull();
  });
});

describe('diffParts', () => {
  it('detects removed and added', () => {
    const p = (id: string) => ({ id, label: id, group: 'g' });
    expect(diffParts([p('a'), p('b')], [p('b'), p('c')])).toEqual({ removed: ['a'], added: ['c'] });
  });
});
