import { describe, expect, it } from 'vitest';
import { makeAuth } from './auth';

const a = makeAuth(5179, 'tok');
const req = (url: string, headers: Record<string, string> = {}) => ({ url, headers: { host: 'localhost:5179', ...headers } });

describe('auth', () => {
  it('accepts the token from the same origin, or with no Origin header', () => {
    expect(a.checkUpgrade(req('/ws?token=tok', { origin: 'http://localhost:5179' }))).toBe(true);
    expect(a.checkUpgrade(req('/ws?token=tok', { origin: 'http://127.0.0.1:5179', host: '127.0.0.1:5179' }))).toBe(true);
    expect(a.checkUpgrade(req('/ws?token=tok'))).toBe(true);
  });
  it('rejects a missing or wrong token', () => {
    expect(a.checkUpgrade(req('/ws'))).toBe(false);
    expect(a.checkUpgrade(req('/ws?token=nope'))).toBe(false);
  });
  it('rejects a foreign Origin even with the right token', () => {
    expect(a.checkUpgrade(req('/ws?token=tok', { origin: 'https://evil.example' }))).toBe(false);
    expect(a.checkUpgrade(req('/ws?token=tok', { origin: 'http://localhost:9999' }))).toBe(false);
  });
  it('rejects a foreign Host (DNS rebinding)', () => {
    expect(a.checkUpgrade(req('/ws?token=tok', { host: 'evil.example' }))).toBe(false);
  });
  it('rejects the preview origin and sandboxed (null) origins on WS and API, even with token and cookie', () => {
    for (const origin of ['null', 'http://127.0.0.1:5180', 'http://localhost:5180']) {
      expect(a.checkUpgrade(req('/ws?token=tok', { origin }))).toBe(false);
      expect(a.checkApi(req('/api/manifest', { cookie: 'studio_token=tok', 'x-studio-token': 'tok', origin }))).toBe(false);
      expect(a.checkOrigin(req('/ws', { origin }))).toBe(false);
    }
  });
  it('checkOrigin ignores the token (used to tell a stale token from a hostile page)', () => {
    expect(a.checkOrigin(req('/ws', { origin: 'http://localhost:5179' }))).toBe(true);
    expect(a.checkOrigin(req('/ws', { origin: 'http://localhost:5179', host: 'evil.example' }))).toBe(false);
  });
  it('protects /api via cookie or header', () => {
    expect(a.checkApi(req('/api/manifest'))).toBe(false);
    expect(a.checkApi(req('/api/manifest', { cookie: 'studio_token=tok' }))).toBe(true);
    expect(a.checkApi(req('/api/manifest', { 'x-studio-token': 'tok' }))).toBe(true);
    expect(a.checkApi(req('/api/manifest', { cookie: 'studio_token=tok', origin: 'https://evil.example' }))).toBe(false);
  });
});
