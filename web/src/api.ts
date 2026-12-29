export class LoginRequired extends Error {}

export class ApiError extends Error {
  constructor(public readonly status: number) {
    super(`Request failed (${status})`);
  }
}

/**
 * `bodyOnError`: a panel that has no data answers 502 with a JSON body that says why. That body
 * is the answer, not a failure, so it is returned instead of thrown.
 */
export async function apiGet<T>(path: string, bodyOnError = false): Promise<T> {
  const res = await fetch(path, { headers: { accept: 'application/json' } });
  if (res.status === 401) throw new LoginRequired();
  if (!res.ok && !(bodyOnError && res.status === 502)) throw new ApiError(res.status);
  const body: unknown = await res.json();
  // A proxy's own JSON 502 is not a panel response: treat anything without the envelope as a failure.
  if (!res.ok && !(typeof body === 'object' && body !== null && Array.isArray((body as { degraded?: unknown }).degraded))) throw new ApiError(res.status);
  return body as T;
}

export type LoginResult = { ok: true } | { ok: false; message: string };

export async function login(username: string, password: string): Promise<LoginResult> {
  let res: Response;
  try {
    res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
  } catch {
    return { ok: false, message: 'Cannot reach the server. Check your connection.' };
  }
  if (res.status === 204) return { ok: true };
  if (res.status === 401) return { ok: false, message: 'Wrong username or password.' };
  if (res.status === 429) {
    const secs = Number(res.headers.get('retry-after'));
    const mins = Number.isFinite(secs) && secs > 0 ? Math.ceil(secs / 60) : undefined;
    return { ok: false, message: `Too many attempts. Try again${mins ? ` in about ${mins} minute${mins === 1 ? '' : 's'}` : ' later'}.` };
  }
  if (res.status === 503) return { ok: false, message: 'The server is not configured. Check its logs.' };
  return { ok: false, message: `Login failed (${res.status}).` };
}

/** True when the session is gone on the server (ended now, or already invalid). */
export async function logout(): Promise<boolean> {
  try {
    const res = await fetch('/api/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    return res.status === 204 || res.status === 401;
  } catch {
    return false;
  }
}
