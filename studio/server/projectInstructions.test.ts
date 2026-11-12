import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_INSTRUCTIONS_BYTES, readProjectInstructions } from './projectInstructions';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'pi-'));

describe('readProjectInstructions', () => {
  it('returns empty when there is no file', async () => {
    expect(await readProjectInstructions(tmp())).toBe('');
  });
  it('prefers CLAUDE.md over AGENTS.md and falls back to AGENTS.md', async () => {
    const d = tmp();
    writeFileSync(path.join(d, 'AGENTS.md'), 'agents\n');
    expect(await readProjectInstructions(d)).toBe('agents');
    writeFileSync(path.join(d, 'CLAUDE.md'), 'claude\n');
    expect(await readProjectInstructions(d)).toBe('claude');
  });
  it('caps the content at 40 KB', async () => {
    const d = tmp();
    writeFileSync(path.join(d, 'CLAUDE.md'), 'a'.repeat(MAX_INSTRUCTIONS_BYTES + 500));
    const r = await readProjectInstructions(d);
    expect(r.length).toBeLessThan(MAX_INSTRUCTIONS_BYTES + 100);
    expect(r).toContain('truncated');
  });
});
