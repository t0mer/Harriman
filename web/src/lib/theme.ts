export type Theme = 'light' | 'dark' | 'system';
const KEY = 'harriman-theme';

// Storage can throw (private mode, blocked cookies), so every access is guarded.
/** The visitor's own choice, or null when they have not made one (so DEFAULT_THEME applies). */
export function loadTheme(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : null;
  } catch {
    return null;
  }
}

export function saveTheme(t: Theme): void {
  try {
    localStorage.setItem(KEY, t);
  } catch { /* the choice just lasts until reload */ }
}

export function applyTheme(t: Theme): void {
  const root = document.documentElement;
  if (t === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', t);
}
