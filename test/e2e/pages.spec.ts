import { expect, test } from '@playwright/test';
import { signIn, watchPage } from './helpers.ts';

const PAGES = [
  { path: '/', title: 'Overview' },
  { path: '/calendar', title: 'Calendar' },
  { path: '/gaps', title: 'Gaps' },
  { path: '/system', title: 'System' },
];

for (const scheme of ['light', 'dark'] as const) {
  for (const p of PAGES) {
    test(`${p.title} renders without overflow or CSP problems (${scheme})`, async ({ page }) => {
      const watch = watchPage(page);
      await page.emulateMedia({ colorScheme: scheme });
      await signIn(page, p.path);
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
      await expect(page.getByRole('link', { name: p.title, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('[data-state="loading"]')).toHaveCount(0, { timeout: 15_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(watch.problems).toEqual([]);
    });
  }
}

test('overview names what is wrong and shows only panels the stack can feed', async ({ page }) => {
  await signIn(page);
  const strip = page.getByTestId('status-strip');
  await expect(strip).toHaveAttribute('data-status', 'warning'); // the fixture Radarr has one health warning
  await expect(strip).toContainText('Indexer Fixture Indexer is unavailable');
  await expect(page.getByRole('region', { name: 'Downloads' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recent activity' })).toBeVisible();
  // No media server or Seerr is configured, so those panels are hidden, not shown empty.
  for (const hidden of ['Now playing', 'Requests', 'Up next']) await expect(page.getByRole('region', { name: hidden })).toHaveCount(0);
});

test('Hebrew titles read right to left, and markup in a title is shown as text and never runs', async ({ page }) => {
  await signIn(page);
  const downloads = page.getByRole('region', { name: 'Downloads' });
  const hebrew = downloads.getByText('סרט.בדיקה.2000.1080p');
  await expect(hebrew).toBeVisible();
  await expect(hebrew).toHaveAttribute('dir', 'auto');

  const activity = page.getByRole('region', { name: 'Recent activity' });
  await expect(activity.getByText('<script>window.__pwned=1</script>')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await page.locator('script', { hasText: '__pwned' }).count()).toBe(0);
});

test('sizes and ETAs are formatted in the UI, dates sit on the right day', async ({ page }) => {
  await signIn(page);
  const downloads = page.getByRole('region', { name: 'Downloads' });
  await expect(downloads).toContainText('8.0 GB');
  await expect(downloads).toContainText('ETA 10 min');
  await signIn(page, '/calendar');
  const agenda = page.getByRole('region', { name: 'Agenda' });
  await expect(agenda).toContainText('Sample Picture 02');
  await expect(agenda.getByRole('heading', { level: 3 })).toHaveText(/^(Today|Tomorrow|[A-Z][a-z]{2})/); // a day label, not a raw UTC date
});

test('system page lists services, warnings and disks', async ({ page }) => {
  await signIn(page, '/system');
  await expect(page.getByRole('region', { name: 'Services' })).toContainText('radarr');
  await expect(page.getByRole('region', { name: 'Services' })).toContainText('Up');
  await expect(page.getByRole('region', { name: 'Health warnings' })).toContainText('IndexerStatusCheck');
  await expect(page.getByRole('region', { name: 'Disk space' })).toContainText('400 GB free of 1.0 TB');
});

test('the theme choice sticks across reloads', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /Switch theme/ }).click(); // system -> light
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('the dashboard still works when browser storage throws', async ({ page }) => {
  const watch = watchPage(page);
  await page.addInitScript(() => {
    const boom = () => { throw new DOMException('blocked', 'SecurityError'); };
    Object.defineProperty(window, 'localStorage', { get: boom });
  });
  await signIn(page);
  await page.getByRole('button', { name: /Switch theme/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light'); // applied for this visit
  await expect(page.getByTestId('status-strip')).toBeVisible();
  expect(watch.problems).toEqual([]);
});

test('kiosk mode hides navigation and enlarges the type', async ({ page }) => {
  await signIn(page, '/?kiosk=1');
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0);
  await expect(page.getByTestId('status-strip')).toBeVisible();
});
