import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { isSkillName } from './skills';

export type Decision = 'allow' | 'deny' | 'ask';

const PATH_FIELDS = ['file_path', 'path', 'notebook_path'] as const;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);
/** Tools with no side effects beyond the chat itself: allowed by name. Everything else not listed above asks. */
const HARMLESS_TOOLS = new Set(['TodoWrite']);

/**
 * Real path of an absolute `p` that has no `..` segment (callers reject those first, since collapsing `..`
 * before resolving symlinks would be wrong). Resolves the longest existing prefix with realpath and appends
 * the remaining non-existent segments. Returns null for a dangling symlink / loop (target unknown).
 */
function realish(p: string): string | null {
  let cur = path.resolve(p);
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync(cur), ...tail.reverse());
    } catch {
      try { lstatSync(cur); return null; } catch { /* does not exist: try the parent */ }
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

/** Project-relative path of `p` (posix), '' for the root, or null when outside / has `..` / unresolvable. */
function insideRel(projectDir: string, p: string): string | null {
  if (p.split(/[\\/]/).includes('..')) return null;
  const root = realish(projectDir);
  const abs = realish(path.isAbsolute(p) ? p : path.join(projectDir, p));
  if (root === null || abs === null) return null;
  if (abs === root) return '';
  if (!abs.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return null;
  return abs.slice(root.length).replace(/^[\\/]+/, '').split(path.sep).join('/');
}

/** Files whose edits need the user's approval: render script / package manifests / agent instructions. */
function isProtected(rel: string): boolean {
  const base = rel.split('/').pop()!;
  return rel.startsWith('scripts/') || base === 'package.json' || base === 'package-lock.json'
    || base === '.gitmodules' || base === '.gitattributes' || rel === 'CLAUDE.md' || rel === 'AGENTS.md';
}

/** Approve modes of the chat: `edits` auto-approves file-edit tools, `auto` everything (never a `deny` decision). */
export type ApproveMode = 'ask' | 'edits' | 'auto';
export const APPROVE_MODES: readonly ApproveMode[] = ['ask', 'edits', 'auto'];
export const toApproveMode = (v: unknown): ApproveMode => (APPROVE_MODES as readonly unknown[]).includes(v) ? v as ApproveMode : 'ask';
/** Whether an 'ask' decision for `tool` is approved without prompting in `mode`. */
export function autoApproves(mode: ApproveMode, tool: string): boolean {
  return mode === 'auto' || (mode === 'edits' && EDIT_TOOLS.has(tool));
}

/** A `.git` path segment (case-insensitive): a repo's config / hooks must never be writable by the agent. */
const hasGitSegment = (rel: string) => rel.split('/').some((s) => s.toLowerCase() === '.git');

/** `.studio/` holds MCP server configs (secrets): the agent may neither read nor write it. Matches any case, anywhere in a path / command. */
const hasStudioSegment = (rel: string) => rel.split('/').some((s) => s.toLowerCase() === '.studio');
/** The one `.studio` file the agent may touch (with approval): `.studio/skills/<name>/SKILL.md`, exact case. */
function isSkillFileRel(rel: string): boolean {
  const m = /^\.studio\/skills\/([^/]+)\/SKILL\.md$/.exec(rel);
  return m !== null && isSkillName(m[1]);
}
const MENTIONS_STUDIO_DIR = /\.studio/i;

const WS = '[A-Za-z0-9@/_.-]+';
const BASH_ALLOWED = [
  new RegExp(`^npm (?:-w ${WS} )?run typecheck(?: -w ${WS})?$`),
];
const BASH_META = /;|&&|\||`|\$\(|[\n\r<>]|\.\.|(?:^|[ =])\/|~/;

// ---- Read-only inspection commands: strict allowlist, anything unrecognised -> ask ----

type Tok = { bare: string; q?: string; quote?: '"' | "'" };
const PLAIN = /^[A-Za-z0-9._/@:+=,-]*$/;
const GLOB = /^[A-Za-z0-9._/@:+=,*?[\]-]+$/;
const PATTERN = /^[A-Za-z0-9 ._/@:+=,*?[\]()|^$\\-]*$/;

/** Splits on spaces/tabs; a token is bare chars optionally followed by one quoted segment (only after `name=`, or alone). */
function tokenize(cmd: string): Tok[] | null {
  const toks: Tok[] = [];
  let i = 0;
  while (i < cmd.length) {
    if (cmd[i] === ' ' || cmd[i] === '\t') { i++; continue; }
    let j = i;
    while (j < cmd.length && !' \t"\''.includes(cmd[j])) j++;
    const bare = cmd.slice(i, j);
    if (bare.startsWith('=')) return null; // zsh `=cmd` expansion
    if (j < cmd.length && (cmd[j] === '"' || cmd[j] === "'")) {
      if (bare !== '' && !bare.endsWith('=')) return null;
      const quote = cmd[j] as '"' | "'";
      const end = cmd.indexOf(quote, j + 1);
      if (end < 0) return null;
      if (end + 1 < cmd.length && cmd[end + 1] !== ' ' && cmd[end + 1] !== '\t') return null;
      toks.push({ bare, q: cmd.slice(j + 1, end), quote });
      i = end + 1;
    } else {
      toks.push({ bare });
      i = j;
    }
  }
  return toks;
}

const text = (t: Tok) => t.bare + (t.q ?? '');
const isFlag = (t: Tok) => t.bare.startsWith('-') || (t.bare === '' && t.q !== undefined && t.q.startsWith('-'));

/** A plain word (path, number, type): strict charset, quotes stripped, never a flag. */
function plain(t: Tok): string | null {
  const v = text(t);
  return PLAIN.test(t.bare) && (t.q === undefined || PLAIN.test(t.q)) && v !== '' && !v.startsWith('-') ? v : null;
}
/** A glob value: `*?[]` only when quoted. */
function glob(t: Tok): string | null {
  const v = text(t);
  if (t.q === undefined ? !PLAIN.test(t.bare) : !GLOB.test(t.q)) return null;
  return v !== '' && !v.startsWith('-') && !v.split('/').includes('..') ? v : null;
}
/** The grep/rg pattern: regex chars only when quoted; `$` and `\` not inside double quotes; no `$(`. */
function pattern(t: Tok): boolean {
  if (t.bare !== '' && t.q !== undefined) return false;
  if (t.q === undefined) return plain(t) !== null;
  return PATTERN.test(t.q) && !t.q.startsWith('-') && !t.q.includes('$(') && !(t.quote === '"' && /[$\\]/.test(t.q));
}

/** `--name=value` long flag whose value is a glob. */
function longGlob(t: Tok, names: string[]): boolean {
  const m = /^(--[a-z]+)=(.*)$/.exec(t.bare);
  if (!m || !names.includes(m[1])) return false;
  if (t.q === undefined) return PLAIN.test(m[2]) && m[2] !== '' && !m[2].split('/').includes('..');
  return m[2] === '' && glob({ bare: '', q: t.q, quote: t.quote }) !== null;
}

const shortFlags = (t: Tok, allowed: string) =>
  t.q === undefined && new RegExp(`^-[${allowed}]+$`).test(t.bare);

function pathsInside(paths: string[], projectDir: string): boolean {
  if (paths.length === 0) return false;
  return paths.every((p) => {
    if (insideRel(projectDir, p) === null) return false;
    // A dangling symlink would look inside lexically but point anywhere: refuse symlinks that do not resolve.
    const abs = path.isAbsolute(p) ? p : path.join(projectDir, p);
    try {
      if (lstatSync(abs).isSymbolicLink()) realpathSync(abs);
      return true;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' && !isSymlink(abs);
    }
  });
}
function isSymlink(abs: string): boolean {
  try { return lstatSync(abs).isSymbolicLink(); } catch { return false; }
}

/** Parses grep/rg/ls/cat/head/tail/wc: returns the non-flag operands, or null on any unrecognised flag. */
function operands(prog: string, toks: Tok[]): { args: Tok[] } | null {
  const args: Tok[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!isFlag(t)) { args.push(t); continue; }
    const next = toks[i + 1];
    switch (prog) {
      case 'grep':
        if (shortFlags(t, 'rnilLcwEFhHov') || longGlob(t, ['--include', '--exclude'])) break;
        return null;
      case 'rg':
        if (shortFlags(t, 'nilcwFS') || longGlob(t, ['--glob'])) break;
        if (t.q === undefined && t.bare === '-g' && next && glob(next) !== null) { i++; break; }
        if (t.q === undefined && t.bare === '-t' && next && /^[a-z]+$/.test(plain(next) ?? '')) { i++; break; }
        return null;
      case 'ls':
        if (shortFlags(t, 'laA1RhtS')) break;
        return null;
      case 'wc':
        if (shortFlags(t, 'lwcm')) break;
        return null;
      case 'head':
      case 'tail':
        if (t.q === undefined && /^-\d+$/.test(t.bare)) break;
        if (t.q === undefined && t.bare === '-n' && next && /^\d+$/.test(plain(next) ?? '')) { i++; break; }
        return null;
      default: // cat: no flags
        return null;
    }
  }
  return { args };
}

function findPaths(toks: Tok[]): string[] | null {
  const paths: string[] = [];
  let i = 0;
  for (; i < toks.length && !isFlag(toks[i]); i++) {
    const v = plain(toks[i]);
    if (v === null) return null;
    paths.push(v);
  }
  for (; i < toks.length; i++) {
    const t = toks[i];
    if (t.q !== undefined || !t.bare.startsWith('-')) return null;
    if (t.bare === '-print') continue;
    const v = toks[++i];
    if (!v) return null;
    if (['-name', '-iname', '-path', '-ipath'].includes(t.bare)) { if (glob(v) === null) return null; }
    else if (t.bare === '-type') { if (!/^[fdl]$/.test(plain(v) ?? '')) return null; }
    else if (t.bare === '-maxdepth' || t.bare === '-mindepth') { if (!/^\d+$/.test(plain(v) ?? '')) return null; }
    else return null;
  }
  return paths;
}

/** Read-only inspection inside the project: a fixed set of programs and flags, at least one path, all paths inside. */
function isReadOnlyInspection(cmd: string, projectDir: string): boolean {
  const toks = tokenize(cmd);
  if (!toks || toks.length < 2) return false;
  const [progTok, ...rest] = toks;
  if (progTok.q !== undefined) return false;
  const prog = progTok.bare;
  let paths: string[] | null;
  if (prog === 'find') {
    paths = findPaths(rest);
  } else if (['grep', 'rg', 'ls', 'cat', 'head', 'tail', 'wc'].includes(prog)) {
    const parsed = operands(prog, rest);
    if (!parsed) return false;
    let args = parsed.args;
    if (prog === 'grep' || prog === 'rg') {
      if (args.length < 2 || !pattern(args[0])) return false;
      args = args.slice(1);
    }
    // Recursive grep over the project root would read `.studio` (chats): ask instead of auto-allowing.
    const recursive = prog === 'grep' && rest.some((t) => isFlag(t) && t.q === undefined && /^-[a-zA-Z]*r/.test(t.bare));
    paths = [];
    for (const a of args) {
      const v = plain(a);
      if (v === null) return false;
      if (recursive && path.resolve(projectDir, v) === path.resolve(projectDir)) return false;
      paths.push(v);
    }
  } else return false;
  return paths !== null && pathsInside(paths, projectDir);
}

/**
 * `trustedMcp`: names of enabled MCP servers the user marked trusted. Their `mcp__<name>__*` tools auto-allow; every
 * other MCP tool asks (server names never contain `__`, so the prefix is unambiguous).
 * The built-in `mcp__studio__get_context` and `mcp__studio__load_skill` (exact names) are allowed: they only read
 * project data files and enabled skill files. Every other built-in Studio tool (e.g. `view_frame`, which uses the GPU) asks.
 */
export function decideTool(tool: string, input: Record<string, unknown>, projectDir: string, trustedMcp: readonly string[] = []): Decision {
  if (tool === 'mcp__studio__get_context' || tool === 'mcp__studio__load_skill') return 'allow';
  if (tool.startsWith('mcp__')) return trustedMcp.some((n) => tool.startsWith(`mcp__${n}__`)) ? 'allow' : 'ask';
  if (tool === 'Bash') {
    const cmd = typeof input.command === 'string' ? input.command.trim() : '';
    if (!cmd) return 'ask';
    if (MENTIONS_STUDIO_DIR.test(cmd)) return 'deny';
    if (isReadOnlyInspection(cmd, projectDir)) return 'allow';
    if (BASH_META.test(cmd)) return 'ask';
    return BASH_ALLOWED.some((re) => re.test(cmd)) ? 'allow' : 'ask';
  }
  if (HARMLESS_TOOLS.has(tool)) return 'allow';
  const isEdit = EDIT_TOOLS.has(tool);
  if (!isEdit && !READ_TOOLS.has(tool)) return 'ask';

  // Glob `pattern` / Grep `glob` carry a location too: no absolute, `~` or `..` escapes.
  for (const f of ['pattern', 'glob'] as const) {
    const v = input[f];
    if (typeof v === 'string' && MENTIONS_STUDIO_DIR.test(v) && (tool === 'Glob' || tool === 'Grep')) return 'deny';
    if (tool === 'Glob' || (tool === 'Grep' && f === 'glob')) {
      if (typeof v === 'string' && (path.isAbsolute(v) || v.startsWith('~') || v.includes('{') || v.split(/[\\/]/).includes('..'))) return 'deny';
    }
  }

  let decision: Decision = 'allow';
  let hasPath = false;
  for (const f of PATH_FIELDS) {
    const v = input[f];
    if (v === undefined) continue;
    hasPath = true;
    if (typeof v !== 'string') return 'deny';
    const rel = insideRel(projectDir, v);
    if (rel === null) return 'deny';
    if (hasStudioSegment(rel)) {
      if (!isSkillFileRel(rel) || (!isEdit && tool !== 'Read')) return 'deny';
      decision = 'ask';
      continue;
    }
    if (isEdit && hasGitSegment(rel)) return 'deny';
    if (isEdit && isProtected(rel)) decision = 'ask';
  }
  if (isEdit && !hasPath) return 'ask';
  return decision;
}

/** True for files whose edits are always shown in full and need approval (package manifests, scripts/). */
export function isProtectedFile(projectDir: string, file: string): boolean {
  const rel = insideRel(projectDir, file);
  return rel !== null && isProtected(rel);
}
