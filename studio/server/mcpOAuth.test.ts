import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@modelcontextprotocol/sdk/client/auth.js', () => ({ auth: authMock }));

import { configFile, toSdkConfig, type McpServer } from './mcp';
import { _expirePending, _pendingSize, authStatus, clientMetadataUrl, bearerFor, bearerTokens, finishAuth, handleCallback, signOut, startAuth } from './mcpOAuth';

beforeAll(() => { process.env.STUDIO_CONFIG_DIR = mkdtempSync(path.join(tmpdir(), 'oauthcfg-')); });
const dir = () => mkdtempSync(path.join(tmpdir(), 'oauth-'));
const srv = { name: 'el', url: 'https://api.test/mcp' };
const REDIRECT = 'http://localhost:5179/mcp/oauth/callback';

/** auth() stand-in: no code -> redirect with the provider's state; with code -> save tokens. */
function fakeAuth(tokens: Record<string, unknown> = { access_token: 'AT', refresh_token: 'RT', token_type: 'Bearer', expires_in: 3600 }) {
  authMock.mockImplementation(async (p: any, o: any) => {
    if (o.authorizationCode) { await p.saveTokens(tokens); return 'AUTHORIZED'; }
    await p.saveClientInformation({ client_id: 'cid', redirect_uris: [p.redirectUrl] });
    await p.saveCodeVerifier('verifier');
    p.redirectToAuthorization(new URL(`https://auth.test/authorize?state=${p.state()}`));
    return 'REDIRECT';
  });
}
const stateOf = (u: string) => new URL(u).searchParams.get('state')!;
async function signIn(d: string) {
  fakeAuth();
  const r = (await startAuth(d, srv, REDIRECT)) as { authorizeUrl: string };
  return (await finishAuth(stateOf(r.authorizeUrl), 'code'));
}

beforeEach(() => { authMock.mockReset(); });

describe('startAuth / finishAuth', () => {
  it('stores credentials 0600 and reports signed_in', async () => {
    const d = dir();
    expect(await authStatus(d, srv)).toBe('signed_out');
    expect(await signIn(d)).toMatchObject({ ok: true, name: 'el' });
    expect(await authStatus(d, srv)).toBe('signed_in');
    const f = (await configFile(d)).replace(`${path.sep}mcp${path.sep}`, `${path.sep}mcp-oauth${path.sep}`);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(f, 'utf8')).servers.el.tokens.access_token).toBe('AT');
    expect(await bearerFor(d, srv)).toBe('AT');
  });
  it('ignores credentials stored for another url', async () => {
    const d = dir();
    await signIn(d);
    expect(await authStatus(d, { ...srv, url: 'https://other.test/mcp' })).toBe('signed_out');
    expect(await bearerFor(d, { ...srv, url: 'https://other.test/mcp' })).toBeUndefined();
  });
  it('returns authorized without a redirect when the token is valid', async () => {
    const d = dir();
    await signIn(d);
    authMock.mockClear();
    expect(await startAuth(d, srv, REDIRECT)).toEqual({ status: 'authorized' });
    expect(authMock).not.toHaveBeenCalled();
  });
  it('rejects unknown state, and state is single use', async () => {
    const d = dir();
    expect(await finishAuth('nope', 'c')).toMatchObject({ ok: false });
    fakeAuth();
    const r = (await startAuth(d, srv, REDIRECT)) as { authorizeUrl: string };
    const st = stateOf(r.authorizeUrl);
    expect(await finishAuth(st, 'c')).toMatchObject({ ok: true });
    expect(await finishAuth(st, 'c')).toMatchObject({ ok: false });
  });
  it('rejects expired state', async () => {
    fakeAuth();
    const r = (await startAuth(dir(), srv, REDIRECT)) as { authorizeUrl: string };
    _expirePending();
    expect(await finishAuth(stateOf(r.authorizeUrl), 'c')).toMatchObject({ ok: false });
    expect(_pendingSize()).toBe(0);
  });
});

describe('tokens', () => {
  it('refreshes an expired token through auth(); undefined when refresh fails; never throws', async () => {
    const d = dir();
    fakeAuth({ access_token: 'old', refresh_token: 'RT', token_type: 'Bearer', expires_in: -10 });
    await startAuth(d, srv, REDIRECT).then((r) => finishAuth(stateOf((r as any).authorizeUrl), 'c'));
    expect(await authStatus(d, srv)).toBe('signed_in'); // refreshable
    authMock.mockImplementation(async (p: any) => { await p.saveTokens({ access_token: 'new', token_type: 'Bearer', expires_in: 3600 }); return 'AUTHORIZED'; });
    expect(await bearerFor(d, srv)).toBe('new');
    // refresh token kept when the server omits it
    authMock.mockImplementation(async () => { throw new Error('invalid_grant'); });
    const d2 = dir();
    fakeAuth({ access_token: 'old', refresh_token: 'RT', token_type: 'Bearer', expires_in: -10 });
    await startAuth(d2, srv, REDIRECT).then((r) => finishAuth(stateOf((r as any).authorizeUrl), 'c'));
    authMock.mockImplementation(async () => { throw new Error('invalid_grant'); });
    expect(await bearerFor(d2, srv)).toBeUndefined();
  });
  it('expired without refresh token is "expired"; signOut clears', async () => {
    const d = dir();
    fakeAuth({ access_token: 'old', token_type: 'Bearer', expires_in: -10 });
    await startAuth(d, srv, REDIRECT).then((r) => finishAuth(stateOf((r as any).authorizeUrl), 'c'));
    expect(await authStatus(d, srv)).toBe('expired');
    await signOut(d, srv.name);
    expect(await authStatus(d, srv)).toBe('signed_out');
  });
});

describe('toSdkConfig / bearerTokens', () => {
  const remote = (headers: Record<string, string>): McpServer => ({ name: 'el', enabled: true, trusted: false, type: 'http', url: srv.url, headers });
  it('injects Authorization, but a user header wins', () => {
    expect(toSdkConfig([remote({})], { el: 'T' }).el).toMatchObject({ headers: { Authorization: 'Bearer T' } });
    expect(toSdkConfig([remote({ authorization: 'mine' })], { el: 'T' }).el).toMatchObject({ headers: { authorization: 'mine' } });
    expect((toSdkConfig([remote({ authorization: 'mine' })], { el: 'T' }).el as any).headers.Authorization).toBeUndefined();
    expect(toSdkConfig([remote({})]).el).toMatchObject({ headers: {} });
  });
  it('bearerTokens skips servers with a user Authorization header', async () => {
    const d = dir();
    await signIn(d);
    expect(await bearerTokens(d, [remote({})])).toEqual({ el: 'AT' });
    expect(await bearerTokens(d, [remote({ Authorization: 'x' })])).toEqual({});
  });
});

describe('handleCallback', () => {
  it('rejects missing and bad state', async () => {
    expect((await handleCallback({}, 'n')).status).toBe(400);
    expect((await handleCallback({ code: 'c', state: 'bad' }, 'n')).status).toBe(400);
  });
  it('succeeds with a valid state and escapes provider text', async () => {
    fakeAuth();
    const r = (await startAuth(dir(), srv, REDIRECT)) as { authorizeUrl: string };
    const ok = await handleCallback({ code: 'c', state: stateOf(r.authorizeUrl) }, 'n');
    expect(ok.status).toBe(200);
    expect(ok.html).toContain('studio-mcp-auth');
    const bad = await handleCallback({ state: 'x', error: 'access_denied', error_description: '<script>alert(1)</script>' }, 'n');
    expect(bad.html).not.toContain('<script>alert');
    expect(bad.html).toContain('&lt;script&gt;');
  });
});

describe('client ID metadata document', () => {
  const META = 'https://example.test/studio-client.json';
  it('reads the URL from env, then oauth.json; rejects non-https', async () => {
    const { writeFileSync } = await import('node:fs');
    const file = path.join(process.env.STUDIO_CONFIG_DIR!, 'oauth.json');
    expect(await clientMetadataUrl()).toBeUndefined();
    writeFileSync(file, JSON.stringify({ clientMetadataUrl: META }));
    expect(await clientMetadataUrl()).toBe(META);
    process.env.STUDIO_OAUTH_CLIENT_METADATA_URL = 'http://localhost:5179/client.json';
    expect(await clientMetadataUrl()).toBeUndefined();
    process.env.STUDIO_OAUTH_CLIENT_METADATA_URL = 'https://env.test/c.json';
    expect(await clientMetadataUrl()).toBe('https://env.test/c.json');
    delete process.env.STUDIO_OAUTH_CLIENT_METADATA_URL;
    writeFileSync(file, '{}');
  });
  it('passes the URL to auth() and drops a stale URL client id', async () => {
    const d = dir();
    process.env.STUDIO_OAUTH_CLIENT_METADATA_URL = META;
    try {
      const seen: (string | undefined)[] = [];
      authMock.mockImplementation(async (p: any) => {
        seen.push(p.clientMetadataUrl, (await p.clientInformation())?.client_id);
        await p.saveClientInformation({ client_id: p.clientMetadataUrl });
        p.redirectToAuthorization(new URL(`https://auth.test/authorize?state=${p.state()}`));
        return 'REDIRECT';
      });
      await startAuth(d, srv, REDIRECT);
      process.env.STUDIO_OAUTH_CLIENT_METADATA_URL = 'https://example.test/v2.json';
      await startAuth(d, srv, REDIRECT);
      expect(seen).toEqual([META, undefined, 'https://example.test/v2.json', undefined]);
    } finally { delete process.env.STUDIO_OAUTH_CLIENT_METADATA_URL; }
  });
});
