import type { StudioManifest } from '@studio/contract';
import type { Tag } from '../../shared/tags';
import { sceneAt } from '../timeline/sceneAt';

/** The name of a part (or one instance of it): "Step" for an instance, "Steps" for the group. Chip and hover tooltip share it. */
export function partName(m: Pick<StudioManifest, 'parts'>, partId: string, instance?: number): string {
  const part = m.parts.find((p) => p.id === partId);
  return (instance !== undefined ? part?.instanceLabel : undefined) ?? part?.label ?? partId;
}

/** Display text for a part reference, same as the chip shows: "Step #4". */
export const partText = (m: Pick<StudioManifest, 'parts'>, partId: string, instance?: number): string =>
  instance !== undefined ? `${partName(m, partId, instance)} #${instance}` : partName(m, partId);

/** Builds a part tag; label from the manifest's parts, scene from the time of the frame. */
export function makePartTag(m: StudioManifest, partId: string, frame: number, instance?: number): Tag {
  const time = frame / m.fps;
  return {
    kind: 'part',
    partId,
    // Instanced parts read as the singular ("Step #4"), not the group label ("Steps #4").
    label: partName(m, partId, instance),
    ...(instance !== undefined ? { instance } : {}),
    frame,
    time,
    sceneId: sceneAt(time, m.scenes).id,
  };
}

export const sceneTag = (s: { id: string; label: string; start: number; end: number }): Tag =>
  ({ kind: 'scene', sceneId: s.id, label: s.label, start: s.start, end: s.end });
