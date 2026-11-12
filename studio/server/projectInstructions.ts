import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_INSTRUCTIONS_BYTES = 40 * 1024;

/** Content of the project's CLAUDE.md, else AGENTS.md (capped at 40 KB); '' when neither exists. */
export async function readProjectInstructions(projectDir: string): Promise<string> {
  for (const name of ['CLAUDE.md', 'AGENTS.md']) {
    try {
      const buf = await readFile(path.join(projectDir, name));
      const text = buf.subarray(0, MAX_INSTRUCTIONS_BYTES).toString('utf8').trim();
      if (!text) continue;
      return buf.length > MAX_INSTRUCTIONS_BYTES ? `${text}\n\n[${name} truncated at 40 KB]` : text;
    } catch { /* try the next file */ }
  }
  return '';
}
