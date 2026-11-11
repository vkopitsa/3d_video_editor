export type SceneDef = { id: string; label: string; start: number; end: number }; // seconds
export type PartInfo = { id: string; label: string; group: string; instanced?: boolean; instanceLabel?: string };
export type StudioManifest = {
  id: string; title: string; compositionId: string;
  fps: number; width: number; height: number; durationInFrames: number;
  scenes: SceneDef[]; parts: PartInfo[];
  subtitles?: string; // path relative to project dir
  scripts: { render: string; still: string; typecheck: string }; // npm script names
};
export type Quality = 'draft' | 'final';
export type PickEvent = { partId: string; instance?: number; point: [number, number, number]; frame: number };
export type HoverEvent = { partId: string; instance?: number };
export type StudioInputProps = {
  editor?: boolean; quality?: Quality;
  onPick?: (e: PickEvent) => void;
  onHover?: (e: HoverEvent | null) => void;
};

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EPS = 1e-6;

/** Returns a list of human-readable errors; [] if the manifest is valid. */
export function validateManifest(m: StudioManifest): string[] {
  const errors: string[] = [];

  const checkIds = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (!KEBAB.test(id)) errors.push(`${kind} id "${id}" is not kebab-case`);
      if (seen.has(id)) errors.push(`duplicate ${kind} id "${id}"`);
      seen.add(id);
    }
  };
  checkIds('scene', m.scenes.map((s) => s.id));
  checkIds('part', m.parts.map((p) => p.id));

  const total = m.durationInFrames / m.fps;
  const { scenes } = m;
  if (scenes.length === 0) {
    errors.push('no scenes defined');
    return errors;
  }
  for (let i = 1; i < scenes.length; i++) {
    const prev = scenes[i - 1];
    const cur = scenes[i];
    if (cur.start < prev.start - EPS) {
      errors.push(`scenes not sorted: "${cur.id}" starts before "${prev.id}"`);
    } else if (Math.abs(cur.start - prev.end) > EPS) {
      const kind = cur.start > prev.end ? 'gap' : 'overlap';
      errors.push(`${kind} between scenes "${prev.id}" (ends ${prev.end}) and "${cur.id}" (starts ${cur.start})`);
    }
  }
  if (Math.abs(scenes[0].start) > EPS) errors.push(`first scene starts at ${scenes[0].start}, expected 0`);
  const last = scenes[scenes.length - 1];
  if (Math.abs(last.end - total) > EPS) errors.push(`last scene ends at ${last.end}, expected ${total}`);
  return errors;
}
