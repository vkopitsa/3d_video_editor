import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ADD_ASSET, menuModel, moveIndex, type MenuItem } from './menuModel';
import { CaptionsDialog } from '../captions/CaptionsDialog';
import { SettingsDialog } from '../settings/SettingsDialog';
import { useBindings, useShortcuts, type ActionId } from '../settings/shortcuts';
import { ExportDialog } from './ExportDialog';
import { AboutDialog, AlertDialog, NewProjectDialog, FormatDialog, CameraDialog, RenderRangeDialog } from './dialogs';
import { useProject } from '../projects/useProject';
import type { RenderUi } from '../render/useRender';

type Item = Exclude<MenuItem, { separator: true }>;
type Dialogs = { kind: 'new' } | { kind: 'range' } | { kind: 'export' } | { kind: 'format' } | { kind: 'camera' } | { kind: 'captions' } | { kind: 'settings' } | { kind: 'about' } | { kind: 'alert'; title: string; message: string } | null;

type Props = {
  /** Project title and folder, shown centred. */
  title?: string;
  projectPath?: string;
  /** Render actions and the current frame: only inside an open project. */
  render?: RenderUi;
  frame?: number;
  durationInFrames?: number;
};

/** Menu items whose shortcut label comes from the (customisable) key bindings. */
const ITEM_ACTION: Record<string, ActionId> = { 'new-project': 'new-project', 'open-project': 'open-project', settings: 'settings', render: 'render', 'undo-last': 'undo-last' };

const isItem = (it: MenuItem | undefined): it is Item => !!it && !('separator' in it);

/**
 * File / Edit / Render / Help. Click opens a menu; outside click or Escape closes it; arrow keys move (Right opens the
 * Open project submenu), Enter activates. Project shortcuts (New, Open, Settings, ...) come from Settings → Keyboard
 * shortcuts; Ctrl+Z is left to text editing.
 */
export const MenuBar: React.FC<Props> = ({ title, projectPath, render, frame = 0, durationInFrames = 1 }) => {
  const p = useProject();
  const menus = useMemo(() => menuModel({ project: p.project ?? null, projects: p.projects, working: p.working, rendering: p.rendering }), [p.project, p.projects, p.working, p.rendering]);
  const [open, setOpen] = useState<number | null>(null);
  const [active, setActive] = useState(-1);
  const [subActive, setSubActive] = useState<number | null>(null); // null: submenu closed
  const [dialog, setDialog] = useState<Dialogs>(null);
  const bar = useRef<HTMLDivElement>(null);

  const close = useCallback(() => { setOpen(null); setActive(-1); setSubActive(null); }, []);
  /** Opens menu `i` on its first item, or on `subId` with its submenu expanded. */
  const openMenu = useCallback((i: number, subId?: string) => {
    setOpen(i);
    const items = menus[i].items;
    const a = subId ? items.findIndex((it) => isItem(it) && it.id === subId) : moveIndex(items, -1, 1);
    setActive(a);
    const it = items[a];
    setSubActive(subId && isItem(it) && it.children ? moveIndex(it.children, -1, 1) : null);
  }, [menus]);

  const run = useCallback(async (id: string) => {
    close();
    const fail = (t: string) => (r: { ok: boolean; error?: string }) => { if (!r.ok) setDialog({ kind: 'alert', title: t, message: r.error ?? 'Failed.' }); };
    if (id.startsWith('open:')) { fail('Could not open the project')(await p.open(id.slice(5))); return; }
    switch (id) {
      case 'new-project': void p.refresh(); setDialog({ kind: 'new' }); break;
      case 'add-asset': window.dispatchEvent(new Event(ADD_ASSET)); break;
      case 'close-project': fail('Could not close the project')(await p.close()); break;
      case 'undo-last':
        if (!p.undoLast()) setDialog({ kind: 'alert', title: 'Not connected', message: 'Not connected to Studio, so nothing was undone. Wait for it to reconnect and try again.' });
        break;
      case 'export': setDialog({ kind: 'export' }); break;
      case 'render': render?.startRender(); break;
      case 'render-range': setDialog({ kind: 'range' }); break;
      case 'still': render?.finalStill(frame); break;
      case 'cancel-render': render?.cancel(); break;
      case 'format': setDialog({ kind: 'format' }); break;
      case 'camera': setDialog({ kind: 'camera' }); break;
      case 'captions': setDialog({ kind: 'captions' }); break;
      case 'settings': setDialog({ kind: 'settings' }); break;
      case 'about': setDialog({ kind: 'about' }); break;
    }
  }, [close, p, render, frame]);

  const find = (id: string): Item | undefined => menus.flatMap((m) => m.items).find((i): i is Item => isItem(i) && i.id === id);

  // Global shortcuts (useShortcuts skips them while a dialog is up or a text field has focus).
  const bindings = useBindings();
  const runIfEnabled = (id: string) => () => { if (find(id) && !find(id)!.disabled) void run(id); };
  useShortcuts({
    'new-project': runIfEnabled('new-project'),
    'open-project': () => { if (!find('open-project')?.disabled) openMenu(0, 'open-project'); },
    settings: runIfEnabled('settings'),
    render: runIfEnabled('render'),
    'undo-last': runIfEnabled('undo-last'),
  });

  // Keyboard navigation and outside click while a menu is open.
  useEffect(() => {
    if (open === null) return;
    const items = menus[open].items;
    const cur = items[active];
    const kids = isItem(cur) && !cur.disabled ? cur.children : undefined;
    const onKey = (e: KeyboardEvent) => {
      const handled = () => { e.preventDefault(); e.stopPropagation(); };
      switch (e.key) {
        case 'Escape': handled(); if (subActive !== null) setSubActive(null); else close(); break;
        case 'ArrowDown': case 'ArrowUp': {
          handled();
          const dir = e.key === 'ArrowDown' ? 1 : -1;
          if (subActive !== null && kids) setSubActive(moveIndex(kids, subActive, dir));
          else setActive(moveIndex(items, active, dir));
          break;
        }
        case 'ArrowRight':
          handled();
          if (subActive === null && kids) setSubActive(moveIndex(kids, -1, 1));
          else if (subActive === null) openMenu((open + 1) % menus.length);
          break;
        case 'ArrowLeft':
          handled();
          if (subActive !== null) setSubActive(null); else openMenu((open - 1 + menus.length) % menus.length);
          break;
        case 'Enter': case ' ': {
          handled();
          if (subActive !== null && kids) { const k = kids[subActive]; if (isItem(k) && !k.disabled) void run(k.id); }
          else if (kids) setSubActive(moveIndex(kids, -1, 1));
          else if (isItem(cur) && !cur.disabled) void run(cur.id);
          break;
        }
      }
    };
    const onDown = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) close(); };
    // A click into the preview iframe never reaches this document; it only blurs the window.
    const onBlur = () => close();
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, active, subActive, menus, close, openMenu, run]);

  const renderItems = (items: MenuItem[], act: number, onHover: (i: number) => void, sub: boolean) => (
    <ul className={sub ? 'menu-list submenu' : 'menu-list'} role="menu">
      {items.map((it, i) => {
        if (!isItem(it)) return <li key={`sep${i}`} className="menu-sep" role="separator" />;
        const isActive = i === act;
        const hasKids = !!it.children;
        return (
          <li key={it.id} role="menuitem" aria-disabled={it.disabled || undefined} aria-haspopup={hasKids || undefined}
            className={`menu-item${isActive ? ' active' : ''}${it.disabled ? ' disabled' : ''}`}
            title={it.reason}
            onMouseEnter={() => onHover(i)}
            onClick={(e) => {
              e.stopPropagation();
              if (it.disabled) return;
              if (hasKids) { setActive(i); setSubActive(moveIndex(it.children!, -1, 1)); return; }
              void run(it.id);
            }}>
            <span className="menu-label">{it.label}</span>
            {(ITEM_ACTION[it.id] ? bindings[ITEM_ACTION[it.id]] : it.shortcut) && <span className="menu-shortcut">{ITEM_ACTION[it.id] ? bindings[ITEM_ACTION[it.id]] : it.shortcut}</span>}
            {hasKids && <span className="menu-arrow">▸</span>}
            {hasKids && isActive && subActive !== null && !it.disabled && renderItems(it.children!, subActive, (k) => setSubActive(k), true)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="menubar" ref={bar}>
      <nav className="menus" role="menubar">
        {menus.map((m, i) => (
          <div key={m.label} className="menu">
            <button type="button" role="menuitem" aria-haspopup="true" aria-expanded={open === i}
              className={`menu-top${open === i ? ' open' : ''}`}
              onClick={() => (open === i ? close() : openMenu(i))}
              onMouseEnter={() => { if (open !== null && open !== i) openMenu(i); }}>
              {m.label}
            </button>
            {open === i && renderItems(m.items, active, (k) => {
              setActive(k);
              const it = m.items[k];
              setSubActive(isItem(it) && it.children && !it.disabled ? moveIndex(it.children, -1, 1) : null);
            }, false)}
          </div>
        ))}
      </nav>
      <div className="menubar-title">
        {title ? <><strong>{title}</strong>{projectPath && <span className="muted"> — {projectPath}</span>}</> : <span className="muted">No project open</span>}
      </div>
      <div className="menubar-right" />
      {dialog?.kind === 'new' && <NewProjectDialog existing={p.projects.map((x) => x.name)} onCreate={p.create} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'range' && render && <RenderRangeDialog durationInFrames={durationInFrames} onRender={(f) => render.startRender(f)} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'export' && <ExportDialog projectPath={projectPath ?? ''} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'camera' && <CameraDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'format' && <FormatDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'captions' && <CaptionsDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'settings' && <SettingsDialog onClose={() => setDialog(null)} mcpBlocked={p.project == null ? 'Open a project to manage its MCP servers.' : p.working ? 'Claude is still working on a request.' : p.rendering ? 'A render is running.' : null} />}
      {dialog?.kind === 'about' && <AboutDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'alert' && <AlertDialog title={dialog.title} message={dialog.message} onClose={() => setDialog(null)} />}
    </div>
  );
};
