export type Pending = { key: string; name: string; size: number; kind: 'image' | 'pdf' | 'text'; previewUrl?: string; blob: Blob };

const MB = 1024 * 1024;
const MAX_FILES = 10;
const MAX_TOTAL = 30 * MB;
const MAX_IMAGE = 5 * MB;
const MAX_PDF = 20 * MB;
const MAX_TEXT = 300 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'srt', 'vtt', 'log', 'yml', 'yaml', 'toml', 'xml', 'html', 'css',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'sh', 'ini', 'cfg', 'conf', 'env', 'sql']);

const extOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase();

export function kindOf(f: { name: string; type: string }): Pending['kind'] | null {
  const ext = extOf(f.name);
  if (IMAGE_TYPES.has(f.type) || (!f.type && ext && IMAGE_EXT.has(ext))) return 'image';
  if (f.type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (f.type.startsWith('text/') || f.type === 'application/json' || (ext && TEXT_EXT.has(ext))) return 'text';
  return null;
}

/** Pure client-side pre-check; the server re-validates by content. Images over 5 MB pass: they are downscaled before upload. */
export function checkPending(list: { name: string; size: number; type: string }[]): { accepted: number[]; errors: string[] } {
  const accepted: number[] = [];
  const errors: string[] = [];
  let total = 0;
  let overCount = false;
  list.forEach((f, i) => {
    const kind = kindOf(f);
    if (!kind) { errors.push(`Claude can't read .${extOf(f.name) ?? 'unknown'} files`); return; }
    if (f.size === 0) { errors.push(`${f.name} is empty`); return; }
    if (kind === 'pdf' && f.size > MAX_PDF) { errors.push(`${f.name} is too large (max 20 MB)`); return; }
    if (kind === 'text' && f.size > MAX_TEXT) { errors.push(`${f.name} is too large (max 300 KB)`); return; }
    if (accepted.length >= MAX_FILES) {
      if (!overCount) errors.push(`Only ${MAX_FILES} files can be attached to one message`);
      overCount = true;
      return;
    }
    const counted = kind === 'image' ? Math.min(f.size, MAX_IMAGE) : f.size;
    if (total + counted > MAX_TOTAL) { errors.push(`${f.name} would take the message over 30 MB`); return; }
    total += counted;
    accepted.push(i);
  });
  return { accepted, errors };
}

/** Re-encodes to JPEG, halving the long side until the result is under maxBytes. Browser only. */
export async function downscaleImage(blob: Blob, maxBytes = MAX_IMAGE): Promise<Blob> {
  if (blob.size <= maxBytes) return blob;
  const bmp = await createImageBitmap(blob);
  try {
    let scale = 1;
    for (let i = 0; i < 8; i++) {
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; // JPEG has no alpha
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
      if (out && out.size <= maxBytes) return out;
      scale /= 2;
    }
    throw new Error('Could not shrink the image enough');
  } finally {
    bmp.close();
  }
}
