import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { addSkill, deleteSkill, enabledSkillsText, loadEnabledSkill, listAllSkills, listSkills, MAX_SKILL_BYTES, parseSkill, readSkill, setEnabled } from './skills';

let dir: string;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'skills-')); });

describe('skills', () => {
  it('parses frontmatter', () => {
    expect(parseSkill('---\nname: a\ndescription: "Does x"\n---\nBody\n')).toEqual({ meta: { name: 'a', description: 'Does x' }, body: 'Body\n' });
    expect(parseSkill('No fm')).toEqual({ meta: {}, body: 'No fm' });
  });

  it('adds, lists, toggles and deletes', async () => {
    expect(await listSkills(dir)).toEqual([]);
    expect(await addSkill(dir, 'cam', '---\ndescription: Camera tips\n---\nBe smooth')).toEqual({ ok: true });
    const l = await listSkills(dir);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ name: 'cam', description: 'Camera tips', enabled: true });
    expect(await setEnabled(dir, 'cam', false)).toEqual({ ok: true });
    expect((await listSkills(dir))[0].enabled).toBe(false);
    expect(await setEnabled(dir, 'nope', true)).toMatchObject({ ok: false });
    expect(await deleteSkill(dir, 'cam')).toEqual({ ok: true });
    expect(await listSkills(dir)).toEqual([]);
    expect(existsSync(path.join(dir, '.studio/skills/cam'))).toBe(false);
    expect(await readSkill(dir, 'cam')).toBeNull();
  });

  it('rejects invalid names, duplicates (unless overwrite) and oversize bodies', async () => {
    for (const n of ['', 'Bad', '-x', '../x', 'a/b', 'a'.repeat(65)]) expect(await addSkill(dir, n, 'x')).toMatchObject({ ok: false });
    expect(await addSkill(dir, 'a', 'one')).toEqual({ ok: true });
    expect(await addSkill(dir, 'a', 'two')).toMatchObject({ ok: false });
    expect(await addSkill(dir, 'a', 'two', true)).toEqual({ ok: true });
    expect(await readSkill(dir, 'a')).toBe('two');
    expect(await addSkill(dir, 'big', 'x'.repeat(MAX_SKILL_BYTES + 1))).toMatchObject({ ok: false });
  });

  it('enabledSkillsText lists enabled skills by description, without bodies', async () => {
    expect(await enabledSkillsText(dir)).toBe('');
    await addSkill(dir, 'a', '---\nname: a\ndescription: Do A\n---\nAAA');
    await addSkill(dir, 'b', 'BBB');
    await addSkill(dir, 'c', 'CCC');
    await setEnabled(dir, 'b', false);
    const t = await enabledSkillsText(dir);
    expect(t).toContain('mcp__studio__load_skill');
    expect(t).toContain('- a: Do A');
    expect(t).toContain('- c\n'.trimEnd());
    expect(t).not.toContain('AAA');
    expect(t).not.toContain('- b');
  });

  it('loadEnabledSkill returns the body of enabled skills only', async () => {
    await addSkill(dir, 'a', '---\nname: a\n---\nAAA');
    await addSkill(dir, 'b', 'BBB');
    await setEnabled(dir, 'b', false);
    expect(await loadEnabledSkill(dir, undefined, 'a')).toBe('AAA');
    expect(await loadEnabledSkill(dir, undefined, 'b')).toBeNull();
    expect(await loadEnabledSkill(dir, undefined, 'nope')).toBeNull();
    expect(await loadEnabledSkill(dir, undefined, '../x')).toBeNull();
  });

  it('merges global (repo root) and project skills; a project skill hides the global one', async () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'skills-repo-'));
    await addSkill(repo, 'shared', 'GLOBAL SHARED');
    await addSkill(repo, 'only-global', 'GLOBAL ONLY');
    await addSkill(repo, 'off', 'GLOBAL OFF');
    await setEnabled(repo, 'off', false);
    await addSkill(dir, 'shared', 'PROJECT SHARED');
    await setEnabled(dir, 'shared', false);

    const all = await listAllSkills(dir, repo);
    expect(all.map((s) => `${s.scope}:${s.name}${s.overridden ? '!' : ''}`))
      .toEqual(['global:off', 'global:only-global', 'global:shared!', 'project:shared']);
    expect((await listAllSkills(null, repo)).every((s) => s.scope === 'global' && !s.overridden)).toBe(true);

    const t = await enabledSkillsText(dir, repo);
    expect(t).toContain('- only-global');
    expect(t).not.toContain('- off');
    expect(t).not.toContain('- shared'); // project copy is disabled and still hides the global one
    expect(await loadEnabledSkill(dir, repo, 'only-global')).toBe('GLOBAL ONLY');
    expect(await loadEnabledSkill(dir, repo, 'shared')).toBeNull();
    expect(await enabledSkillsText(dir)).toBe('');
  });
});
