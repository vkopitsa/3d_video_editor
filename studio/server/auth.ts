import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const COOKIE = 'studio_token';

type Req = Pick<IncomingMessage, 'url' | 'headers'>;

/** Per-start secret + origin allowlist that keeps other websites from driving the local agent. */
export function makeAuth(port: number, token: string = process.env.STUDIO_TOKEN || randomBytes(16).toString('hex')) {
  const origins = new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`]);
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);

  const eq = (a: string | null | undefined): boolean => {
    if (!a) return false;
    const x = Buffer.from(a);
    const y = Buffer.from(token);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  const query = (req: Req) => new URL(req.url ?? '/', 'http://x').searchParams.get('token');
  const cookie = (req: Req) =>
    (req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === COOKIE)?.[1];
  const originOk = (req: Req) => (req.headers.origin === undefined || origins.has(req.headers.origin)) && hosts.has(req.headers.host ?? '');

  return {
    token,
    url: `http://localhost:${port}/?token=${token}`,
    /** Origin/Host allowlist only (no token). */
    checkOrigin: originOk,
    /** WebSocket upgrade: token in the URL (or cookie) AND a same-origin Origin when one is sent. */
    checkUpgrade: (req: Req): boolean => originOk(req) && (eq(query(req)) || eq(cookie(req))),
    /** /api/*: cookie or x-studio-token header. */
    checkApi: (req: Req): boolean => originOk(req) && (eq(cookie(req)) || eq(req.headers['x-studio-token'] as string | undefined)),
    /** Page load with ?token=: remember it in an HttpOnly SameSite=Strict cookie so same-origin fetches carry it. */
    setCookieIfTokenGiven(req: Req, res: ServerResponse): void {
      if (eq(query(req))) res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict`);
    },
  };
}
