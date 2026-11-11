import { realpathSync } from 'node:fs';
import path from 'node:path';

export type Decision = 'allow' | 'deny' | 'ask';

const PATH_FIELDS = ['file_path', 'path', 'notebook_path'] as const;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);

/** Real path of `p`; for not-yet-existing files, resolves the deepest existing ancestor (symlinks, `..`). */
function realish(p: string): string {
  let cur = path.resolve(p);
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync(cur), ...tail.reverse());
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return path.resolve(p);
      tail.push(path.basename(cur));
      cur = parent;
    }
  }
}

function insideRel(projectDir: string, p: string): string | null {
  const root = realish(projectDir);
  const abs = realish(path.isAbsolute(p) ? p : path.join(projectDir, p));
  const rel = path.relative(root, abs);
  if (rel === '' ) return '';
  if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

/** Files whose edits need the user's approval: render script / package manifests. */
function isProtected(rel: string): boolean {
  const base = rel.split('/').pop()!;
  return rel.startsWith('scripts/') || base === 'package.json' || base === 'package-lock.json';
}

const WS = '[A-Za-z0-9@/_.-]+';
const ARG = '[A-Za-z0-9@%+=:,./_-]+';
const BASH_ALLOWED = [
  new RegExp(`^npm (?:-w ${WS} )?run typecheck(?: -w ${WS})?$`),
  new RegExp(`^npm (?:-w ${WS} )?run still -- ${ARG}(?: ${ARG})*(?: -w ${WS})?$`),
  new RegExp(`^npm (?:-w ${WS} )?test(?: -w ${WS})?$`),
];
const BASH_META = /;|&&|\||`|\$\(|[\n\r<>]|\.\.|(?:^|[ =])\/|~/;

const READONLY_PROGRAMS = new Set(['grep', 'rg', 'ls', 'cat', 'head', 'tail', 'wc', 'find']);
const FIND_UNSAFE = /^-(?:exec|execdir|delete|ok|okdir|fprint\w*|fls)$/;
const SHELL_META = /[;&|<>`$()\n\r\\]/;

/** Read-only inspection inside the project: one program, no shell syntax, every path-like arg inside the project. */
function isReadOnlyInspection(cmd: string, projectDir: string): boolean {
  if (SHELL_META.test(cmd)) return false;
  // Tokenize with simple quote support (no escapes, no nested shell syntax).
  const args: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let rest = cmd.replace(re, (_m, a, b, c) => { args.push(a ?? b ?? c); return ''; });
  if (rest.trim() || args.length === 0) return false;
  const [prog, ...params] = args;
  if (!READONLY_PROGRAMS.has(prog)) return false;
  if (prog === 'find' && params.some((p) => FIND_UNSAFE.test(p))) return false;
  for (const p of params) {
    if (p.startsWith('~')) return false;
    if (!p.includes('/') && p !== '..') continue; // option, pattern or bare name
    if (p.startsWith('-') || insideRel(projectDir, p) === null) return false;
  }
  return true;
}

export function decideTool(tool: string, input: Record<string, unknown>, projectDir: string): Decision {
  if (tool === 'Bash') {
    const cmd = typeof input.command === 'string' ? input.command.trim() : '';
    if (!cmd) return 'ask';
    if (isReadOnlyInspection(cmd, projectDir)) return 'allow';
    if (BASH_META.test(cmd)) return 'ask';
    return BASH_ALLOWED.some((re) => re.test(cmd)) ? 'allow' : 'ask';
  }
  const isEdit = EDIT_TOOLS.has(tool);
  if (!isEdit && !READ_TOOLS.has(tool)) return 'ask';

  // Glob `pattern` / Grep `glob` carry a location too: no absolute, `~` or `..` escapes.
  for (const f of ['pattern', 'glob'] as const) {
    const v = input[f];
    if (tool === 'Glob' || (tool === 'Grep' && f === 'glob')) {
      if (typeof v === 'string' && (path.isAbsolute(v) || v.startsWith('~') || v.split(/[\\/]/).includes('..'))) return 'deny';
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
    if (isEdit && isProtected(rel)) decision = 'ask';
  }
  if (isEdit && !hasPath) return 'ask';
  return decision;
}
