import { describe, expect, it } from 'vitest';
import { ACTIONS, actionFor, bindingsOf, comboFromEvent, conflicts, isTypingTarget } from './shortcuts';
import { DEFAULT_SETTINGS, sanitize } from './store';

const ev = (key: string, m: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
  ({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });

describe('shortcuts', () => {
  it('builds combos', () => {
    expect(comboFromEvent(ev(' '))).toBe('Space');
    expect(comboFromEvent(ev('n', { ctrlKey: true }))).toBe('Ctrl+N');
    expect(comboFromEvent(ev('ArrowLeft', { shiftKey: true }))).toBe('Shift+ArrowLeft');
    expect(comboFromEvent(ev('k', { ctrlKey: true, altKey: true, shiftKey: true, metaKey: true }))).toBe('Ctrl+Alt+Shift+Meta+K');
    expect(comboFromEvent(ev('Shift', { shiftKey: true }))).toBeNull();
  });
  it('defaults have no conflicts and unique ids', () => {
    expect(conflicts(bindingsOf({})).size).toBe(0);
    expect(new Set(ACTIONS.map((a) => a.id)).size).toBe(ACTIONS.length);
  });
  it('overrides replace defaults and can unbind', () => {
    const b = bindingsOf({ 'play-pause': 'K', 'go-start': '' });
    expect(actionFor('K', b)).toBe('play-pause');
    expect(actionFor('Space', b)).toBeNull();
    expect(actionFor('Home', b)).toBeNull();
    expect(actionFor('Ctrl+N', b)).toBe('new-project');
  });
  it('reports conflicts', () => {
    expect(conflicts(bindingsOf({ 'toggle-loop': 'Space' })).get('Space')).toEqual(['play-pause', 'toggle-loop']);
  });
  it('ignores text fields only', () => {
    expect(isTypingTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'text' } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'range' } as unknown as EventTarget)).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false);
  });
});

describe('settings sanitize', () => {
  it('falls back to defaults for junk', () => {
    expect(sanitize(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitize({ timeFormat: 'x', defaultRate: 3, loopByDefault: 'y', jumpSeconds: -1, shortcuts: { a: 1, b: 'K' } }))
      .toEqual({ ...DEFAULT_SETTINGS, shortcuts: { b: 'K' } });
  });
  it('keeps valid values', () => {
    const s = { timeFormat: 'sec', defaultRate: 2, loopByDefault: true, jumpSeconds: 5, shortcuts: { 'play-pause': 'K' } };
    expect(sanitize(s)).toEqual(s);
  });
});
