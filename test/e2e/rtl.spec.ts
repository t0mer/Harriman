import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

const he = ['כלבים נגד חתולים', 'סטארגייט: תיבת האמת', 'הארי פוטר והאבן הפילוסופית - מהדורה מורחבת עם כותרת ארוכה מאוד מאוד', 'שרק 2'];
const item = (title: string, n: number) => ({ kind: n % 2 ? 'series' : 'movie', title, year: 2000 + n, ids: { imdb: `tt0${100000 + n}`, tmdb: 100 + n }, presence: 'jellyfin_only', genres: ['דרמה'] });
const ok = (data: unknown) => ({ json: { data, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } });

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test.beforeEach(async ({ page }) => {
  await page.route('**/api/library**', (r) => r.fulfill(ok({ items: he.map(item), total: 4, offset: 0, hasMore: false })));
  await page.route('**/api/search**', (r) => r.fulfill(ok({ items: he.map(item), total: 4, offset: 0, hasMore: false })));
  await page.route('**/api/title**', (r) => r.fulfill(ok({ kind: 'movie', title: he[2], year: 2001, ids: { imdb: 'tt0100002', tmdb: 102 }, genres: ['דרמה'], presence: 'jellyfin_only', playback: { user: 'דנה', watched: true } })));
});

test('Hebrew titles stay on screen and the layout mirrors in a right-to-left page', async ({ page }) => {
  for (const dir of ['ltr', 'rtl']) {
    await signIn(page, '/library');
    await page.evaluate((d) => { document.documentElement.dir = d; }, dir);
    await expect(page.getByTestId('tile')).toHaveCount(4);
    expect(await noSideScroll(page), `library, ${dir}`).toBe(true);
    // Every service-supplied title works out its own direction.
    for (const t of await page.getByTestId('tile').locator('span[dir=auto]').all()) await expect(t).toHaveAttribute('dir', 'auto');
    await expect(page.getByTestId('tile').first().locator('span[dir=auto]').first()).toContainText('כלבים נגד חתולים');
    await page.getByTestId('tile').nth(2).locator('a, button').first().click();
    const dialog = page.getByRole('dialog', { name: 'Details' });
    await expect(dialog).toContainText('מהדורה מורחבת');
    expect(await noSideScroll(page), `dialog, ${dir}`).toBe(true);
    const box = await dialog.boundingBox();
    const view = page.viewportSize();
    expect(box && view && box.x >= 0 && box.x + box.width <= view.width, `dialog inside the window, ${dir}`).toBe(true);
    await page.keyboard.press('Escape');
  }
});

test('the page range is isolated so it reads 1–4 of 4 in a right-to-left page', async ({ page }) => {
  await signIn(page, '/library');
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  const range = page.getByRole('navigation', { name: 'Pages' }).locator('bdi');
  await expect(range).toHaveText('1–4 of 4');
  expect(await range.evaluate((el) => getComputedStyle(el).unicodeBidi)).toBe('isolate');
});

for (const path of ['/', '/calendar', '/gaps', '/system', '/library?q=כלבים']) {
  test(`${path} has no sideways scroll in a right-to-left page`, async ({ page }) => {
    await signIn(page, path);
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    await page.waitForTimeout(800);
    expect(await noSideScroll(page)).toBe(true);
  });
}
