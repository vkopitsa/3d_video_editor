import { describe, expect, it } from 'vitest';
import { menuModel, moveIndex, parseFrameRange, projectNameError, type MenuItem, type MenuState } from './menuModel';

const projects = [
  { name: 'escalator', title: 'Escalator', open: true },
  { name: 'bridge-demo', title: 'Bridge demo', open: false },
];
const base: MenuState = { project: 'escalator', projects, working: false, rendering: false };
type Item = Exclude<MenuItem, { separator: true }>;
const all = (s: MenuState): Item[] => menuModel(s).flatMap((m) => m.items).filter((i): i is Item => !('separator' in i));
const item = (s: MenuState, id: string): Item => {
  const it = all(s).find((i) => i.id === id);
  if (!it) throw new Error(`no item ${id}`);
  return it;
};

describe('menuModel', () => {
  it('has the four menus in order', () => {
    expect(menuModel(base).map((m) => m.label)).toEqual(['File', 'Edit', 'Render', 'Help']);
  });

  it('places every item id in its menu', () => {
    const ids = menuModel(base).map((m) => m.items.filter((i): i is Item => !('separator' in i)).map((i) => i.id));
    expect(ids).toEqual([
      ['new-project', 'open-project', 'add-asset', 'export', 'close-project'],
      ['undo-last', 'format', 'camera', 'captions', 'mcp'],
      ['render', 'render-range', 'still', 'cancel-render'],
      ['about'],
    ]);
    expect(item(base, 'new-project').shortcut).toBe('Ctrl+N');
    expect(item(base, 'open-project').shortcut).toBe('Ctrl+O');
  });

  it('enables everything but cancel when idle with a project open', () => {
    for (const it of all(base)) expect(it.disabled ?? false, it.id).toBe(it.id === 'cancel-render');
  });

  it('disables project operations with a reason while Claude works or a render runs', () => {
    for (const s of [{ ...base, working: true }, { ...base, rendering: true }]) {
      for (const id of ['new-project', 'open-project', 'close-project']) {
        expect(item(s, id).disabled, id).toBe(true);
        expect(item(s, id).reason, id).toMatch(/\w/);
      }
    }
    expect(item({ ...base, working: true }, 'open-project').reason).toMatch(/Claude/);
    expect(item({ ...base, rendering: true }, 'open-project').reason).toMatch(/render/i);
  });

  it('disables project-bound items with no project open', () => {
    const s: MenuState = { ...base, project: null, projects: projects.map((p) => ({ ...p, open: false })) };
    for (const id of ['add-asset', 'export', 'close-project', 'undo-last', 'format', 'camera', 'captions', 'mcp', 'render', 'render-range', 'still']) {
      expect(item(s, id).disabled, id).toBe(true);
      expect(item(s, id).reason, id).toMatch(/project/i);
    }
    expect(item(s, 'new-project').disabled ?? false).toBe(false);
    expect(item(s, 'open-project').disabled ?? false).toBe(false);
    expect(item(s, 'about').disabled ?? false).toBe(false);
  });

  it('enables cancel-render only while rendering', () => {
    expect(item(base, 'cancel-render').disabled).toBe(true);
    expect(item({ ...base, rendering: true }, 'cancel-render').disabled ?? false).toBe(false);
    expect(item({ ...base, working: true }, 'cancel-render').disabled).toBe(true);
  });

  it('lists every project in the Open submenu and disables the open one', () => {
    const kids = item(base, 'open-project').children as Item[];
    expect(kids.map((k) => k.id)).toEqual(['open:escalator', 'open:bridge-demo']);
    expect(kids[0].disabled).toBe(true);
    expect(kids[0].label).toMatch(/Escalator/);
    expect(kids[0].reason).toMatch(/open/i);
    expect(kids[1].disabled ?? false).toBe(false);
    expect(kids[1].label).toMatch(/Bridge demo/);
  });

  it('shows a disabled placeholder when there are no projects', () => {
    const kids = item({ ...base, project: null, projects: [] }, 'open-project').children as Item[];
    expect(kids).toHaveLength(1);
    expect(kids[0].disabled).toBe(true);
  });
});

describe('moveIndex', () => {
  const items: MenuItem[] = [
    { id: 'a', label: 'A' }, { separator: true }, { id: 'b', label: 'B', disabled: true }, { id: 'c', label: 'C' },
  ];
  it('skips separators and disabled items and wraps', () => {
    expect(moveIndex(items, 0, 1)).toBe(3);
    expect(moveIndex(items, 3, 1)).toBe(0);
    expect(moveIndex(items, 0, -1)).toBe(3);
    expect(moveIndex(items, -1, 1)).toBe(0);
    expect(moveIndex(items, -1, -1)).toBe(3);
  });
  it('returns -1 when nothing is selectable', () => {
    expect(moveIndex([{ separator: true }, { id: 'x', label: 'X', disabled: true }], -1, 1)).toBe(-1);
  });
});

describe('projectNameError', () => {
  it('accepts valid names and explains invalid ones', () => {
    expect(projectNameError('bridge-demo', [])).toBeNull();
    expect(projectNameError('', [])).toMatch(/name/i);
    expect(projectNameError('Bridge', [])).toMatch(/lowercase/i);
    expect(projectNameError('1abc', [])).toMatch(/letter/i);
    expect(projectNameError('a', [])).toMatch(/2/);
    expect(projectNameError('a'.repeat(41), [])).toMatch(/40/);
    expect(projectNameError('a_b', [])).toMatch(/lowercase/i);
    expect(projectNameError('escalator', ['escalator'])).toMatch(/exists/i);
  });
});

describe('parseFrameRange', () => {
  it('accepts a-b within the video', () => {
    expect(parseFrameRange('0-99', 300)).toEqual({ ok: true, frames: '0-99' });
    expect(parseFrameRange(' 10 - 20 ', 300)).toEqual({ ok: true, frames: '10-20' });
    expect(parseFrameRange('299-299', 300)).toEqual({ ok: true, frames: '299-299' });
  });
  it('refuses malformed, reversed or out-of-range ranges', () => {
    for (const s of ['', 'abc', '5', '1-2-3', '-1-5', '1.5-3']) expect(parseFrameRange(s, 300).ok, s).toBe(false);
    expect(parseFrameRange('20-10', 300)).toMatchObject({ ok: false, error: expect.stringMatching(/before|after/i) });
    expect(parseFrameRange('0-300', 300)).toMatchObject({ ok: false, error: expect.stringMatching(/299/) });
  });
});
