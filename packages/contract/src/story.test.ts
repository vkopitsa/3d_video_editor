import { describe, expect, it } from 'vitest';
import { storyWarnings, validateSceneStory, type SceneStory } from './story';

const scenes = (...story: SceneStory[]) => story.map((s, i) => ({ id: `s${i}`, label: `S${i}`, start: i * 20, end: (i + 1) * 20, ...s }));
const p = 'why';

describe('validateSceneStory', () => {
  it('accepts a scene with no story fields and with valid ones', () => {
    expect(validateSceneStory({ id: 'a' })).toEqual([]);
    expect(validateSceneStory({ id: 'a', role: 'hook', purpose: 'x', energy: 'peak' })).toEqual([]);
  });
  it('rejects an unknown role or energy and a bad purpose', () => {
    expect(validateSceneStory({ id: 'a', role: 'intro' })).toHaveLength(1);
    expect(validateSceneStory({ id: 'a', energy: 'high' })).toHaveLength(1);
    expect(validateSceneStory({ id: 'a', purpose: 5 })).toHaveLength(1);
    expect(validateSceneStory({ id: 'a', purpose: 'x'.repeat(201) })).toHaveLength(1);
  });
});

describe('storyWarnings', () => {
  it('is silent for a sound skeleton', () => {
    expect(storyWarnings(scenes(
      { role: 'hook', purpose: p }, { role: 'setup', purpose: p }, { role: 'progress', purpose: p }, { role: 'payoff', purpose: p },
      { role: 'setup', purpose: p }, { role: 'payoff', purpose: p },
    ))).toEqual([]);
  });
  it('gives one hint when no scene has a role, and nothing for no scenes', () => {
    expect(storyWarnings(scenes({}, {}))).toHaveLength(1);
    expect(storyWarnings([])).toEqual([]);
  });
  it('flags a scene without a role and a role without a purpose', () => {
    const w = storyWarnings(scenes({ role: 'hook', purpose: p }, {}, { role: 'payoff' }));
    expect(w).toContain('"S1" has no role.');
    expect(w).toContain('"S2" has no purpose (why the viewer cares).');
  });
  it('wants the hook first and only first, and a payoff last', () => {
    const w = storyWarnings(scenes({ role: 'setup', purpose: p }, { role: 'hook', purpose: p }, { role: 'progress', purpose: p }));
    expect(w).toContain('The first scene should be the hook.');
    expect(w).toContain('"S1" is a hook but not the first scene.');
    expect(w).toContain('The last scene should be the final payoff.');
  });
  it('flags a payoff with nothing set up since the last payoff', () => {
    const w = storyWarnings(scenes({ role: 'hook', purpose: p }, { role: 'payoff', purpose: p }, { role: 'payoff', purpose: p }));
    expect(w).toEqual(['"S2" pays off nothing. Put a setup or progress scene before it.']);
  });
  it('flags a hook longer than 45 s', () => {
    const w = storyWarnings([{ id: 'a', start: 0, end: 60, role: 'hook', purpose: p }, { id: 'b', start: 60, end: 90, role: 'payoff', purpose: p }]);
    expect(w).toEqual(['The hook runs 60 s. Keep it under 45 s (about 20 s by default).']);
  });
  it('flags three scenes in a row at the same energy, not two', () => {
    const ok = scenes({ role: 'hook', purpose: p, energy: 'peak' }, { role: 'setup', purpose: p, energy: 'peak' }, { role: 'payoff', purpose: p, energy: 'valley' });
    expect(storyWarnings(ok)).toEqual([]);
    const flat = scenes({ role: 'hook', purpose: p, energy: 'peak' }, { role: 'setup', purpose: p, energy: 'peak' }, { role: 'payoff', purpose: p, energy: 'peak' });
    expect(storyWarnings(flat)).toEqual(['"S0" to "S2": 3 scenes in a row at peak energy. Alternate peaks and valleys.']);
  });
});
