import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makePreviewSecret, previewGuard, previewPathOk } from './previewGuard';

describe('makePreviewSecret', () => {
  it('is base64url with at least 128 bits and differs per call', () => {
    const a = makePreviewSecret();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22,}$/);
    expect(makePreviewSecret()).not.toBe(a);
  });
});

describe('previewPathOk', () => {
  const s = 'sEcReT_123-abcdefghij';
  it('allows only paths under /<secret>/', () => {
    expect(previewPathOk(`/${s}/`, s)).toBe(true);
    expect(previewPathOk(`/${s}/main.tsx?t=1`, s)).toBe(true);
    expect(previewPathOk(`/${s}/@fs/etc/x`, s)).toBe(true);
    for (const bad of ['/', '/main.tsx', '/@fs/etc/passwd', '/__open-in-editor?file=x', '/@vite/client', `/${s}`, `/x${s}/`,
      `/${s}/../main.tsx`, `/${s}/%2e%2e/main.tsx`, `/${s.slice(0, -1)}/`, ''])
      expect(previewPathOk(bad, s)).toBe(false);
  });
});

describe('previewGuard middleware', () => {
  const s = makePreviewSecret();
  let server: http.Server; let base: string;
  beforeAll(async () => {
    const app = express();
    app.use(previewGuard(s));
    app.use((_req, res) => { res.setHeader('Access-Control-Allow-Origin', 'null'); res.send('inner'); });
    server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); });
  it('404s everything outside the prefix, without CORS headers, and passes the prefix', async () => {
    for (const p of ['/', '/@fs/etc/passwd', '/__open-in-editor?file=/etc/passwd', '/@vite/client', '/main.tsx']) {
      const r = await fetch(base + p, { headers: { origin: 'null' } });
      expect(r.status, p).toBe(404);
      expect(r.headers.get('access-control-allow-origin')).toBeNull();
    }
    const ok = await fetch(`${base}/${s}/index.html`, { headers: { origin: 'null' } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('access-control-allow-origin')).toBe('null');
  });
});
