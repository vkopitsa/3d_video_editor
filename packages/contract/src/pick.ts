import type { HoverEvent, PickEvent, StudioInputProps } from './manifest';

export type StudioContextValue = StudioInputProps & { frame: number };

/** Minimal shape of the R3F pointer event that we rely on. */
export type PickableEvent = {
  stopPropagation: () => void;
  instanceId?: number;
  /** The hit mesh; used to skip ghosted (faded/hidden) geometry. */
  object?: unknown;
  point: { x: number; y: number; z: number };
};

type MaterialLike = { visible?: boolean; transparent?: boolean; opacity?: number };
const GHOST_OPACITY = 0.15;

/** True when the hit mesh is invisible, nearly transparent, or flagged `userData.noPick`: the pick should fall through to what is behind. */
export function isGhosted(object: unknown): boolean {
  const o = object as { userData?: { noPick?: boolean }; material?: MaterialLike | MaterialLike[] } | undefined;
  if (!o) return false;
  if (o.userData?.noPick === true) return true;
  const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
  if (mats.length === 0) return false;
  // A multi-material mesh is ghosted only if every material is.
  return mats.every((m) => m.visible === false || (m.transparent === true && (m.opacity ?? 1) < GHOST_OPACITY));
}

/** Click handler for a Part, or undefined when the editor is off (no handler attached). */
export function makePickHandler(
  id: string,
  ctx: StudioContextValue,
): ((e: PickableEvent) => void) | undefined {
  if (ctx.editor !== true) return undefined;
  return (e) => {
    if (isGhosted(e.object)) return; // let R3F deliver the event to the next intersection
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

/** Pointer-over handler for a Part, or undefined when the editor is off. */
export function makeHoverHandler(
  id: string,
  ctx: StudioContextValue,
): ((e: PickableEvent) => void) | undefined {
  if (ctx.editor !== true) return undefined;
  return (e) => {
    if (isGhosted(e.object)) return;
    e.stopPropagation();
    const event: HoverEvent = { partId: id, instance: e.instanceId };
    ctx.onHover?.(event);
  };
}

/** Pointer-out handler: reports no hover. */
export function makeUnhoverHandler(ctx: StudioContextValue): (() => void) | undefined {
  if (ctx.editor !== true) return undefined;
  return () => ctx.onHover?.(null);
}
