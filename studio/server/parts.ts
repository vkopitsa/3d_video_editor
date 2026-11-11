import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PartInfo } from '@studio/contract';

async function* walk(dir: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (e.isFile() && e.name.endsWith('.tsx')) yield full;
  }
}

/** Finds `<Part id="<partId>"` (single or double quotes) in src/**\/*.tsx. Line is 1-based. */
export async function resolvePartSource(
  projectDir: string,
  partId: string,
): Promise<{ file: string; line: number } | null> {
  const escaped = partId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<Part\\b[^>]*?\\bid=(["'])${escaped}\\1`);
  for await (const file of walk(path.join(projectDir, 'src'))) {
    const text = await readFile(file, 'utf8');
    const m = re.exec(text);
    if (m) {
      const line = text.slice(0, m.index).split('\n').length;
      return { file: path.relative(projectDir, file).split(path.sep).join('/'), line };
    }
  }
  return null;
}

export function diffParts(before: PartInfo[], after: PartInfo[]): { removed: string[]; added: string[] } {
  const b = new Set(before.map((p) => p.id));
  const a = new Set(after.map((p) => p.id));
  return { removed: [...b].filter((id) => !a.has(id)), added: [...a].filter((id) => !b.has(id)) };
}
