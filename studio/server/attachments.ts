import { randomUUID } from 'node:crypto';
import express from 'express';
import type { ContentBlockParam } from '@anthropic-ai/sdk/resources';

export type ContentBlock = ContentBlockParam;
export type Attachment = { id: string; name: string; kind: 'image' | 'pdf' | 'text'; mediaType: string; data: Buffer };

const MB = 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * MB;
export const MAX_PDF_BYTES = 20 * MB;
export const MAX_TEXT_BYTES = 300 * 1024;
export const MAX_FILES = 10;
export const MAX_TOTAL_BYTES = 30 * MB;
const TTL_MS = 30 * 60 * 1000;

const startsWith = (b: Buffer, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

function sniff(b: Buffer): { kind: 'image' | 'pdf'; mediaType: string } | null {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'image', mediaType: 'image/png' };
  if (startsWith(b, [0xff, 0xd8, 0xff])) return { kind: 'image', mediaType: 'image/jpeg' };
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return { kind: 'image', mediaType: 'image/gif' };
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return { kind: 'image', mediaType: 'image/webp' };
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: 'pdf', mediaType: 'application/pdf' };
  return null;
}

const tooLarge = (name: string, max: string) => `${name} is too large (max ${max})`;

export function classifyAttachment(
  name: string,
  bytes: Buffer,
): { ok: true; kind: Attachment['kind']; mediaType: string } | { ok: false; error: string } {
  if (bytes.length === 0) return { ok: false, error: `${name || 'The file'} is empty` };
  const s = sniff(bytes);
  if (s) {
    const max = s.kind === 'image' ? MAX_IMAGE_BYTES : MAX_PDF_BYTES;
    if (bytes.length > max) return { ok: false, error: tooLarge(name, `${max / MB} MB`) };
    return { ok: true, ...s };
  }
  let isText = true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    isText = false;
  }
  if (!isText) {
    const ext = /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase();
    return { ok: false, error: `Claude can't read .${ext ?? 'unknown'} files` };
  }
  if (bytes.length > MAX_TEXT_BYTES) return { ok: false, error: tooLarge(name, '300 KB') };
  return { ok: true, kind: 'text', mediaType: 'text/plain' };
}

export class AttachmentStore {
  private items = new Map<string, { att: Attachment; at: number }>();
  constructor(private now: () => number = Date.now) {}

  private sweep(): void {
    const t = this.now();
    for (const [id, e] of this.items) if (t - e.at > TTL_MS) this.items.delete(id);
  }

  put(name: string, bytes: Buffer): { ok: true; id: string } | { ok: false; error: string } {
    this.sweep();
    const c = classifyAttachment(name, bytes);
    if (!c.ok) return c;
    const id = randomUUID();
    this.items.set(id, { att: { id, name, kind: c.kind, mediaType: c.mediaType, data: bytes }, at: this.now() });
    return { ok: true, id };
  }

  /** Removes and returns the attachments; throws (consuming nothing) on unknown ids or over-limit sets. */
  take(ids: string[]): Attachment[] {
    this.sweep();
    if (ids.length > MAX_FILES) throw new Error(`Too many attachments (max ${MAX_FILES} per message).`);
    const atts = ids.map((id) => {
      const e = this.items.get(id);
      if (!e) throw new Error('An attachment expired or was not found. Please attach it again.');
      return e.att;
    });
    if (atts.reduce((n, a) => n + a.data.length, 0) > MAX_TOTAL_BYTES) throw new Error('Attachments are too large (max 30 MB per message).');
    for (const id of ids) this.items.delete(id);
    return atts;
  }
}

/** Tells the model the images below are the user's reference: they are inline only, never on disk. */
export function imageNote(names: string[]): string {
  const list = names.map((n) => `"${n.replace(/["\n]/g, '')}"`).join(', ');
  return (
    `The user attached ${names.length} image(s) below: ${list}. They are inline in this message, not files on disk: ` +
    'do not search for them. Treat them as the visual reference for this request. Before editing, describe what you ' +
    'see in them (shapes, proportions, materials, colours, lighting, details) and list the concrete differences from ' +
    'the current scene, then change the code to match the reference as closely as possible.'
  );
}

export function toContentBlocks(text: string, atts: Attachment[]): ContentBlock[] {
  const blocks: ContentBlock[] = [{ type: 'text', text }];
  const images = atts.filter((a) => a.kind === 'image');
  if (images.length) {
    blocks.push({ type: 'text', text: imageNote(images.map((a) => a.name)) });
  }
  for (const a of atts) {
    if (a.kind === 'image') {
      blocks.push({ type: 'image', source: { type: 'base64', media_type: a.mediaType as 'image/png', data: a.data.toString('base64') } });
    }
  }
  for (const a of atts) {
    if (a.kind === 'pdf') {
      blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: a.data.toString('base64') } });
    }
  }
  for (const a of atts) {
    if (a.kind === 'text') blocks.push({ type: 'text', text: `<file name="${a.name.replace(/["<>\r\n]/g, '')}">\n${a.data.toString('utf8')}\n</file>` });
  }
  return blocks;
}

/** POST handler: raw body whatever the Content-Type (browsers omit it for untyped files like .md). */
export function attachmentUpload(store: AttachmentStore): express.RequestHandler[] {
  return [
    express.raw({ type: () => true, limit: '20mb' }),
    (req, res) => {
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const r = store.put(typeof req.query.name === 'string' ? req.query.name : '', body);
      if (!r.ok) { res.status(400).json({ error: r.error }); return; }
      res.json({ id: r.id });
    },
  ];
}
