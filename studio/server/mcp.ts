import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * MCP server configs for the Studio agent. Shared by every project: keyed by the repo root (callers pass `repoDir`) and
 * stored OUTSIDE the repo, in `${STUDIO_CONFIG_DIR | XDG_CONFIG_HOME/studio | ~/.config/studio}/mcp/<key>.json`
 * (key = sha256 of the root realpath), because env/header values may be secrets. Older per-project configs are merged
 * into the root one by `adoptProjectServers`. Being outside the project, the agent's access needs approval (see permissions.ts).
 * A legacy `<project>/.studio/mcp.json` is migrated on first access.
 */
export type McpCommon = { name: string; enabled: boolean; trusted: boolean };
export type McpStdio = McpCommon & { type: 'stdio'; command: string; args: string[]; env: Record<string, string> };
export type McpRemote = McpCommon & { type: 'http' | 'sse'; url: string; headers: Record<string, string> };
export type McpServer = McpStdio | McpRemote;

export const MCP_DIR = '.studio';
export const MCP_FILE = '.studio/mcp.json'; // legacy location, migrated away
/** Shown to the client instead of a stored secret; sending it back on update keeps the stored value. */
export const MASK = '********';

const NAME = /^[a-zA-Z0-9_-]{1,40}$/;
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_KEY = /^[A-Za-z0-9-]+$/;
const MAX_SERVERS = 32;
const MAX_ARGS = 64;
const MAX_ENTRIES = 64;
const MAX_LEN = 4096;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneLine = (s: string) => !/[\r\n\0]/.test(s);

export const validName = (n: unknown): n is string => typeof n === 'string' && NAME.test(n) && !n.includes('__');

function strMap(raw: unknown, what: string, keyRe: RegExp, stored?: Record<string, string>): Result<Record<string, string>> {
  if (raw === undefined) return { ok: true, value: {} };
  if (!isRecord(raw)) return fail(`${what} must be an object of strings.`);
  const entries = Object.entries(raw);
  if (entries.length > MAX_ENTRIES) return fail(`Too many ${what} entries.`);
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (!keyRe.test(k)) return fail(`Invalid ${what} name "${k}".`);
    if (typeof v !== 'string' || v.length > MAX_LEN || !oneLine(v)) return fail(`Invalid ${what} value for "${k}".`);
    if (v === MASK) {
      if (stored && k in stored) out[k] = stored[k];
      else return fail(`Enter a value for ${what} "${k}".`);
    } else out[k] = v;
  }
  return { ok: true, value: out };
}

/** Validates one entry from the client. `stored` (the existing entry) resolves masked values on update. */
export function validateServer(raw: unknown, stored?: McpServer): Result<McpServer> {
  if (!isRecord(raw)) return fail('Invalid server.');
  if (!validName(raw.name)) return fail('The name may only use letters, digits, "_" and "-" (max 40, no "__").');
  const common = {
    name: raw.name,
    enabled: raw.enabled === undefined ? (stored?.enabled ?? true) : raw.enabled === true,
    trusted: raw.trusted === undefined ? (stored?.trusted ?? false) : raw.trusted === true,
  };
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') return fail('"enabled" must be true or false.');
  if (raw.trusted !== undefined && typeof raw.trusted !== 'boolean') return fail('"trusted" must be true or false.');
  if (raw.type === 'stdio') {
    if (typeof raw.command !== 'string' || !raw.command.trim() || raw.command.length > MAX_LEN || !oneLine(raw.command)) return fail('A command is required.');
    const args = raw.args ?? [];
    if (!Array.isArray(args) || args.length > MAX_ARGS || args.some((a) => typeof a !== 'string' || a.length > MAX_LEN || !oneLine(a))) return fail('Arguments must be a list of single-line strings.');
    const env = strMap(raw.env, 'environment variable', ENV_KEY, stored?.type === 'stdio' ? stored.env : undefined);
    if (!env.ok) return env;
    return { ok: true, value: { ...common, type: 'stdio', command: raw.command.trim(), args: args as string[], env: env.value } };
  }
  if (raw.type === 'http' || raw.type === 'sse') {
    let u: URL;
    try { u = new URL(String(raw.url)); } catch { return fail('Enter a valid URL.'); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fail('The URL must start with http:// or https://.');
    const headers = strMap(raw.headers, 'header', HEADER_KEY, stored && stored.type !== 'stdio' ? stored.headers : undefined);
    if (!headers.ok) return headers;
    return { ok: true, value: { ...common, type: raw.type, url: u.toString(), headers: headers.value } };
  }
  return fail('The type must be stdio, http or sse.');
}

/** Base config dir; `STUDIO_CONFIG_DIR` overrides (tests). Read on each call. */
export const configBase = () =>
  process.env.STUDIO_CONFIG_DIR || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'studio');

export async function configFile(projectDir: string): Promise<string> {
  const real = await realpath(projectDir).catch(() => path.resolve(projectDir));
  const key = createHash('sha256').update(real).digest('hex').slice(0, 16);
  return path.join(configBase(), 'mcp', `${key}.json`);
}

/** Moves a legacy `<project>/.studio/mcp.json` to the new location (once), then deletes it. */
async function migrate(projectDir: string, f: string): Promise<void> {
  const old = path.join(projectDir, MCP_FILE);
  let text: string;
  try { text = await readFile(old, 'utf8'); } catch { return; }
  try { await readFile(f, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    await writeAtomic(f, text);
  }
  await rm(old, { force: true });
}

/** Merges an older per-project config into the root one (root entries win by name), then deletes it. */
export async function adoptProjectServers(projectDir: string, rootDir: string): Promise<void> {
  const from = await configFile(projectDir);
  const to = await configFile(rootDir);
  if (from === to) return;
  await migrate(projectDir, from);
  try { await readFile(from, 'utf8'); } catch { return; }
  const old = await loadServers(projectDir);
  const cur = await loadServers(rootDir);
  const add = old.filter((o) => !cur.some((c) => c.name === o.name));
  if (add.length) await saveServers(rootDir, [...cur, ...add]);
  await rm(from, { force: true });
}

async function writeAtomic(f: string, text: string): Promise<void> {
  await mkdir(path.dirname(f), { recursive: true, mode: 0o700 });
  const tmp = `${f}.tmp`;
  await writeFile(tmp, text, { mode: 0o600 });
  await rename(tmp, f);
}

/** All stored servers; a missing file is an empty list, a corrupt one is an error. Invalid entries are dropped. */
export async function loadServers(projectDir: string): Promise<McpServer[]> {
  const f = await configFile(projectDir);
  await migrate(projectDir, f);
  let text: string;
  try { text = await readFile(f, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('The MCP config file is not valid JSON.'); }
  const list = isRecord(data) && Array.isArray(data.servers) ? data.servers : [];
  const out: McpServer[] = [];
  for (const s of list) {
    const v = validateServer(s, undefined);
    // Stored values are never the mask; a stored literal mask would fail validation and be dropped.
    if (v.ok && !out.some((o) => o.name === v.value.name)) out.push(v.value);
  }
  return out;
}

export async function saveServers(projectDir: string, servers: McpServer[]): Promise<void> {
  await writeAtomic(await configFile(projectDir), JSON.stringify({ servers }, null, 2) + '\n');
}

/** Copy for the client: keys stay visible, values are masked. */
export function maskServer(s: McpServer): McpServer {
  const mask = (m: Record<string, string>) => Object.fromEntries(Object.keys(m).map((k) => [k, MASK]));
  return s.type === 'stdio' ? { ...s, args: [...s.args], env: mask(s.env) } : { ...s, headers: mask(s.headers) };
}

export async function listMasked(projectDir: string): Promise<McpServer[]> {
  return (await loadServers(projectDir)).map(maskServer);
}

export async function addServer(projectDir: string, raw: unknown): Promise<Result<McpServer>> {
  const v = validateServer(raw);
  if (!v.ok) return v;
  const all = await loadServers(projectDir);
  if (all.some((s) => s.name === v.value.name)) return fail(`A server named "${v.value.name}" already exists.`);
  if (all.length >= MAX_SERVERS) return fail('Too many MCP servers.');
  await saveServers(projectDir, [...all, v.value]);
  return { ok: true, value: maskServer(v.value) };
}

/** Replaces the entry `name`; masked values keep the stored secret. The name cannot change. */
export async function updateServer(projectDir: string, name: string, raw: unknown): Promise<Result<McpServer>> {
  const all = await loadServers(projectDir);
  const i = all.findIndex((s) => s.name === name);
  if (i < 0) return fail(`There is no server "${name}".`);
  if (!isRecord(raw) || raw.name !== name) return fail('The name of a server cannot be changed.');
  const v = validateServer(raw, all[i]);
  if (!v.ok) return v;
  all[i] = v.value;
  await saveServers(projectDir, all);
  return { ok: true, value: maskServer(v.value) };
}

export async function setServerFlags(projectDir: string, name: string, flags: { enabled?: unknown; trusted?: unknown }): Promise<Result<McpServer>> {
  const all = await loadServers(projectDir);
  const s = all.find((x) => x.name === name);
  if (!s) return fail(`There is no server "${name}".`);
  for (const k of ['enabled', 'trusted'] as const) {
    if (flags[k] === undefined) continue;
    if (typeof flags[k] !== 'boolean') return fail(`"${k}" must be true or false.`);
    s[k] = flags[k] as boolean;
  }
  await saveServers(projectDir, all);
  return { ok: true, value: maskServer(s) };
}

export async function deleteServer(projectDir: string, name: string): Promise<Result<null>> {
  const all = await loadServers(projectDir);
  if (!all.some((s) => s.name === name)) return fail(`There is no server "${name}".`);
  await saveServers(projectDir, all.filter((s) => s.name !== name));
  return { ok: true, value: null };
}

export type SdkMcpConfig =
  | { type: 'stdio'; command: string; args: string[]; env: Record<string, string> }
  | { type: 'http' | 'sse'; url: string; headers: Record<string, string> };

function withBearer(headers: Record<string, string>, token?: string): Record<string, string> {
  if (!token || Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) return headers;
  return { ...headers, Authorization: `Bearer ${token}` };
}

/**
 * Enabled servers in the Agent SDK `mcpServers` shape. `tokens` (name -> OAuth access token) adds a Bearer
 * Authorization header to http/sse servers, unless the user set an Authorization header themselves.
 */
export function toSdkConfig(servers: McpServer[], tokens: Record<string, string> = {}): Record<string, SdkMcpConfig> {
  const out: Record<string, SdkMcpConfig> = {};
  for (const s of servers) {
    if (!s.enabled) continue;
    out[s.name] = s.type === 'stdio'
      ? { type: 'stdio', command: s.command, args: s.args, env: s.env }
      : { type: s.type, url: s.url, headers: withBearer(s.headers, tokens[s.name]) };
  }
  return out;
}

/** Names of enabled, trusted servers: their `mcp__<name>__*` tool calls skip approval. */
export const trustedNames = (servers: McpServer[]): string[] => servers.filter((s) => s.enabled && s.trusted).map((s) => s.name);
