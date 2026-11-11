import type { SceneDef } from '@studio/contract';

/** The scene containing `time` (seconds). Past the end returns the last scene, before the start the first. */
export function sceneAt(time: number, scenes: SceneDef[]): SceneDef {
  for (const s of scenes) if (time >= s.start && time < s.end) return s;
  return time < scenes[0].start ? scenes[0] : scenes[scenes.length - 1];
}
