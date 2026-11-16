import type { HoverEvent, PickEvent, Quality } from '@studio/contract/src/manifest';

/**
 * postMessage protocol between the Studio shell and the sandboxed preview iframe.
 * The preview runs agent-written code on another origin; the shell treats everything it sends as untrusted
 * and validates the shape (parseFromPreview) in addition to event.origin / event.source.
 */
export const BRIDGE = 'studio-preview-v1';

export type ToPreview =
  | { type: 'init'; frame: number; rate: number; loop: boolean; editor: boolean; quality: Quality }
  | { type: 'seek'; frame: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'rate'; rate: number }
  | { type: 'loop'; loop: boolean }
  | { type: 'quality'; quality: Quality }
  /** Files in the project changed (e.g. public/captions/*.srt): the preview refetches what it caches. */
  | { type: 'files-changed' };

export type FromPreview =
  | { type: 'ready' }
  | { type: 'state'; frame: number; playing: boolean }
  | { type: 'pick'; event: PickEvent }
  | { type: 'hover'; event: HoverEvent | null; x: number; y: number }
  /** A key pressed while the preview has focus, so playback shortcuts keep working there. */
  | { type: 'key'; key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

export type Limits = { durationInFrames: number; partIds: ReadonlySet<string> };

const RATES = new Set([0.5, 1, 2]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFrame = (v: unknown, max = Infinity): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isQuality = (v: unknown): v is Quality => v === 'draft' || v === 'final';

function partRef(e: unknown, lim: Limits): { partId: string; instance?: number } | null {
  if (!isObj(e) || typeof e.partId !== 'string' || !lim.partIds.has(e.partId)) return null;
  if (e.instance !== undefined && !isFrame(e.instance)) return null;
  return { partId: e.partId, ...(e.instance !== undefined ? { instance: e.instance as number } : {}) };
}

export function parseFromPreview(data: unknown, lim: Limits): FromPreview | null {
  if (!isObj(data) || data.ns !== BRIDGE) return null;
  switch (data.type) {
    case 'ready': return { type: 'ready' };
    case 'state':
      return isFrame(data.frame, lim.durationInFrames) && typeof data.playing === 'boolean'
        ? { type: 'state', frame: data.frame, playing: data.playing } : null;
    case 'pick': {
      const ref = partRef(data.event, lim);
      const ev = data.event as Record<string, unknown>;
      if (!ref || !Array.isArray(ev.point) || ev.point.length !== 3 || !ev.point.every(isNum) || !isFrame(ev.frame, lim.durationInFrames)) return null;
      return { type: 'pick', event: { ...ref, point: ev.point as [number, number, number], frame: ev.frame } };
    }
    case 'hover': {
      if (data.event === null) return { type: 'hover', event: null, x: 0, y: 0 };
      const ref = partRef(data.event, lim);
      return ref && isNum(data.x) && isNum(data.y) ? { type: 'hover', event: ref, x: data.x, y: data.y } : null;
    }
    case 'key': {
      const mods = ['ctrlKey', 'altKey', 'shiftKey', 'metaKey'] as const;
      if (typeof data.key !== 'string' || !data.key || data.key.length > 20 || !mods.every((k) => typeof data[k] === 'boolean')) return null;
      return { type: 'key', key: data.key, ctrlKey: data.ctrlKey as boolean, altKey: data.altKey as boolean, shiftKey: data.shiftKey as boolean, metaKey: data.metaKey as boolean };
    }
    default: return null;
  }
}

export function parseToPreview(data: unknown): ToPreview | null {
  if (!isObj(data) || data.ns !== BRIDGE) return null;
  switch (data.type) {
    case 'init':
      return isFrame(data.frame) && RATES.has(data.rate as number) && typeof data.loop === 'boolean' && typeof data.editor === 'boolean' && isQuality(data.quality)
        ? { type: 'init', frame: data.frame, rate: data.rate as number, loop: data.loop, editor: data.editor, quality: data.quality } : null;
    case 'seek': return isFrame(data.frame) ? { type: 'seek', frame: data.frame } : null;
    case 'play': return { type: 'play' };
    case 'pause': return { type: 'pause' };
    case 'rate': return RATES.has(data.rate as number) ? { type: 'rate', rate: data.rate as number } : null;
    case 'loop': return typeof data.loop === 'boolean' ? { type: 'loop', loop: data.loop } : null;
    case 'quality': return isQuality(data.quality) ? { type: 'quality', quality: data.quality } : null;
    case 'files-changed': return { type: 'files-changed' };
    default: return null;
  }
}

/** The shell origin passed to the preview as ?parent=; only a local http origin is believed. */
export function trustedParentOrigin(search: string): string | null {
  const p = new URLSearchParams(search).get('parent');
  return p && /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(p) ? p : null;
}

export const post = (target: Window, msg: ToPreview | FromPreview, origin: string): void => target.postMessage({ ns: BRIDGE, ...msg }, origin);
