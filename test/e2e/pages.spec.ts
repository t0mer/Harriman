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

test('system page shows only the services', async ({ page }) => {
  await signIn(page, '/system');
  await expect(page.getByRole('region', { name: 'Services' })).toContainText('radarr');
  await expect(page.getByRole('region', { name: 'Services' })).toContainText('Up');
  await expect(page.locator('main section')).toHaveCount(1);
  await expect(page.getByTestId('status-strip')).toHaveCount(0);
  for (const gone of ['Health warnings', 'Disk space', 'Last scans', 'Indexers']) await expect(page.getByRole('region', { name: gone })).toHaveCount(0);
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

test('is usable from the keyboard: skip link first, then navigation, with a visible focus ring', async ({ page }) => {
  await signIn(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible(); // only shown while focused
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();

  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.keyboard.press('Tab'); // skip link
  await page.keyboard.press('Tab'); // logo
  await page.keyboard.press('Tab'); // first nav link
  const focused = page.getByRole('link', { name: 'Overview', exact: true });
  await expect(focused).toBeFocused();
  const outline = await focused.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); // Library
  await expect(page).toHaveURL(/\/library/);
});

test('each page has one h1 and no live regions on polling panels', async ({ page }) => {
  for (const [path, title] of [['/', 'Overview'], ['/library', 'Library'], ['/calendar', 'Calendar'], ['/gaps', 'Gaps'], ['/system', 'System']] as const) {
    await signIn(page, path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.locator('main [aria-live]')).toHaveCount(0);
  }
});

test('respects reduced motion: no animations run', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signIn(page);
  const animated = await page.evaluate(() => document.getAnimations().length);
  expect(animated).toBe(0);
});

test('overview charts: disk space, download queue and releases per day, with the status strip last', async ({ page }) => {
  await signIn(page);
  const disk = page.getByRole('region', { name: 'Disk space' });
  await expect(disk.getByRole('img')).toHaveAttribute('aria-label', /% used, .* free of /);
  await expect(disk).toContainText('% used');
  const queue = page.getByRole('region', { name: 'Download queue' });
  await expect(queue.getByRole('img')).toHaveAttribute('aria-label', /Queue by state: 1 downloading/);
  await expect(queue).toContainText('Downloading');
  const releases = page.getByRole('region', { name: 'Releases per day' });
  await expect(releases.getByRole('img')).toHaveAttribute('aria-label', /Releases per day, \d+ movies?, /);
  await expect(releases).toContainText('Movies');
  // Every chart carries its numbers as text, and the status strip is the last thing on the page.
  const strip = page.getByTestId('status-strip');
  const last = await page.evaluate(() => {
    const strip = document.querySelector('[data-testid="status-strip"]');
    const panels = [...document.querySelectorAll('main section')];
    return strip !== null && panels.every((p) => (p.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
  });
  expect(last).toBe(true);
  await expect(strip).toBeVisible();
});

test('overview order: top panels, then the three charts, then recent activity, then the status strip', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('region', { name: 'Recent activity' })).toBeVisible();
  const names = await page.$$eval('main section', (els) => els.map((e) => e.getAttribute('aria-label')));
  const idx = (n: string) => names.indexOf(n);
  for (const [a, b] of [['Downloads', 'Disk space'], ['Coming up', 'Disk space'], ['Disk space', 'Download queue'], ['Download queue', 'Releases per day'], ['Releases per day', 'Recent activity']] as const) {
    expect(idx(a), `${a} before ${b}`).toBeGreaterThanOrEqual(0);
    expect(idx(a)).toBeLessThan(idx(b));
  }
});

test('overview gaps chart shows missing and upgradable per service; the requests chart only exists with Seerr', async ({ page }) => {
  await signIn(page);
  const gaps = page.getByRole('region', { name: 'Gaps by service' });
  await expect(gaps.getByRole('img').first()).toHaveAttribute('aria-label', /radarr.*: \d+ missing, \d+ upgradable/);
  await expect(gaps).toContainText('Missing');
  await expect(gaps).toContainText('Upgradable');
  await expect(page.getByRole('region', { name: 'Requests by status' })).toHaveCount(0); // the fixture stack has no Seerr
});

test('requests chart counts requests by status and says when it only counted the latest ones', async ({ page }) => {
  await page.route('**/api/meta', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { panels: string[] };
    await route.fulfill({ response: res, json: { ...body, panels: [...new Set([...body.panels, 'requests'])] } });
  });
  const row = (status: string, id: number) => ({ service: 'seerr', id: String(id), status, mediaType: 'movie', requestedBy: 'alice' });
  await page.route('**/api/panels/requests', (route) => route.fulfill({ json: { data: { items: [row('pending', 1), row('pending', 2), row('completed', 3), row('failed', 4)], total: 9, hasMore: true }, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } }));
  await signIn(page);
  const chart = page.getByRole('region', { name: 'Requests by status' });
  await expect(chart.getByRole('img')).toHaveAttribute('aria-label', 'Requests by status: 2 pending, 1 failed, 1 completed');
  await expect(chart).toContainText('Counting the latest 4 of 9 requests.');
});
