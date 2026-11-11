import { randomBytes } from 'node:crypto';
import type { RequestHandler } from 'express';

/** Per-start secret (192 bits, base64url): the preview is only served under /<secret>/, so a website cannot find or read it. */
export const makePreviewSecret = (): string => randomBytes(24).toString('base64url');

/** True when the request path (after URL normalisation, so ../ and %2e%2e cannot escape) is under /<secret>/. */
export function previewPathOk(url: string, secret: string): boolean {
  try {
    return new URL(url, 'http://x').pathname.startsWith(`/${secret}/`);
  } catch { return false; }
}

/** Express guard for the preview port: everything outside the secret prefix (incl. /@fs, /__open-in-editor) is a bare 404. */
export const previewGuard = (secret: string): RequestHandler => (req, res, next) => {
  if (previewPathOk(req.url, secret)) { next(); return; }
  res.status(404).end();
};
