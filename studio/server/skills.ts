import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_SKILL_BYTES = 64 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** 'project': <project>/.studio/skills; 'global': <repo>/.studio/skills, shared by every project. */
export type SkillScope = 'project' | 'global';
export type SkillInfo = {
  name: string; description: string; enabled: boolean; size: number; scope: SkillScope;
  /** Global skill hidden by a project skill of the same name. */
  overridden?: boolean;
};
export const isSkillScope = (s: unknown): s is SkillScope => s === 'project' || s === 'global';
type Result = { ok: true } | { ok: false; error: string };

export const isSkillName = (n: unknown): n is string => typeof n === 'string' && NAME.test(n);
const root = (dir: string) => path.join(dir, '.studio');
const skillsDir = (dir: string) => path.join(root(dir), 'skills');
const skillFile = (dir: string, name: string) => path.join(skillsDir(dir), name, 'SKILL.md');
const stateFile = (dir: string) => path.join(root(dir), 'skills.json');
export const skillPaths = (dir: string) => [skillsDir(dir), stateFile(dir)];

/** Tiny frontmatter parser: `key: value` lines between leading `---` fences. */
export function parseSkill(content: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content);
  if (!m) return { meta: {}, body: content };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return { meta, body: content.slice(m[0].length) };
}

async function atomicWrite(file: string, data: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, data, { flag: 'wx' });
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

async function disabledSet(dir: string): Promise<Set<string>> {
  try {
    const j = JSON.parse(await readFile(stateFile(dir), 'utf8'));
    return new Set(Array.isArray(j?.disabled) ? j.disabled.filter((x: unknown) => typeof x === 'string') : []);
  } catch { return new Set(); }
}

export async function readSkill(dir: string, name: string): Promise<string | null> {
  if (!isSkillName(name)) return null;
  try { return await readFile(skillFile(dir, name), 'utf8'); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
}

export async function listSkills(dir: string, scope: SkillScope = 'project'): Promise<SkillInfo[]> {
  let names: string[];
  try { names = (await readdir(skillsDir(dir))).filter(isSkillName).sort(); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
  const off = await disabledSet(dir);
  const out: SkillInfo[] = [];
  for (const name of names) {
    const content = await readSkill(dir, name);
    if (content === null) continue;
    out.push({ name, description: parseSkill(content).meta.description ?? '', enabled: !off.has(name), size: Buffer.byteLength(content), scope });
  }
  return out;
}

export async function addSkill(dir: string, name: unknown, content: unknown, overwrite = false): Promise<Result> {
  if (!isSkillName(name)) return { ok: false, error: 'Skill name must be lowercase letters, digits and dashes (max 64), starting with a letter or digit.' };
  if (typeof content !== 'string' || !content.trim()) return { ok: false, error: 'Skill content is empty.' };
  if (Buffer.byteLength(content) > MAX_SKILL_BYTES) return { ok: false, error: `Skill is larger than ${MAX_SKILL_BYTES / 1024} KB.` };
  if (!overwrite && (await readSkill(dir, name)) !== null) return { ok: false, error: `Skill "${name}" already exists.` };
  await atomicWrite(skillFile(dir, name), content);
  return { ok: true };
}

export async function deleteSkill(dir: string, name: string): Promise<Result> {
  if (!isSkillName(name) || (await readSkill(dir, name)) === null) return { ok: false, error: 'Skill not found.' };
  await rm(path.join(skillsDir(dir), name), { recursive: true, force: true });
  const off = await disabledSet(dir);
  if (off.delete(name)) await atomicWrite(stateFile(dir), JSON.stringify({ disabled: [...off].sort() }, null, 2) + '\n');
  return { ok: true };
}

export async function setEnabled(dir: string, name: string, enabled: boolean): Promise<Result> {
  if (!isSkillName(name) || (await readSkill(dir, name)) === null) return { ok: false, error: 'Skill not found.' };
  const off = await disabledSet(dir);
  if (enabled) off.delete(name); else off.add(name);
  await atomicWrite(stateFile(dir), JSON.stringify({ disabled: [...off].sort() }, null, 2) + '\n');
  return { ok: true };
}

/**
 * Global skills (from `globalDir`, the repo root) then project skills (`projectDir`, null when none is open).
 * A project skill hides the global one of the same name, whatever its enabled state.
 */
export async function listAllSkills(projectDir: string | null, globalDir: string): Promise<SkillInfo[]> {
  const project = projectDir ? await listSkills(projectDir, 'project') : [];
  const local = new Set(project.map((s) => s.name));
  const global = (await listSkills(globalDir, 'global')).map((s) => (local.has(s.name) ? { ...s, overridden: true } : s));
  return [...global, ...project];
}

/** Enabled skills the agent can use: global then project, minus disabled and overridden ones. */
async function activeSkills(projectDir: string, globalDir?: string): Promise<SkillInfo[]> {
  const skills = globalDir ? await listAllSkills(projectDir, globalDir) : await listSkills(projectDir);
  return skills.filter((s) => s.enabled && !s.overridden);
}

/**
 * Prompt section listing the enabled skills by name and description ('' when none). Bodies are not included: the
 * agent loads one on demand with `load_skill`, so the chat shows which skill was used and idle skills cost no tokens.
 */
export async function enabledSkillsText(projectDir: string, globalDir?: string): Promise<string> {
  const lines = (await activeSkills(projectDir, globalDir)).map((s) => `- ${s.name}${s.description ? `: ${s.description.replace(/\s+/g, ' ')}` : ''}`);
  if (!lines.length) return '';
  return [
    'Skills: before starting work that a skill below covers, call mcp__studio__load_skill with its name and follow',
    'the loaded instructions. Load each skill at most once per conversation.',
    ...lines,
  ].join('\n');
}

/** Body of an enabled skill (frontmatter stripped), or null when no enabled skill has that name. */
export async function loadEnabledSkill(projectDir: string, globalDir: string | undefined, name: string): Promise<string | null> {
  const s = (await activeSkills(projectDir, globalDir)).find((x) => x.name === name);
  if (!s) return null;
  const raw = await readSkill(s.scope === 'global' ? globalDir! : projectDir, s.name);
  return raw === null ? null : parseSkill(raw).body.trim();
}
