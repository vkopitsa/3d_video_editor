export type FormatId = '16:9' | '4:3' | '1:1' | '3:4' | '9:16';
export type FormatPreset = { id: FormatId; w: number; h: number; width: number; height: number };

const make = (id: FormatId, w: number, h: number, longSide = 1920): FormatPreset => {
  // 16:9 keeps the long side at 1920; every other ratio keeps the short side at 1080 (1440x1080, 1080x1920, ...).
  const short = Math.round((longSide * 9) / 16);
  const r = w / h;
  const width = r >= 1 ? (r === 16 / 9 ? longSide : Math.round(short * r)) : short;
  const height = r >= 1 ? short : Math.round(short / r);
  return { id, w, h, width: width - (width % 2), height: height - (height % 2) };
};

export const FORMAT_PRESETS: FormatPreset[] = [
  make('16:9', 16, 9), make('4:3', 4, 3), make('1:1', 1, 1), make('3:4', 3, 4), make('9:16', 9, 16),
];

/** Even width/height in pixels for a preset ratio ("16:9" -> 1920x1080 at the default long side). */
export function sizeForFormat(ratio: FormatId, longSide = 1920): { width: number; height: number } {
  const p = FORMAT_PRESETS.find((x) => x.id === ratio);
  if (!p) throw new Error(`unknown format ${ratio}`);
  const { width, height } = make(p.id, p.w, p.h, longSide);
  return { width, height };
}

/** The preset that matches the size exactly, else 'free'. */
export function formatOf(width: number, height: number): FormatId | 'free' {
  return FORMAT_PRESETS.find((p) => p.width === width && p.height === height)?.id ?? 'free';
}

export const MIN_SIDE = 16;
export const MAX_SIDE = 7680;

/** Error message for an unusable composition size, or null. */
export function validateSize(width: unknown, height: unknown): string | null {
  for (const [name, v] of [['width', width], ['height', height]] as const) {
    if (typeof v !== 'number' || !Number.isInteger(v)) return `${name} must be a whole number`;
    if (v < MIN_SIDE || v > MAX_SIDE) return `${name} must be between ${MIN_SIDE} and ${MAX_SIDE}`;
    if (v % 2) return `${name} must be even`;
  }
  return null;
}
