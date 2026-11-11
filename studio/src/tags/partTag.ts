import type { StudioManifest } from '@studio/contract';
import type { Tag } from '../../shared/tags';
import { sceneAt } from '../timeline/sceneAt';

/** Builds a part tag; label from the manifest's parts, scene from the time of the frame. */
export function makePartTag(m: StudioManifest, partId: string, frame: number, instance?: number): Tag {
  const time = frame / m.fps;
  return {
    kind: 'part',
    partId,
    label: m.parts.find((p) => p.id === partId)?.label ?? partId,
    ...(instance !== undefined ? { instance } : {}),
    frame,
    time,
    sceneId: sceneAt(time, m.scenes).id,
  };
}

export const sceneTag = (s: { id: string; label: string; start: number; end: number }): Tag =>
  ({ kind: 'scene', sceneId: s.id, label: s.label, start: s.start, end: s.end });
