import { useQueryClient } from '@tanstack/react-query';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { logout } from '../api.ts';
import { cn } from '../lib/cn.ts';
import { applyTheme, loadTheme, saveTheme, type Theme } from '../lib/theme.ts';
import { navigate } from '../router.ts';

const NAV = [
  { to: '/', label: 'Overview' },
  { to: '/library', label: 'Library' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/gaps', label: 'Gaps' },
  { to: '/system', label: 'System' },
] as const;

const NEXT: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
const ICON = { system: Monitor, light: Sun, dark: Moon } as const;

export function Layout({ here, kiosk, defaultTheme, title, version, children }: { here: string; kiosk: boolean; defaultTheme?: Theme | undefined; title: string; version?: string | undefined; children: ReactNode }) {
  const queries = useQueryClient();
  // The visitor's choice wins; until they make one, the configured default (which arrives late) applies.
  const [chosen, setChosen] = useState<Theme | null>(() => loadTheme());
  const theme: Theme = chosen ?? defaultTheme ?? 'system';
  const [logoutFailed, setLogoutFailed] = useState(false);
  useEffect(() => applyTheme(theme), [theme]);
  const Icon = ICON[theme];
  const path = here.split('?')[0];

  function go(e: MouseEvent<HTMLAnchorElement>, to: string) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; // let the browser open it elsewhere
    e.preventDefault();
    navigate(to);
  }
  async function onLogout() {
    // Only leave once the server confirms the session is gone.
    if (await logout()) {
      queries.cancelQueries();
      queries.clear();
      navigate('/login', true);
    } else setLogoutFailed(true);
  }

  return (
    <>
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-10 focus:rounded focus:bg-[var(--accent)] focus:px-3 focus:py-2 focus:text-[var(--accent-text)]">Skip to content</a>
    <div className={cn('mx-auto flex min-h-screen w-full flex-col gap-4 p-4 sm:p-6', kiosk ? 'max-w-[110rem] text-lg' : 'max-w-6xl')}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-6">
          <a href={kiosk ? '/?kiosk=1' : '/'} onClick={(e) => go(e, kiosk ? '/?kiosk=1' : '/')} className="text-xl font-semibold focus-visible:outline-2 focus-visible:outline-[var(--accent)]">Harriman</a>
          {!kiosk && (
            <nav aria-label="Main" className="flex flex-wrap gap-1">
              {NAV.map((n) => (
                <a key={n.to} href={n.to} onClick={(e) => go(e, n.to)} aria-current={path === n.to ? 'page' : undefined}
                  className={cn('rounded px-2.5 py-1 text-sm focus-visible:outline-2 focus-visible:outline-[var(--accent)]', path === n.to ? 'bg-[var(--accent)] text-[var(--accent-text)]' : 'hover:bg-[var(--surface)]')}>
                  {n.label}
                </a>
              ))}
            </nav>
          )}
        </div>
        {!kiosk && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { const t = NEXT[theme]; setChosen(t); saveTheme(t); }} aria-label={`Theme: ${theme}. Switch theme`}
              className="rounded border border-[var(--border)] p-1.5 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"><Icon aria-hidden className="size-4" /></button>
            <button type="button" onClick={onLogout}
              className="rounded border border-[var(--border)] px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--accent)]">Log out</button>
          </div>
        )}
      </header>
      {logoutFailed && <p role="alert" className="text-sm text-[var(--danger)]">Could not log out. You are still signed in; try again.</p>}
      <main id="main" tabIndex={-1} className="flex flex-col gap-4 focus:outline-none">
        <h1 className="sr-only">{title}</h1>
        {children}
      </main>
      {version && !kiosk && <footer className="mt-auto pt-4 text-xs text-[var(--muted)]">Harriman {version}</footer>}
    </div>
    </>
  );
}
