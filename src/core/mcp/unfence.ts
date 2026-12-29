// arr-mcp wraps service text so an LLM treats it as untrusted: <<untrusted:radarr.title>>Alien<</>>.
// Harriman has no LLM, so the markers are removed on the server. The text inside is still
// attacker-controllable (release names come from public indexers): the UI renders it as text only.
const FENCED = /<<untrusted:[^>]*>>([\s\S]*?)<<\/(?:untrusted)?>>/g;

export const unfence = (s: string): string =>
  s.replace(FENCED, (_m, inner: string) => inner.replaceAll('\\u003c', '<').replaceAll('\\u003e', '>'));

/** Unfence every string in a JSON-like value. Returns a copy. */
export function deepUnfence<T>(value: T): T {
  if (typeof value === 'string') return unfence(value) as T;
  if (Array.isArray(value)) return value.map((v) => deepUnfence(v)) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepUnfence(v)])) as T;
  }
  return value;
}
