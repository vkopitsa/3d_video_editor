/**
 * Story structure of a video: every scene has a role in the skeleton (hook, setup, progress, payoff), a one-line
 * purpose (why the viewer cares) and an energy level. This is metadata only: it never moves a scene boundary.
 */
export const SCENE_ROLES = ['hook', 'setup', 'progress', 'payoff'] as const;
export type SceneRole = (typeof SCENE_ROLES)[number];
export const SCENE_ENERGIES = ['peak', 'valley'] as const;
export type SceneEnergy = (typeof SCENE_ENERGIES)[number];
export const PURPOSE_MAX = 200;
/** Longest hook that still counts as a hook, in seconds (the default target is ~20 s). */
export const HOOK_MAX_SECONDS = 45;

export type SceneStory = { role?: SceneRole; purpose?: string; energy?: SceneEnergy };
type StoryScene = SceneStory & { id: string; label?: string; start: number; end: number };

/** Errors in the story fields of one scene (wrong role, energy or purpose type); [] if valid. */
export function validateSceneStory(s: { id: string; role?: unknown; purpose?: unknown; energy?: unknown }): string[] {
  const errors: string[] = [];
  if (s.role !== undefined && !(SCENE_ROLES as readonly unknown[]).includes(s.role)) errors.push(`scene "${s.id}" role must be one of ${SCENE_ROLES.join(', ')}`);
  if (s.energy !== undefined && !(SCENE_ENERGIES as readonly unknown[]).includes(s.energy)) errors.push(`scene "${s.id}" energy must be one of ${SCENE_ENERGIES.join(', ')}`);
  if (s.purpose !== undefined && (typeof s.purpose !== 'string' || s.purpose.length > PURPOSE_MAX)) errors.push(`scene "${s.id}" purpose must be text of at most ${PURPOSE_MAX} characters`);
  return errors;
}

/**
 * Holes in the story skeleton, as human-readable warnings; [] when the structure is sound. Unlike validateManifest
 * errors these never make studio.json invalid: a project may have no roles at all.
 */
export function storyWarnings(scenes: StoryScene[]): string[] {
  const name = (s: StoryScene) => `"${s.label || s.id}"`;
  if (!scenes.length) return [];
  if (!scenes.some((s) => s.role)) return ['No story roles yet. Give every scene a role: hook, setup, progress or payoff.'];
  const out: string[] = [];
  for (const s of scenes) {
    if (!s.role) out.push(`${name(s)} has no role.`);
    else if (!s.purpose?.trim()) out.push(`${name(s)} has no purpose (why the viewer cares).`);
  }
  const first = scenes[0];
  if (first.role && first.role !== 'hook') out.push('The first scene should be the hook.');
  if (first.role === 'hook' && first.end - first.start > HOOK_MAX_SECONDS + 1e-6) {
    out.push(`The hook runs ${Math.round(first.end - first.start)} s. Keep it under ${HOOK_MAX_SECONDS} s (about 20 s by default).`);
  }
  let open = false; // a hook, setup or progress since the last payoff
  scenes.forEach((s, i) => {
    if (s.role === 'hook' && i > 0) out.push(`${name(s)} is a hook but not the first scene.`);
    if (s.role === 'payoff') {
      if (!open) out.push(`${name(s)} pays off nothing. Put a setup or progress scene before it.`);
      open = false;
    } else if (s.role) open = true;
  });
  const last = scenes[scenes.length - 1];
  if (last.role && last.role !== 'payoff') out.push('The last scene should be the final payoff.');
  for (let i = 0; i < scenes.length; ) {
    let j = i;
    while (j + 1 < scenes.length && scenes[i].energy && scenes[j + 1].energy === scenes[i].energy) j++;
    if (j - i >= 2) out.push(`${name(scenes[i])} to ${name(scenes[j])}: ${j - i + 1} scenes in a row at ${scenes[i].energy} energy. Alternate peaks and valleys.`);
    i = j + 1;
  }
  return out;
}
