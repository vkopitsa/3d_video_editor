import { isProtectedFile } from './permissions';

/** The complete content of what an approval would run or change; the UI renders it in full (scrollable). */
export type ApprovalDetail =
  | { kind: 'bash'; command: string; sensitive: boolean }
  | { kind: 'edit'; file: string; edits: { old: string; new: string }[]; sensitive: boolean }
  | { kind: 'write'; file: string; content: string; sensitive: boolean }
  | { kind: 'other'; json: string; sensitive: boolean };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function approvalDetail(tool: string, input: Record<string, unknown>, projectDir: string): ApprovalDetail {
  const file = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : undefined;
  const sensitive = file !== undefined && isProtectedFile(projectDir, file);
  if (tool === 'Bash') return { kind: 'bash', command: str(input.command), sensitive: false };
  if (tool === 'Write' && file !== undefined) return { kind: 'write', file, content: str(input.content), sensitive };
  if (tool === 'Edit' && file !== undefined) {
    return { kind: 'edit', file, edits: [{ old: str(input.old_string), new: str(input.new_string) }], sensitive };
  }
  if (tool === 'MultiEdit' && file !== undefined && Array.isArray(input.edits)) {
    const edits = input.edits.map((e) => ({ old: str((e as Record<string, unknown>)?.old_string), new: str((e as Record<string, unknown>)?.new_string) }));
    return { kind: 'edit', file, edits, sensitive };
  }
  return { kind: 'other', json: JSON.stringify(input, null, 2), sensitive };
}
