import { useEffect, useRef } from 'react';
import { useSettings } from './store';

export type ActionId =
  | 'play-pause' | 'frame-back' | 'frame-forward' | 'jump-back' | 'jump-forward' | 'go-start' | 'go-end'
  | 'toggle-loop' | 'speed-down' | 'speed-up' | 'fullscreen' | 'toggle-time-format'
  | 'new-project' | 'open-project' | 'settings' | 'render' | 'undo-last';

export type Action = { id: ActionId; label: string; group: 'Playback' | 'View' | 'Project'; key: string };

/** Every action that can have a shortcut, with its default combo ('' = unbound by default). */
export const ACTIONS: Action[] = [
  { id: 'play-pause', label: 'Play / pause', group: 'Playback', key: 'Space' },
  { id: 'frame-back', label: 'Previous frame', group: 'Playback', key: 'ArrowLeft' },
  { id: 'frame-forward', label: 'Next frame', group: 'Playback', key: 'ArrowRight' },
  { id: 'jump-back', label: 'Jump back', group: 'Playback', key: 'Shift+ArrowLeft' },
  { id: 'jump-forward', label: 'Jump forward', group: 'Playback', key: 'Shift+ArrowRight' },
  { id: 'go-start', label: 'Go to start', group: 'Playback', key: 'Home' },
  { id: 'go-end', label: 'Go to end', group: 'Playback', key: 'End' },
  { id: 'toggle-loop', label: 'Toggle loop', group: 'Playback', key: 'L' },
  { id: 'speed-down', label: 'Slower', group: 'Playback', key: '-' },
  { id: 'speed-up', label: 'Faster', group: 'Playback', key: '=' },
  { id: 'fullscreen', label: 'Fullscreen preview', group: 'View', key: 'F' },
  { id: 'toggle-time-format', label: 'Toggle mm:ss / seconds', group: 'View', key: 'T' },
  { id: 'new-project', label: 'New project', group: 'Project', key: 'Ctrl+N' },
  { id: 'open-project', label: 'Open project', group: 'Project', key: 'Ctrl+O' },
  { id: 'settings', label: 'Settings', group: 'Project', key: 'Ctrl+,' },
  { id: 'render', label: 'Render video', group: 'Project', key: '' },
  { id: 'undo-last', label: 'Undo last Claude change', group: 'Project', key: '' },
];

const MODS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified']);

/** "Ctrl+Shift+K" for a key event, or null for a lone modifier. Letters are upper-case, ' ' is "Space". */
export function comboFromEvent(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (MODS.has(e.key)) return null;
  const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', key].filter(Boolean).join('+');
}

/** Effective combo per action: the user's override, else the default. */
export function bindingsOf(overrides: Record<string, string>): Record<ActionId, string> {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, overrides[a.id] ?? a.key])) as Record<ActionId, string>;
}

export function actionFor(combo: string, bindings: Record<ActionId, string>): ActionId | null {
  return (ACTIONS.find((a) => bindings[a.id] === combo)?.id) ?? null;
}

/** Combos bound to more than one action. */
export function conflicts(bindings: Record<ActionId, string>): Map<string, ActionId[]> {
  const by = new Map<string, ActionId[]>();
  for (const a of ACTIONS) { const c = bindings[a.id]; if (c) by.set(c, [...(by.get(c) ?? []), a.id]); }
  return new Map([...by].filter(([, ids]) => ids.length > 1));
}

/** Text fields keep their keys (typing a space or arrow in chat must not play the video). */
export function isTypingTarget(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  if (!t || !t.tagName) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit'].includes((t as HTMLInputElement).type);
}

export const useBindings = () => bindingsOf(useSettings().shortcuts);

/** Runs `handlers[action]` for its bound combo, except while typing or while a dialog is open. */
export function useShortcuts(handlers: Partial<Record<ActionId, () => void>>) {
  const bindings = useBindings();
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || document.querySelector('.dialog-backdrop')) return;
      const combo = comboFromEvent(e);
      const id = combo && actionFor(combo, bindings);
      const fn = id && ref.current[id];
      if (!fn) return;
      // Synthetic events (keys forwarded from the sandboxed preview) never trigger project actions.
      if (!e.isTrusted && ACTIONS.find((a) => a.id === id)?.group === 'Project') return;
      e.preventDefault();
      // A focused button would also "click" on Space/Enter keyup and undo the action (e.g. play, then pause).
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && typeof t.blur === 'function' && (combo === 'Space' || combo === 'Enter')) t.blur();
      fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings]);
}
