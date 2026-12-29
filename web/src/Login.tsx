import { useState, type FormEvent } from 'react';
import { login } from './api.ts';
import { safeReturnPath } from './returnPath.ts';
import { navigate } from './router.ts';

export function Login() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    const result = await login(String(data.get('username') ?? ''), String(data.get('password') ?? ''));
    setBusy(false);
    if (result.ok) navigate(safeReturnPath(new URLSearchParams(location.search).get('next')), true);
    else setError(result.message);
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Harriman</h1>
      <form onSubmit={onSubmit} className="flex flex-col gap-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
        <label className="flex flex-col gap-1 text-sm">
          Username
          <input name="username" type="text" autoComplete="username" required maxLength={64}
            className="rounded border border-[var(--border)] bg-transparent px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-[var(--accent)]" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Password
          <input name="password" type="password" autoComplete="current-password" required
            className="rounded border border-[var(--border)] bg-transparent px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-[var(--accent)]" />
        </label>
        <p role="alert" className="min-h-5 text-sm text-[var(--danger)]">{error}</p>
        <button type="submit" disabled={busy}
          className="rounded bg-[var(--accent)] px-3 py-2 font-medium text-[var(--accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:opacity-60">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
