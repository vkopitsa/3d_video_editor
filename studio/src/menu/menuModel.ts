import { PROJECT_NAME } from '../../shared/projectName';

/** As listed by GET /api/projects. */
export type ProjectInfo = { name: string; title: string; open: boolean };

export type MenuState = { project: string | null; projects: ProjectInfo[]; working: boolean; rendering: boolean };

export type MenuItem =
  | { id: string; label: string; shortcut?: string; disabled?: boolean; reason?: string; children?: MenuItem[] }
  | { separator: true };

export type Menu = { label: 'File' | 'Edit' | 'Render' | 'Help'; items: MenuItem[] };

const NO_PROJECT = 'Open a project first.';
const WORKING = 'Claude is still working on a request.';
const RENDERING = 'A render is running.';

/** Disabled-with-reason when any reason applies, else enabled. */
const gate = (...reasons: (string | false | null)[]): { disabled?: boolean; reason?: string } => {
  const r = reasons.find((x): x is string => typeof x === 'string');
  return r ? { disabled: true, reason: r } : {};
};

/** The menu bar's contents for the current state: pure, so it is tested without a DOM. */
export function menuModel(s: MenuState): Menu[] {
  const busy = s.working ? WORKING : s.rendering ? RENDERING : null;
  const none = s.project === null ? NO_PROJECT : null;
  const openItems: MenuItem[] = s.projects.length
    ? s.projects.map((p) => {
      const isOpen = p.name === s.project;
      return { id: `open:${p.name}`, label: isOpen ? `✓ ${p.title}` : p.title, ...(isOpen ? { disabled: true, reason: 'This project is already open.' } : {}) };
    })
    : [{ id: 'open:none', label: 'No projects yet', disabled: true }];
  return [
    {
      label: 'File',
      items: [
        { id: 'new-project', label: 'New project…', shortcut: 'Ctrl+N', ...gate(busy) },
        { id: 'open-project', label: 'Open project', shortcut: 'Ctrl+O', ...gate(busy), children: openItems },
        { separator: true },
        { id: 'add-asset', label: 'Add asset…', ...gate(none, busy) },
        { id: 'export', label: 'Export…', ...gate(none, busy) },
        { separator: true },
        { id: 'settings', label: 'Settings…', shortcut: 'Ctrl+,' },
        { separator: true },
        { id: 'close-project', label: 'Close project', ...gate(none, busy) },
      ],
    },
    {
      label: 'Edit',
      items: [
        { id: 'undo-last', label: 'Undo last Claude change', ...gate(none, busy) },
        { id: 'format', label: 'Video format…', ...gate(none, busy) },
        { id: 'camera', label: 'Camera…', ...gate(none, busy) },
        { id: 'captions', label: 'Captions…', ...gate(none, busy) },
      ],
    },
    {
      label: 'Render',
      items: [
        { id: 'render', label: 'Render video', ...gate(none, busy) },
        { id: 'render-range', label: 'Render range…', ...gate(none, busy) },
        { id: 'still', label: 'Final still (current frame)', ...gate(none, busy) },
        { separator: true },
        { id: 'cancel-render', label: 'Cancel render', ...(s.rendering ? {} : { disabled: true, reason: 'No render is running.' }) },
      ],
    },
    {
      label: 'Help',
      items: [{ id: 'about', label: 'About Studio' }],
    },
  ];
}

const selectable = (it: MenuItem | undefined): boolean => !!it && !('separator' in it) && !it.disabled;

/** Next selectable index from `from` in direction `dir` (wrapping); -1 when nothing is selectable. */
export function moveIndex(items: MenuItem[], from: number, dir: 1 | -1): number {
  const n = items.length;
  if (!n) return -1;
  let i = from < 0 ? (dir === 1 ? -1 : n) : from;
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    if (selectable(items[i])) return i;
  }
  return -1;
}

/** Live validation message for the New project name field, or null when the name is valid and free. */
export function projectNameError(name: string, existing: string[]): string | null {
  if (!name) return 'Enter a folder name.';
  if (/[^a-z0-9-]/.test(name)) return 'Use lowercase letters, digits and dashes only.';
  if (!/^[a-z]/.test(name)) return 'Start with a letter.';
  if (name.length < 2) return 'Use at least 2 characters.';
  if (name.length > 40) return 'Use at most 40 characters.';
  if (!PROJECT_NAME.test(name)) return 'Use lowercase letters, digits and dashes only.';
  if (existing.includes(name)) return `A project named "${name}" already exists.`;
  return null;
}

/** Parses an "a-b" frame range (inclusive) for a video of `durationInFrames` frames. */
export function parseFrameRange(text: string, durationInFrames: number): { ok: true; frames: string } | { ok: false; error: string } {
  const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(text);
  if (!m) return { ok: false, error: 'Enter a range like 0-299.' };
  const a = Number(m[1]), b = Number(m[2]);
  const last = durationInFrames - 1;
  if (a > b) return { ok: false, error: 'The first frame must not be after the last.' };
  if (b > last) return { ok: false, error: `The video's last frame is ${last}.` };
  return { ok: true, frames: `${a}-${b}` };
}

/** Raised on the window by File → Add asset… (the Assets panel picks it up). */
export const ADD_ASSET = 'studio:add-asset';
