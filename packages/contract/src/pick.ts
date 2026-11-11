import type { PickEvent, StudioInputProps } from './manifest';

export type StudioContextValue = StudioInputProps & { frame: number };

/** Minimal shape of the R3F pointer event that we rely on. */
export type PickableEvent = {
  stopPropagation: () => void;
  instanceId?: number;
  point: { x: number; y: number; z: number };
};

/** Click handler for a Part, or undefined when the editor is off (no handler attached). */
export function makePickHandler(
  id: string,
  ctx: StudioContextValue,
): ((e: PickableEvent) => void) | undefined {
  if (ctx.editor !== true) return undefined;
  return (e) => {
    e.stopPropagation();
    const event: PickEvent = {
      partId: id,
      instance: e.instanceId,
      point: [e.point.x, e.point.y, e.point.z],
      frame: ctx.frame,
    };
    ctx.onPick?.(event);
  };
}
