import React, { useEffect, useState } from 'react';
import { Dialog } from '../menu/dialogs';
import { McpPanel } from '../mcp/McpPanel';
import { DEFAULT_SETTINGS, RATES, setSettings, useSettings } from './store';
import { ACTIONS, comboFromEvent, conflicts, useBindings, type ActionId } from './shortcuts';

type Tab = 'general' | 'keys' | 'mcp';
const TABS: { id: Tab; label: string }[] = [{ id: 'general', label: 'General' }, { id: 'keys', label: 'Keyboard shortcuts' }, { id: 'mcp', label: 'MCP servers' }];

const General: React.FC = () => {
  const s = useSettings();
  return (
    <div className="dialog-form">
      <label>Time format
        <select value={s.timeFormat} onChange={(e) => setSettings({ timeFormat: e.target.value as 'mmss' | 'sec' })}>
          <option value="mmss">Minutes and seconds (03:23)</option>
          <option value="sec">Seconds (203s)</option>
        </select>
      </label>
      <label>Default playback speed
        <select value={s.defaultRate} onChange={(e) => setSettings({ defaultRate: Number(e.target.value) })}>
          {RATES.map((r) => <option key={r} value={r}>{r}x</option>)}
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={s.loopByDefault} onChange={(e) => setSettings({ loopByDefault: e.target.checked })} />&nbsp;Loop playback by default</label>
      <label>Jump step (seconds, for jump back / forward)
        <input type="number" min={0.1} max={60} step={0.5} value={s.jumpSeconds} onChange={(e) => setSettings({ jumpSeconds: Number(e.target.value) })} />
      </label>
      <div className="dialog-hint">Speed and loop apply the next time a project opens. Settings are saved in this browser.</div>
      <div className="dialog-buttons">
        <button onClick={() => { const { shortcuts: _s, ...general } = DEFAULT_SETTINGS; setSettings(general); }}>Reset general settings</button>
      </div>
    </div>
  );
};

const Keys: React.FC = () => {
  const s = useSettings();
  const bindings = useBindings();
  const [rec, setRec] = useState<ActionId | null>(null);
  const clash = conflicts(bindings);
  const set = (id: ActionId, combo: string) => setSettings({ shortcuts: { ...s.shortcuts, [id]: combo } });

  // While recording, the next key combo becomes the binding; Escape cancels. Capture phase so the dialog keeps it.
  useEffect(() => {
    if (!rec) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { setRec(null); return; }
      const combo = comboFromEvent(e);
      if (combo) { set(rec, combo); setRec(null); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div className="dialog-form">
      <div className="dialog-hint">Click a shortcut, then press the new keys (Escape cancels). Shortcuts don't fire while typing in a text field or while a dialog is open.</div>
      <table className="keys-table">
        <tbody>
          {ACTIONS.map((a, i) => {
            const combo = bindings[a.id];
            const bad = combo && clash.has(combo);
            return (
              <React.Fragment key={a.id}>
                {(i === 0 || ACTIONS[i - 1].group !== a.group) && <tr><th colSpan={3}>{a.group}</th></tr>}
                <tr>
                  <td>{a.label}</td>
                  <td>
                    <button className={`key-chip${rec === a.id ? ' on' : ''}${bad ? ' bad' : ''}`} title={bad ? 'Also bound to another action' : undefined}
                      onClick={() => setRec(rec === a.id ? null : a.id)}>
                      {rec === a.id ? 'Press keys…' : combo || '—'}
                    </button>
                  </td>
                  <td className="key-actions">
                    {combo && <button onClick={() => set(a.id, '')} title="Remove this shortcut">Clear</button>}
                    {combo !== a.key && <button onClick={() => { const { [a.id]: _, ...rest } = s.shortcuts; setSettings({ shortcuts: rest }); }} title={`Default: ${a.key || 'none'}`}>Reset</button>}
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      {clash.size > 0 && <div className="dialog-hint bad">Some keys are bound twice; only the first action in the list runs.</div>}
      <div className="dialog-buttons"><button onClick={() => setSettings({ shortcuts: {} })}>Reset all shortcuts</button></div>
    </div>
  );
};

/** File → Settings: General, Keyboard shortcuts, MCP servers. `mcpBlocked` is why MCP can't be edited now, if any. */
export const SettingsDialog: React.FC<{ onClose(): void; mcpBlocked?: string | null; initialTab?: Tab }> = ({ onClose, mcpBlocked, initialTab = 'general' }) => {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="Settings" onClose={onClose} locked={busy} className="captions-dialog settings-dialog">
      <div className="settings-tabs seg" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} disabled={busy} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      {tab === 'general' && <General />}
      {tab === 'keys' && <Keys />}
      {tab === 'mcp' && (mcpBlocked
        ? <div className="dialog-form"><div className="dialog-hint">{mcpBlocked}</div></div>
        : <McpPanel onClose={onClose} onBusy={setBusy} />)}
      {tab !== 'mcp' && <div className="dialog-buttons"><button className="on" onClick={onClose}>Close</button></div>}
    </Dialog>
  );
};
