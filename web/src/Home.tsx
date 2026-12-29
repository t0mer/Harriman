import { useEffect, useState } from 'react';
import { apiGet, LoginRequired, logout } from './api.ts';
import { navigate } from './router.ts';

type Meta = { version: string; theme: string };

export function Home({ here }: { here: string }) {
  const [meta, setMeta] = useState<Meta | undefined>();
  const [failed, setFailed] = useState(false);
  const kiosk = new URLSearchParams(location.search).get('kiosk') === '1';

  useEffect(() => {
    apiGet<Meta>('/api/meta').then(setMeta, (err: unknown) => {
      // A 401 sends the user to login and brings them back here afterwards.
      if (err instanceof LoginRequired) navigate(`/login?next=${encodeURIComponent(here)}`, true);
      else setFailed(true);
    });
  }, [here]);

  const [logoutFailed, setLogoutFailed] = useState(false);
  async function onLogout() {
    // Only leave once the server confirms the session is gone.
    if (await logout()) navigate('/login', true);
    else setLogoutFailed(true);
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Harriman</h1>
        {!kiosk && (
          <button type="button" onClick={onLogout}
            className="rounded border border-[var(--border)] px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
            Log out
          </button>
        )}
      </header>
      {logoutFailed && <p role="alert" className="text-sm text-[var(--danger)]">Could not log out. You are still signed in; try again.</p>}
      {failed ? <p>Could not load. Try again shortly.</p> : meta ? <p className="text-[var(--muted)]">Signed in. Version {meta.version}. Panels arrive in a later milestone.</p> : <p className="text-[var(--muted)]">Loading…</p>}
    </main>
  );
}
