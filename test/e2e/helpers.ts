import { expect, type Page } from '@playwright/test';

export const CONTROL = 'http://127.0.0.1:18901';

export async function signIn(page: Page, to = '/'): Promise<void> {
  await page.goto(`/login?next=${encodeURIComponent(to)}`);
  await page.getByLabel('Username').fill('walter');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(to);
}

export async function control(path: string): Promise<void> {
  const res = await fetch(`${CONTROL}${path}`, { method: 'POST' });
  if (res.status !== 204) throw new Error(`control ${path} answered ${res.status}`);
}

/** Fails the test if the page breaks its Content-Security-Policy or throws. */
export function watchPage(page: Page): { problems: string[] } {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  return { problems };
}

/**
 * Stale data is served at once and refreshed in the background (CLAUDE.md section 6), so the
 * first load after a TTL expires still shows the old state. Load again to see the refresh.
 */
export async function reloadFresh(page: Page): Promise<void> {
  await page.reload();
  await page.waitForTimeout(1500);
  await page.reload();
}
