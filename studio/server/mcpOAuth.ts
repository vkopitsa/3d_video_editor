import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { configBase, type McpRemote, type McpServer } from './mcp';

/**
 * OAuth sign-in for http/sse MCP servers (MCP authorization spec: discovery, dynamic client registration, PKCE,
 * refresh), built on the SDK's `auth()`. Credentials live OUTSIDE the project, in
 * `<configBase>/mcp-oauth/<repo root hash>.json` (0600), keyed by server name + url. Tokens never go to the browser.
 */
export type AuthStatus = 'signed_in' | 'signed_out' | 'expired';

type Entry = {
  url: string;
  clientInfo?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  obtainedAt?: number;
  codeVerifier?: string;
};
type Store = { servers: Record<string, Entry> };

const PENDING_TTL_MS = 10 * 60_000;
const EXPIRY_SKEW_MS = 60_000;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

async function storeFile(projectDir: string): Promise<string> {
  const real = await realpath(projectDir).catch(() => path.resolve(projectDir));
  const key = createHash('sha256').update(real).digest('hex').slice(0, 16);
  return path.join(configBase(), 'mcp-oauth', `${key}.json`);
}

async function readStore(f: string): Promise<Store> {
  let text: string;
  try { text = await readFile(f, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { servers: {} };
    throw e;
  }
  try {
    const d: unknown = JSON.parse(text);
    return { servers: isRecord(d) && isRecord(d.servers) ? (d.servers as Record<string, Entry>) : {} };
  } catch { return { servers: {} }; }
}

let queue: Promise<unknown> = Promise.resolve();
/** Serializes read-modify-write cycles of the store files within this process. */
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const r = queue.then(fn, fn);
  queue = r.catch(() => {});
  return r;
}

async function writeStore(f: string, s: Store): Promise<void> {
  await mkdir(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = `${f}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 2) + '\n', { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, f);
}

/** Merges an older per-project OAuth store into the root one (root entries win by name), then deletes it. */
export async function adoptProjectAuth(projectDir: string, rootDir: string): Promise<void> {
  await locked(async () => {
    const from = await storeFile(projectDir);
    const to = await storeFile(rootDir);
    if (from === to) return;
    try { await readFile(from, 'utf8'); } catch { return; }
    const old = await readStore(from);
    const cur = await readStore(to);
    const add = Object.keys(old.servers).filter((n) => !(n in cur.servers));
    if (add.length) {
      for (const n of add) cur.servers[n] = old.servers[n];
      await writeStore(to, cur);
    }
    await rm(from, { force: true });
  });
}

type Remote = Pick<McpRemote, 'name' | 'url'>;

/** The credentials of `server`; an entry stored for another url is ignored. */
async function getEntry(projectDir: string, server: Remote): Promise<Entry | undefined> {
  const e = (await readStore(await storeFile(projectDir))).servers[server.name];
  return e && e.url === server.url ? e : undefined;
}

function updateEntry(projectDir: string, server: Remote, fn: (e: Entry) => Entry | undefined): Promise<void> {
  return locked(async () => {
    const f = await storeFile(projectDir);
    const s = await readStore(f);
    const cur = s.servers[server.name];
    const next = fn(cur && cur.url === server.url ? cur : { url: server.url });
    if (next) s.servers[server.name] = next; else delete s.servers[server.name];
    await writeStore(f, s);
  });
}

function tokenState(e: Entry | undefined, now = Date.now()): AuthStatus {
  if (!e?.tokens?.access_token) return 'signed_out';
  const exp = typeof e.tokens.expires_in === 'number' && e.obtainedAt !== undefined ? e.obtainedAt + e.tokens.expires_in * 1000 : Infinity;
  if (exp - EXPIRY_SKEW_MS > now) return 'signed_in';
  return e.tokens.refresh_token ? 'signed_in' : 'expired'; // an expired token with a refresh token is renewed on use
}
const accessValid = (e: Entry | undefined, now = Date.now()): boolean => {
  if (!e?.tokens?.access_token) return false;
  if (typeof e.tokens.expires_in !== 'number' || e.obtainedAt === undefined) return true;
  return e.obtainedAt + e.tokens.expires_in * 1000 - EXPIRY_SKEW_MS > now;
};

/**
 * The public HTTPS URL of Studio's OAuth Client ID Metadata Document, for auth servers that support it instead of
 * dynamic client registration (e.g. ElevenLabs). From `STUDIO_OAUTH_CLIENT_METADATA_URL`, else
 * `<configBase>/oauth.json` `{ "clientMetadataUrl": "https://..." }`. Undefined when unset or not https.
 */
export async function clientMetadataUrl(): Promise<string | undefined> {
  let v: unknown = process.env.STUDIO_OAUTH_CLIENT_METADATA_URL;
  if (!v) {
    try {
      const d: unknown = JSON.parse(await readFile(path.join(configBase(), 'oauth.json'), 'utf8'));
      v = isRecord(d) ? d.clientMetadataUrl : undefined;
    } catch { v = undefined; }
  }
  if (typeof v !== 'string' || !v) return undefined;
  try { return new URL(v).protocol === 'https:' ? v : undefined; } catch { return undefined; }
}

class FileProvider implements OAuthClientProvider {
  captured: URL | null = null;
  constructor(private projectDir: string, private server: Remote, private redirect: string, private stateValue?: string, readonly clientMetadataUrl?: string) {}
  get redirectUrl() { return this.redirect; }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Studio',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }
  state() { return this.stateValue ?? randomBytes(24).toString('base64url'); }
  async clientInformation() { return (await getEntry(this.projectDir, this.server))?.clientInfo; }
  async saveClientInformation(info: OAuthClientInformationMixed) { await updateEntry(this.projectDir, this.server, (e) => ({ ...e, clientInfo: info })); }
  async tokens() { return (await getEntry(this.projectDir, this.server))?.tokens; }
  async saveTokens(tokens: OAuthTokens) {
    await updateEntry(this.projectDir, this.server, (e) => ({
      ...e,
      // Servers may omit refresh_token on refresh: keep the old one.
      tokens: { ...tokens, refresh_token: tokens.refresh_token ?? e.tokens?.refresh_token },
      obtainedAt: Date.now(),
      codeVerifier: undefined,
    }));
  }
  redirectToAuthorization(url: URL) { this.captured = url; }
  async saveCodeVerifier(v: string) { await updateEntry(this.projectDir, this.server, (e) => ({ ...e, codeVerifier: v })); }
  async codeVerifier() {
    const v = (await getEntry(this.projectDir, this.server))?.codeVerifier;
    if (!v) throw new Error('No sign-in is in progress.');
    return v;
  }
  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    await updateEntry(this.projectDir, this.server, (e) => {
      if (scope === 'all') return { url: e.url };
      const n = { ...e };
      if (scope === 'client') delete n.clientInfo;
      if (scope === 'tokens') { delete n.tokens; delete n.obtainedAt; }
      if (scope === 'verifier') delete n.codeVerifier;
      return n;
    });
  }
}

type Pending = { projectDir: string; server: Remote; redirect: string; expires: number };
const pending = new Map<string, Pending>();
const sweep = () => { const now = Date.now(); for (const [k, v] of pending) if (v.expires <= now) pending.delete(k); };

/** Starts (or short-circuits) sign-in. Returns the provider URL to open, or `authorized` when already valid. */
export async function startAuth(projectDir: string, server: Remote, redirectUrl: string): Promise<{ authorizeUrl: string } | { status: 'authorized' }> {
  sweep();
  // A client registered for another redirect URL (e.g. another host name) cannot be reused.
  const cur = await getEntry(projectDir, server);
  const metaUrl = await clientMetadataUrl();
  const uris = (cur?.clientInfo as { redirect_uris?: string[] } | undefined)?.redirect_uris;
  const cid = cur?.clientInfo?.client_id ?? '';
  // A URL client id from an older metadata URL, or one now unset, is stale.
  const staleUrlClient = /^https:\/\//.test(cid) && cid !== metaUrl;
  if (cur?.clientInfo && ((Array.isArray(uris) && !uris.includes(redirectUrl)) || staleUrlClient)) {
    await updateEntry(projectDir, server, (e) => { const { clientInfo: _c, ...rest } = e; return rest; });
  } else if (accessValid(cur)) return { status: 'authorized' };
  const state = randomBytes(24).toString('base64url');
  const provider = new FileProvider(projectDir, server, redirectUrl, state, metaUrl);
  const r = await auth(provider, { serverUrl: server.url });
  if (r === 'AUTHORIZED') return { status: 'authorized' };
  if (!provider.captured) throw new Error('The server did not provide an authorization URL.');
  pending.set(state, { projectDir, server: { name: server.name, url: server.url }, redirect: redirectUrl, expires: Date.now() + PENDING_TTL_MS });
  return { authorizeUrl: provider.captured.toString() };
}

/** Completes sign-in for the single-use `state` handed out by startAuth. */
export async function finishAuth(state: string, code: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  sweep();
  const p = typeof state === 'string' ? pending.get(state) : undefined;
  if (!p) return { ok: false, error: 'Unknown or expired sign-in request. Start again from Studio.' };
  pending.delete(state); // single use
  if (typeof code !== 'string' || !code) return { ok: false, error: 'The provider did not return a code.' };
  try {
    const r = await auth(new FileProvider(p.projectDir, p.server, p.redirect), { serverUrl: p.server.url, authorizationCode: code });
    if (r !== 'AUTHORIZED') return { ok: false, error: 'Sign-in did not complete.' };
    return { ok: true, name: p.server.name };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Drops a pending request without finishing (provider reported an error). */
export function cancelPending(state: string): void { pending.delete(state); }

/** A valid access token, refreshed when needed; undefined when signed out or the refresh fails. Never throws. */
export async function bearerFor(projectDir: string, server: Remote): Promise<string | undefined> {
  try {
    const e = await getEntry(projectDir, server);
    if (!e?.tokens?.access_token) return undefined;
    if (accessValid(e)) return e.tokens.access_token;
    if (!e.tokens.refresh_token) return undefined;
    const provider = new FileProvider(projectDir, server, 'http://localhost/mcp/oauth/callback');
    const r = await auth(provider, { serverUrl: server.url });
    if (r !== 'AUTHORIZED') return undefined;
    const n = await getEntry(projectDir, server);
    return accessValid(n) ? n?.tokens?.access_token : undefined;
  } catch (err) {
    console.warn(`MCP OAuth: could not refresh the token for "${server.name}": ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

export async function signOut(projectDir: string, name: string): Promise<void> {
  await locked(async () => {
    const f = await storeFile(projectDir);
    const s = await readStore(f);
    if (!(name in s.servers)) return;
    delete s.servers[name];
    await writeStore(f, s);
  });
}

export async function authStatus(projectDir: string, server: Remote): Promise<AuthStatus> {
  try { return tokenState(await getEntry(projectDir, server)); } catch { return 'signed_out'; }
}

const hasAuthHeader = (h: Record<string, string>) => Object.keys(h).some((k) => k.toLowerCase() === 'authorization');

/** name -> access token for enabled http/sse servers without a user-provided Authorization header. */
export async function bearerTokens(projectDir: string, servers: McpServer[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const s of servers) {
    if (!s.enabled || s.type === 'stdio' || hasAuthHeader(s.headers)) continue;
    const t = await bearerFor(projectDir, s);
    if (t) out[s.name] = t;
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function callbackPage(ok: boolean, message: string, nonce: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Studio</title></head><body><p>${esc(message)}</p>` +
    `<script nonce="${nonce}">try{window.opener&&window.opener.postMessage({type:'studio-mcp-auth',ok:${ok}},window.location.origin)}catch(e){}` +
    (ok ? 'window.close();' : '') + `</script></body></html>`;
}

/** Handles GET /mcp/oauth/callback. Authenticated only by the single-use state. */
export async function handleCallback(q: { code?: unknown; state?: unknown; error?: unknown; error_description?: unknown }, nonce: string): Promise<{ status: number; html: string }> {
  const state = typeof q.state === 'string' ? q.state : '';
  if (!state) return { status: 400, html: callbackPage(false, 'Missing state.', nonce) };
  if (typeof q.error === 'string') {
    cancelPending(state);
    const d = typeof q.error_description === 'string' ? `: ${q.error_description.slice(0, 200)}` : '';
    return { status: 400, html: callbackPage(false, `Sign-in failed (${q.error.slice(0, 60)}${d}).`, nonce) };
  }
  const r = await finishAuth(state, typeof q.code === 'string' ? q.code : '');
  if (!r.ok) return { status: 400, html: callbackPage(false, `Sign-in failed: ${r.error.slice(0, 300)}`, nonce) };
  return { status: 200, html: callbackPage(true, 'Signed in. You can close this window.', nonce) };
}

/** Test helper. */
export const _pendingSize = () => pending.size;
export const _expirePending = () => { for (const v of pending.values()) v.expires = 0; };
