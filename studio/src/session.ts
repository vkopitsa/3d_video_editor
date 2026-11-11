const TOKEN_KEY = 'studio.token';

/** The session token: from ?token= (remembered for this tab) or this tab's sessionStorage. Only the shell ever sees it. */
export function studioToken(): string {
  try {
    const t = new URLSearchParams(location.search).get('token');
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    return t ?? sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch { return ''; }
}

/** Close code the server uses when the token is missing or stale (see server/index.ts). */
export const WS_UNAUTHORIZED = 4401;
export const AUTH_MESSAGE = 'Session token missing or expired — open the URL printed in the terminal';

export class AuthError extends Error {
  constructor() { super(AUTH_MESSAGE); }
}

/** Authenticated same-origin API call. Throws AuthError on 401. */
export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const r = await fetch(path, { ...init, headers: { ...init.headers, 'x-studio-token': studioToken() } });
  if (r.status === 401) throw new AuthError();
  return r;
}
