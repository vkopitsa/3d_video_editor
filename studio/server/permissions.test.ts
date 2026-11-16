import { mkdtempSync, mkdirSync, symlinkSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { autoApproves, decideTool, toApproveMode } from './permissions';

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'perm-')));
const proj = path.join(root, 'projects', 'p');
mkdirSync(path.join(proj, 'src'), { recursive: true });
mkdirSync(path.join(root, 'studio'));
symlinkSync(path.join(root, 'studio'), path.join(proj, 'link'));
writeFileSync(path.join(root, 'secret.txt'), 'secret');
symlinkSync(path.join(root, 'secret.txt'), path.join(proj, 'pw'));
symlinkSync(path.join(root, 'nonexistent-target'), path.join(proj, 'pw-dangling'));
writeFileSync(path.join(proj, 'studio.json'), '{}');
writeFileSync(path.join(proj, 'src/a.tsx'), 'x');

mkdirSync(path.join(root, 'projects', 'p-evil'));
writeFileSync(path.join(root, 'projects', 'p-evil', 'x.txt'), 'x');

describe('decideTool: .. through symlinks and prefix tricks', () => {
  it('file tools deny link/../x in relative and absolute form', () => {
    for (const tool of ['Read', 'Edit', 'Write', 'MultiEdit']) {
      expect(decideTool(tool, { file_path: 'link/../x' }, proj)).toBe('deny');
      expect(decideTool(tool, { file_path: path.join(proj, 'link') + '/../x' }, proj)).toBe('deny');
    }
    expect(decideTool('NotebookEdit', { notebook_path: 'link/../n.ipynb' }, proj)).toBe('deny');
    expect(decideTool('Grep', { pattern: 'x', path: 'link/..' }, proj)).toBe('deny');
    expect(decideTool('Glob', { pattern: '*.ts', path: 'src/..' }, proj)).toBe('deny');
    expect(decideTool('Edit', { file_path: 'link/inside.txt' }, proj)).toBe('deny');
  });
  it('rejects a sibling dir sharing the project prefix', () => {
    expect(decideTool('Read', { file_path: path.join(root, 'projects', 'p-evil', 'x.txt') }, proj)).toBe('deny');
    expect(decideTool('Write', { file_path: proj + '-evil/y.txt' }, proj)).toBe('deny');
    expect(decideTool('Bash', { command: `cat ${proj}-evil/x.txt` }, proj)).toBe('ask');
  });
  it.each(['cat link/../secret.txt', 'ls link/..', 'grep -r x link/..', 'find link/.. -name x', 'wc -l link/../secret.txt', 'cat src/../studio.json', 'cat =bash'])('bash %s -> ask', (command) => {
    expect(decideTool('Bash', { command }, proj)).toBe('ask');
  });
});

describe('decideTool', () => {
  it('allows caption files and studio.json edits', () => {
    expect(decideTool('Write', { file_path: 'public/captions/en.srt' }, proj)).toBe('allow');
    expect(decideTool('Edit', { file_path: path.join(proj, 'public/captions/uk.srt') }, proj)).toBe('allow');
    expect(decideTool('Edit', { file_path: 'studio.json' }, proj)).toBe('allow');
  });
  it('allows edits inside project', () => {
    expect(decideTool('Edit', { file_path: path.join(proj, 'src/a.tsx') }, proj)).toBe('allow');
    expect(decideTool('Write', { file_path: 'src/new.tsx' }, proj)).toBe('allow');
    expect(decideTool('MultiEdit', { file_path: 'src/a.tsx' }, proj)).toBe('allow');
  });
  it('denies escapes', () => {
    expect(decideTool('Edit', { file_path: '../../studio/x' }, proj)).toBe('deny');
    expect(decideTool('Edit', { file_path: path.join(root, 'studio/x') }, proj)).toBe('deny');
    expect(decideTool('Write', { file_path: '/etc/passwd' }, proj)).toBe('deny');
    expect(decideTool('Edit', { file_path: 'link/x.ts' }, proj)).toBe('deny');
    expect(decideTool('Edit', { file_path: 'src/../../x' }, proj)).toBe('deny');
    expect(decideTool('NotebookEdit', { notebook_path: '/tmp/n.ipynb' }, proj)).toBe('deny');
    expect(decideTool('Read', { file_path: '/etc/passwd' }, proj)).toBe('deny');
  });
  it('asks for render script and package.json', () => {
    expect(decideTool('Edit', { file_path: 'scripts/render.mjs' }, proj)).toBe('ask');
    expect(decideTool('Edit', { file_path: 'package.json' }, proj)).toBe('ask');
  });
  it('allows reads', () => {
    expect(decideTool('Read', { file_path: 'src/a.tsx' }, proj)).toBe('allow');
    expect(decideTool('Glob', { pattern: '**/*.tsx' }, proj)).toBe('allow');
    expect(decideTool('Grep', { pattern: 'x', path: 'src' }, proj)).toBe('allow');
  });
  it('denies Glob/Grep pattern escapes', () => {
    expect(decideTool('Glob', { pattern: '/home/**' }, proj)).toBe('deny');
    expect(decideTool('Glob', { pattern: '../../**' }, proj)).toBe('deny');
    expect(decideTool('Glob', { pattern: 'src/../../**' }, proj)).toBe('deny');
    expect(decideTool('Grep', { pattern: 'x', glob: '../../**' }, proj)).toBe('deny');
    expect(decideTool('Grep', { pattern: 'x', path: '/etc' }, proj)).toBe('deny');
    expect(decideTool('Glob', { pattern: 'src/**/*.tsx' }, proj)).toBe('allow');
    expect(decideTool('Grep', { pattern: '/abs-looking-regex', glob: '*.tsx' }, proj)).toBe('allow');
  });
  it('edit without a path asks; ..foo is a legit name', () => {
    expect(decideTool('Edit', {}, proj)).toBe('ask');
    expect(decideTool('Write', { file_path: '..foo.ts' }, proj)).toBe('allow');
  });
  it('bash allowlist', () => {
    const b = (command: string) => decideTool('Bash', { command }, proj);
    expect(b('npm run typecheck')).toBe('allow');
    expect(b('npm run typecheck -w projects/escalator')).toBe('allow');
    expect(b('npm -w projects/escalator run typecheck')).toBe('allow');
    expect(b('npm run still -- --frame=1')).toBe('ask');
    expect(b('npm test')).toBe('ask');
    expect(b('npm test -w projects/escalator')).toBe('ask');
    expect(b('npm -w projects/escalator test')).toBe('ask');
    for (const c of ['npm install x', 'rm -rf /', 'git push', 'npm run typecheck; rm -rf x', 'npm test && ls',
      'npm test | cat', 'npm run still -- `id`', 'npm run still -- $(id)', 'npm run render', 'npm run still -- --out=/home/u/x.png', 'npm run still -- ../../x'])
      expect(b(c)).toBe('ask');
  });
  it('unknown tools ask', () => {
    expect(decideTool('WebFetch', {}, proj)).toBe('ask');
  });
  it.each([
    ['grep -rn "Gear" src', 'allow'],
    ['ls src/look', 'allow'],
    ['find src -name "*.tsx"', 'allow'],
    ['cat studio.json', 'allow'],
    ['grep -rn --include="*.tsx" Gear src', 'allow'],
    ['head -n 5 studio.json', 'allow'],
    ['tail -20 studio.json', 'allow'],
    ['wc -l studio.json', 'allow'],
    ['rg -n -g "*.tsx" Gear src', 'allow'],
    ['grep -rn "Gear|Step" src', 'allow'],
    ['grep -r x /etc', 'ask'],
    ['find . -delete', 'ask'],
    ['find src -exec rm {} +', 'ask'],
    ['cat ../../.ssh/id_rsa', 'ask'],
    ['grep x src | head', 'ask'],
    ['ls ~', 'ask'],
    ['cat link/x.ts', 'ask'],
    ['cd src && ls', 'ask'],
    ['cat $(echo a)', 'ask'],
    ['rm -rf src', 'ask'],
    ['cat {/etc/passwd,a}', 'ask'],
    ['ls {/,x}', 'ask'],
    ['cat src/*', 'ask'],
    ['cat src/?', 'ask'],
    ['cat sr[c]/a', 'ask'],
    ['rg --pre=bash x src', 'ask'],
    ['rg --pre sh x src', 'ask'],
    ['rg -L x src', 'ask'],
    ['rg --follow x src', 'ask'],
    ['rg -z x src', 'ask'],
    ['cat pw', 'ask'],
    ['cat pw-dangling', 'ask'],
    ['grep -R x src', 'ask'],
    ['grep -R x .', 'ask'],
    ['grep -r x .', 'ask'],
    ['grep -rn x ./', 'ask'],
    ['grep -r x src/..', 'ask'],
    ['grep -rn --include="*.tsx" x .', 'ask'],
    ['find -L . -name x', 'ask'],
    ['find src -follow', 'ask'],
    ['ls -L src', 'ask'],
    ['find src -fprint out', 'ask'],
    ['tail -f src/a.tsx', 'ask'],
    ['tail -F src/a.tsx', 'ask'],
    ['cat', 'ask'],
    ['grep x', 'ask'],
    ['grep x -r', 'ask'],
    ['head -q', 'ask'],
    ['wc --files0-from=-', 'ask'],
    ['wc -l', 'ask'],
    ['cat -', 'ask'],
    ['rg x', 'ask'],
    ['ls', 'ask'],
    ['find -name x', 'ask'],
    ['grep --file=/etc/passwd x src', 'ask'],
    ['grep -f /etc/passwd src', 'ask'],
    ['grep "-f/etc/passwd" src', 'ask'],
    ['grep -d recurse x src', 'ask'],
    ['cat /proc/self/root/etc/passwd', 'ask'],
    ['grep "$HOME" src', 'ask'],
    ['grep "a`id`" src', 'ask'],
    ['grep x src/a.tsx ; ls', 'ask'],
    ['cat src/a.tsx > /tmp/x', 'ask'],
    ['cat "src/a.tsx"x', 'ask'],
    ['/bin/cat studio.json', 'ask'],
    ['FOO=1 cat studio.json', 'ask'],
    ['find src -name x -print0', 'ask'],
    ['find src -type f -ls', 'ask'],
    ['ls -d src', 'ask'],
    ['cat !x', 'ask'],
  ])('bash read-only: %s -> %s', (command, want) => {
    expect(decideTool('Bash', { command }, proj)).toBe(want);
  });
});

describe('decideTool: explicit harmless tools, .git, braces', () => {
  it('auto-allows only the named side-effect-free tools', () => {
    expect(decideTool('TodoWrite', { todos: [] }, proj)).toBe('allow');
    for (const t of ['WebFetch', 'WebSearch', 'Task', 'Agent', 'SomethingNew', 'KillShell']) expect(decideTool(t, {}, proj)).toBe('ask');
  });
  it('denies writes to .git and any .git segment inside the project', () => {
    for (const f of ['.git/config', 'sub/.git/hooks/pre-commit', path.join(proj, '.git', 'config'), 'src/../.git/x', 'a/.GIT/config', '.git']) {
      for (const tool of ['Write', 'Edit', 'MultiEdit']) expect(decideTool(tool, { file_path: f }, proj)).toBe('deny');
    }
    expect(decideTool('NotebookEdit', { notebook_path: 'x/.git/n.ipynb' }, proj)).toBe('deny');
    expect(decideTool('Write', { file_path: '.github/x.yml' }, proj)).toBe('allow');
    expect(decideTool('Write', { file_path: 'src/.gitkeep' }, proj)).toBe('allow');
  });
  it('asks for .gitmodules / .gitattributes edits', () => {
    expect(decideTool('Write', { file_path: '.gitattributes' }, proj)).toBe('ask');
    expect(decideTool('Edit', { file_path: 'x/.gitmodules' }, proj)).toBe('ask');
  });
  it('denies brace patterns in Glob / Grep glob', () => {
    expect(decideTool('Glob', { pattern: '{..,src}/*' }, proj)).toBe('deny');
    expect(decideTool('Grep', { pattern: 'x', glob: '{src,..}/*.ts' }, proj)).toBe('deny');
    expect(decideTool('Glob', { pattern: 'src/**/*.ts' }, proj)).toBe('allow');
  });
});

describe('decideTool: .studio/skills/<name>/SKILL.md is ask-only', () => {
  it('asks for the exact skill file', () => {
    for (const tool of ['Write', 'Edit', 'MultiEdit', 'Read']) {
      expect(decideTool(tool, { file_path: '.studio/skills/x/SKILL.md' }, proj)).toBe('ask');
      expect(decideTool(tool, { file_path: path.join(proj, '.studio/skills/my-skill1/SKILL.md') }, proj)).toBe('ask');
    }
  });
  it('denies everything else under .studio', () => {
    for (const f of ['.studio/mcp.json', '.studio/skills.json', '.studio/skills/x/other.md', '.studio/skills/Bad_Name/SKILL.md',
      '.studio/skills/x/y/SKILL.md', '.STUDIO/skills/x/SKILL.md', '.studio/Skills/x/SKILL.md', '.studio/skills/x/skill.md',
      '.studio/skills/x/SKILL.md/z', '.studio/skills/../mcp.json', '.studio/skills/-x/SKILL.md', '.studio/skills/X/SKILL.md']) {
      for (const tool of ['Write', 'Edit', 'Read']) expect(decideTool(tool, { file_path: f }, proj)).toBe('deny');
    }
    expect(decideTool('Grep', { pattern: 'x', path: '.studio/skills/x/SKILL.md' }, proj)).toBe('deny');
  });
});

describe('decideTool: .studio (MCP config) is off limits', () => {
  it('denies reads and writes of any .studio path', () => {
    for (const f of ['.studio/mcp.json', 'a/.STUDIO/x', path.join(proj, '.studio', 'mcp.json'), '.studio']) {
      for (const tool of ['Write', 'Edit', 'MultiEdit', 'Read']) expect(decideTool(tool, { file_path: f }, proj)).toBe('deny');
    }
    expect(decideTool('Grep', { pattern: 'x', path: '.studio' }, proj)).toBe('deny');
    expect(decideTool('Glob', { pattern: '.studio/*' }, proj)).toBe('deny');
    expect(decideTool('Grep', { pattern: 'x', glob: '.studio/**' }, proj)).toBe('deny');
    expect(decideTool('Write', { file_path: 'src/studio.ts' }, proj)).toBe('allow');
  });
  it('denies Bash that mentions .studio, even read-only ones', () => {
    for (const command of ['cat .studio/mcp.json', 'echo x > .studio/mcp.json', 'ls .studio', 'npm run typecheck .studio']) {
      expect(decideTool('Bash', { command }, proj)).toBe('deny');
    }
  });
});

describe('decideTool: MCP tools', () => {
  it('asks for MCP tools unless the server is trusted', () => {
    expect(decideTool('mcp__fs__read', {}, proj)).toBe('ask');
    expect(decideTool('mcp__fs__read', {}, proj, [])).toBe('ask');
    expect(decideTool('mcp__fs__read', {}, proj, ['fs'])).toBe('allow');
    expect(decideTool('mcp__fs__a__b', {}, proj, ['fs'])).toBe('allow');
  });
  it('allows only the exact built-in get_context tool', () => {
    expect(decideTool('mcp__studio__get_context', { topic: 'overview' }, proj)).toBe('allow');
    expect(decideTool('mcp__studio__get_context_x', {}, proj)).toBe('ask');
    expect(decideTool('mcp__studio2__get_context', {}, proj)).toBe('ask');
    expect(decideTool('mcp__other__get_context', {}, proj)).toBe('ask');
  });
  it('allows only the exact built-in load_skill tool', () => {
    expect(decideTool('mcp__studio__load_skill', { name: 'a' }, proj)).toBe('allow');
    expect(decideTool('mcp__studio__load_skill2', {}, proj)).toBe('ask');
    expect(decideTool('mcp__other__load_skill', {}, proj)).toBe('ask');
  });
  it('trust is per server and prefix-exact', () => {
    expect(decideTool('mcp__studio__view_frame', { frame: 1 }, proj)).toBe('ask');
    expect(decideTool('mcp__studio__view_frame', { frame: 1 }, proj, [])).toBe('ask');
    expect(decideTool('mcp__fs2__read', {}, proj, ['fs'])).toBe('ask');
    expect(decideTool('mcp__other__read', {}, proj, ['fs'])).toBe('ask');
    expect(decideTool('mcp__fs', {}, proj, ['fs'])).toBe('ask');
    expect(decideTool('fs__read', {}, proj, ['fs'])).toBe('ask');
  });
  it('does not widen other tools', () => {
    expect(decideTool('WebFetch', {}, proj, ['fs'])).toBe('ask');
    expect(decideTool('Bash', { command: 'rm -rf x' }, proj, ['fs'])).toBe('ask');
  });
});

describe('decideTool: MCP config lives outside the project', () => {
  const cfg = path.join(tmpdir(), 'home', '.config', 'studio', 'mcp', '0123456789abcdef.json');
  it('does not auto-allow Read or Bash on it', () => {
    expect(decideTool('Read', { file_path: cfg }, proj)).not.toBe('allow');
    expect(decideTool('Bash', { command: `cat ${cfg}` }, proj)).not.toBe('allow');
    expect(decideTool('Bash', { command: 'grep -r x ~/.config/studio' }, proj)).not.toBe('allow');
  });
  it('does not auto-allow the OAuth credential store', () => {
    const oauth = path.join(tmpdir(), 'home', '.config', 'studio', 'mcp-oauth', '0123456789abcdef.json');
    expect(decideTool('Read', { file_path: oauth }, proj)).not.toBe('allow');
    expect(decideTool('Bash', { command: `cat ${oauth}` }, proj)).not.toBe('allow');
    expect(decideTool('Bash', { command: 'cat ~/.config/studio/mcp-oauth/*.json' }, proj)).not.toBe('allow');
  });
});

describe('agent instruction files and approve modes', () => {
  it('edits to CLAUDE.md / AGENTS.md at the project root ask; reads stay allowed', () => {
    for (const f of ['CLAUDE.md', 'AGENTS.md']) {
      expect(decideTool('Edit', { file_path: f }, proj)).toBe('ask');
      expect(decideTool('Write', { file_path: path.join(proj, f) }, proj)).toBe('ask');
      expect(decideTool('Read', { file_path: f }, proj)).toBe('allow');
    }
  });
  it('autoApproves: ask never, edits only for edit tools, auto for all; unknown modes become ask', () => {
    expect(autoApproves('ask', 'Edit')).toBe(false);
    expect(autoApproves('edits', 'Edit')).toBe(true);
    expect(autoApproves('edits', 'Write')).toBe(true);
    expect(autoApproves('edits', 'Bash')).toBe(false);
    expect(autoApproves('edits', 'mcp__x__y')).toBe(false);
    expect(autoApproves('auto', 'Bash')).toBe(true);
    expect(toApproveMode('auto')).toBe('auto');
    expect(toApproveMode('yolo')).toBe('ask');
    expect(toApproveMode(undefined)).toBe('ask');
  });
});
