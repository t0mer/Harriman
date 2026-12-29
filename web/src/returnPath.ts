const BASE = 'https://harriman.invalid';

/**
 * Where to go after login. Only same-origin paths starting with a single "/" are accepted;
 * anything else (other hosts, protocol-relative, backslash tricks, control characters, the
 * login page itself) goes to "/".
 */
export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  // Control characters (URL parsers silently strip tabs and newlines) and non-ASCII spaces.
  if (/[\u0000-\u001f\u007f \s\\]/.test(raw)) return '/';
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return '/';
  }
  if (url.origin !== BASE || url.pathname.startsWith('//')) return '/';
  if (url.pathname === '/login') return '/';
  return raw;
}
