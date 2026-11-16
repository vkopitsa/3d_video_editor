import React, { useMemo, useState } from 'react';
import { PURPOSE_MAX, SCENE_ENERGIES, SCENE_ROLES, storyWarnings, type SceneEnergy, type SceneRole, type SceneStory } from '@studio/contract';
import { PROJECT_CHANGED, useManifest } from '../manifest';
import { api } from '../session';

const ROLE_LABEL: Record<SceneRole, string> = { hook: 'Hook', setup: 'Setup', progress: 'Progress', payoff: 'Payoff' };
const ENERGY_LABEL: Record<SceneEnergy, string> = { peak: 'Peak', valley: 'Valley' };
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const FIELDS = ['role', 'purpose', 'energy'] as const;

/**
 * The story skeleton: one row per scene with its role (hook, setup, progress, payoff), energy and purpose, plus the
 * structural warnings. Edits stay local until Save, which writes them to studio.json in one commit. Timing is never
 * changed here.
 */
export const StoryPanel: React.FC = () => {
  const m = useManifest();
  const [draft, setDraft] = useState<Record<string, SceneStory>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo(() => m.scenes.map((s) => ({ ...s, ...draft[s.id] })), [m.scenes, draft]);
  const warnings = useMemo(() => storyWarnings(rows), [rows]);
  const changed = useMemo(() => m.scenes.filter((s) => {
    const d = draft[s.id];
    return d && FIELDS.some((f) => f in d && (d[f] || undefined) !== (s[f] || undefined));
  }), [m.scenes, draft]);

  const edit = (id: string, patch: SceneStory) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const scenes = changed.map((s) => {
        const d = draft[s.id];
        return { id: s.id, ...Object.fromEntries(FIELDS.filter((f) => f in d).map((f) => [f, d[f] || null])) };
      });
      const r = await api('/api/story', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scenes }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Could not save (${r.status}).`);
      setDraft({});
      if (j.warning) setError(j.warning);
      window.dispatchEvent(new Event(PROJECT_CHANGED));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="story-panel">
      <div className="story-head">
        <span className="muted">{m.scenes.length} scenes</span>
        <span className="story-actions">
          <button type="button" disabled={!changed.length || busy} onClick={() => setDraft({})}>Revert</button>
          <button type="button" className="on" disabled={!changed.length || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        </span>
      </div>
      {error && (
        <div className="dialog-error" role="alert">
          {error} <button type="button" aria-label="Dismiss" onClick={() => setError(null)}>×</button>
        </div>
      )}
      <div className="story-warnings" role="status" aria-live="polite">
        {warnings.length === 0
          ? <div className="story-ok">Structure is sound: hook first, every payoff set up, payoff last.</div>
          : (
            <>
              <div className="story-warn-title">{warnings.length === 1 ? '1 thing to fix' : `${warnings.length} things to fix`}</div>
              <ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </>
          )}
      </div>
      <ol className="story-list">
        {rows.map((s, i) => (
          <li key={s.id} className={`story-scene${s.role ? ` role-${s.role}` : ''}`}>
            <div className="story-title">
              <span className="story-name">{i + 1}. {s.label}</span>
              <span className="muted">{mmss(s.start)}–{mmss(s.end)}</span>
            </div>
            <div className="story-fields">
              <select aria-label={`Role of ${s.label}`} value={s.role ?? ''} onChange={(e) => edit(s.id, { role: (e.target.value || undefined) as SceneRole | undefined })}>
                <option value="">No role</option>
                {SCENE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
              <select aria-label={`Energy of ${s.label}`} value={s.energy ?? ''} onChange={(e) => edit(s.id, { energy: (e.target.value || undefined) as SceneEnergy | undefined })}>
                <option value="">Energy</option>
                {SCENE_ENERGIES.map((r) => <option key={r} value={r}>{ENERGY_LABEL[r]}</option>)}
              </select>
            </div>
            <input
              type="text"
              aria-label={`Purpose of ${s.label}: why the viewer cares`}
              placeholder="Why the viewer cares here"
              maxLength={PURPOSE_MAX}
              value={s.purpose ?? ''}
              onChange={(e) => edit(s.id, { purpose: e.target.value })}
            />
          </li>
        ))}
      </ol>
    </div>
  );
};
