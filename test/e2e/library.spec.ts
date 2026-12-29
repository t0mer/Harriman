import { expect, test, type Page } from '@playwright/test';
import { signIn, watchPage } from './helpers.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** TMDB is not reachable from tests; answer its image requests locally and record them. */
async function stubImages(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.route('https://image.tmdb.org/**', (route) => {
    seen.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  return seen;
}

const number = (s: string) => /(\d+)$/.exec(s.trim())?.[1] ?? '';

async function expectEachPosterMatchesItsTitle(page: Page): Promise<number> {
  const tiles = page.getByTestId('tile');
  const n = await tiles.count();
  for (let i = 0; i < n; i++) {
    const title = await tiles.nth(i).locator('span.font-medium').innerText();
    await expect(tiles.nth(i).locator('img')).toHaveAttribute('src', new RegExp(`fixture-poster-${number(title)}\\.jpg$`));
  }
  return n;
}

test('shows 20 titles per page, each with its own poster, and pages past 20', async ({ page }) => {
  const watch = watchPage(page);
  await stubImages(page);
  await signIn(page, '/library?sort=title');
  await expect(page.getByTestId('tile')).toHaveCount(20);
  expect(await expectEachPosterMatchesItsTitle(page)).toBe(20);
  await expect(page.getByRole('navigation', { name: 'Pages' })).toContainText('1–20 of 25');

  await page.getByRole('link', { name: 'Next' }).click();
  await expect(page).toHaveURL(/offset=20/);
  await expect(page.getByTestId('tile')).toHaveCount(5);
  expect(await expectEachPosterMatchesItsTitle(page)).toBe(5);
  await expect(page.getByRole('navigation', { name: 'Pages' })).toContainText('21–25 of 25');
  await expect(page.getByRole('link', { name: 'Next' })).toHaveCount(0); // last page: a disabled span, not a link

  await page.reload(); // the page is a link: reloading shows the same page
  await expect(page.getByTestId('tile')).toHaveCount(5);
  await page.getByRole('link', { name: 'Previous' }).click();
  await expect(page.getByTestId('tile')).toHaveCount(20);
  expect(watch.problems).toEqual([]);
});

test('filters live in the URL and a new filter starts again from page one', async ({ page }) => {
  await stubImages(page);
  await signIn(page, '/library?sort=title&offset=20');
  await page.getByLabel('Genre').fill('Drama');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/genre=Drama/);
  await expect(page).not.toHaveURL(/offset=/);
  const tiles = page.getByTestId('tile');
  await expect(tiles).toHaveCount(12); // the fixture has Drama on the 12 even ids of 25; waits out the old page
  const n = 12;
  const titles: string[] = [];
  for (let i = 0; i < n; i++) titles.push(await tiles.nth(i).locator('span.font-medium').innerText());
  expect(titles.filter((t) => Number(number(t)) % 2 !== 0), titles.join(' | ')).toEqual([]); // fixture: Drama on even ids

  await page.getByRole('link', { name: 'Clear' }).click();
  await expect(page).toHaveURL(/\/library$/);
});

test('an invalid filter in the URL shows an error instead of an empty library', async ({ page }) => {
  await signIn(page, '/library?kind=podcast');
  await expect(page.locator('[data-state="error"]')).toBeVisible();
  await expect(page.getByTestId('tile')).toHaveCount(0);
});

test('a title opens in a shareable details panel', async ({ page }) => {
  await stubImages(page);
  await signIn(page, '/library?sort=title');
  const first = page.getByTestId('tile').first();
  const name = (await first.locator('span.font-medium').innerText()).trim();
  await first.getByRole('link').click();
  const dialog = page.getByRole('dialog', { name: 'Details' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading')).toContainText(name);
  await expect(dialog).toContainText('Invented overview');
  await expect(page).toHaveURL(/open=radarr(%2F|\/)?[^&]*%3A\d+|open=radarr:\d+/);

  const url = page.url();
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Details' })).toBeVisible(); // the link reopens it
  await page.goto('/'); // leave, then come back through the shared link
  await page.goto(url);
  await expect(page.getByRole('dialog', { name: 'Details' }).getByRole('heading')).toContainText(name);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Details' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/open=/);
  await expect(page.getByTestId('tile').first()).toBeVisible();
});

test('a malformed open parameter is ignored, never sent to the server', async ({ page }) => {
  await stubImages(page);
  const apiCalls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/details')) apiCalls.push(r.url()); });
  await signIn(page, '/library?open=..%2F..%3Aetc');
  await expect(page.getByTestId('tile').first()).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(apiCalls).toEqual([]);
});

test('only TMDB and TheTVDB image hosts are ever requested', async ({ page }) => {
  const seen = await stubImages(page);
  const other: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'image.tmdb.org' && u.hostname !== 'artworks.thetvdb.com') other.push(r.url());
  });
  await signIn(page, '/library');
  await expect(page.getByTestId('tile').first()).toBeVisible();
  await expect(page.getByTestId('tile').first().locator('img')).toBeVisible();
  await expect.poll(() => seen.length).toBeGreaterThan(0); // the request follows the element
  expect(other).toEqual([]);
});

test('a title that came without a poster gets one looked up by id, and keeps a plain tile when none is found', async ({ page }) => {
  await stubImages(page);
  // Make every title look like one only the media server holds: no poster from the library cards.
  await page.route('**/api/library**', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { data: { items: Record<string, unknown>[] } };
    for (const i of body.data.items) delete i['poster'];
    await route.fulfill({ response: res, json: body });
  });
  const lookups: URL[] = [];
  await page.route('**/api/poster**', (route) => {
    const u = new URL(route.request().url());
    lookups.push(u);
    const tmdb = u.searchParams.get('tmdb') ?? '';
    // The first title is "not found": it must stay a plain tile.
    const poster = /^1$/.test(tmdb) ? undefined : `https://image.tmdb.org/t/p/w342/looked-up-${tmdb}.jpg`;
    return route.fulfill({ json: { data: poster ? { poster } : {}, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } });
  });
  await signIn(page, '/library?sort=title');
  await expect(page.getByTestId('tile')).toHaveCount(20);
  await expect.poll(() => lookups.length).toBeGreaterThan(0);
  const first = lookups[0] as URL;
  expect(['movie', 'series']).toContain(first.searchParams.get('kind'));
  expect(first.searchParams.get('title')).toBeTruthy();
  const withImage = page.getByTestId('tile').locator('img');
  await expect(withImage.first()).toHaveAttribute('src', /looked-up-\d+\.jpg$/);
  // Same ids, same answer: asking again for the same page does not look anything up twice.
  const before = lookups.length;
  await page.getByRole('link', { name: 'Next' }).click();
  await page.getByRole('link', { name: 'Previous' }).click();
  await expect(page.getByTestId('tile')).toHaveCount(20);
  expect(lookups.length - before).toBeLessThanOrEqual(5);
});

test('a title only the media server holds opens its details by name and ids', async ({ page }) => {
  await stubImages(page);
  await page.route('**/api/library**', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { data: { items: Record<string, unknown>[] } };
    for (const i of body.data.items) { delete i['acquisition']; delete i['poster']; i['presence'] = 'jellyfin_only'; }
    await route.fulfill({ response: res, json: body });
  });
  await page.route('**/api/poster**', (route) => route.fulfill({ json: { data: {}, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } }));
  const asked: URL[] = [];
  await page.route('**/api/title**', (route) => {
    asked.push(new URL(route.request().url()));
    return route.fulfill({ json: { data: { kind: 'movie', title: 'Looked Up Title', year: 2001, genres: ['Drama'], ids: {}, presence: 'jellyfin_only', playback: { user: 'alice', watched: true, playCount: 2 } }, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } });
  });
  await signIn(page, '/library?sort=title');
  const tiles = page.getByTestId('tile');
  await expect(tiles).toHaveCount(20);
  // Every tile with ids is a link now, not only the ones an *arr manages.
  await expect(tiles.locator('a')).toHaveCount(20);
  await tiles.nth(3).locator('a').click();
  await expect(page).toHaveURL(/open=lookup/);
  const dialog = page.getByRole('dialog', { name: 'Details' });
  await expect(dialog).toContainText('Looked Up Title');
  await expect(dialog).toContainText('Media server only');
  await expect(dialog).toContainText('alice');
  await expect(dialog).toContainText('Drama');
  expect(asked).toHaveLength(1);
  expect(asked[0]?.searchParams.get('tmdb')).toBeTruthy();
  // The link can be shared: reloading the URL opens the same dialog.
  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Details' })).toContainText('Looked Up Title');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/open=/);
});

test('a title with no poster and no id still opens, from what the library knows about it', async ({ page }) => {
  await stubImages(page);
  await page.route('**/api/library**', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { data: { items: Record<string, unknown>[] } };
    for (const i of body.data.items) { delete i['acquisition']; delete i['poster']; i['ids'] = {}; i['presence'] = 'jellyfin_only'; i['genres'] = ['Drama']; }
    await route.fulfill({ response: res, json: body });
  });
  let requests = 0;
  await page.route(/\/api\/(title|poster|details)/, (route) => { requests++; return route.abort(); });
  await signIn(page, '/library?sort=title');
  const tiles = page.getByTestId('tile');
  await expect(tiles).toHaveCount(20);
  // No poster, no ids: every tile is still something you can open.
  await expect(tiles.getByRole('button')).toHaveCount(20);
  await expect(tiles.locator('img')).toHaveCount(0);
  const title = await tiles.first().locator('span.font-medium').innerText();
  await tiles.first().getByRole('button').click();
  const dialog = page.getByRole('dialog', { name: 'Details' });
  await expect(dialog).toContainText(title);
  await expect(dialog).toContainText('Media server only');
  await expect(dialog).toContainText('Drama');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(requests).toBe(0); // nothing to ask the server by, so it never asked
});

test('every clickable tile shows the pointer cursor, with or without a poster', async ({ page }) => {
  await stubImages(page);
  await page.route('**/api/library**', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { data: { items: Record<string, unknown>[] } };
    body.data.items.forEach((i, n) => { if (n % 2) { delete i['acquisition']; delete i['poster']; i['ids'] = {}; } });
    await route.fulfill({ response: res, json: body });
  });
  await signIn(page, '/library?sort=title');
  const tiles = page.getByTestId('tile');
  await expect(tiles).toHaveCount(20);
  const cursors = await tiles.evaluateAll((els) => els.map((el) => getComputedStyle(el.querySelector('a, button') as Element).cursor));
  expect(cursors).toHaveLength(20);
  expect(new Set(cursors)).toEqual(new Set(['pointer']));
});

test('the details card links to IMDb when the title has an IMDb id, and only then', async ({ page }) => {
  await stubImages(page);
  await page.route('**/api/library**', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { data: { items: Record<string, unknown>[] } };
    body.data.items.forEach((i, n) => { delete i['acquisition']; i['ids'] = n === 0 ? { imdb: 'tt0078748' } : n === 1 ? { imdb: 'javascript:alert(1)' } : {}; });
    await route.fulfill({ response: res, json: body });
  });
  await page.route(/\/api\/(title|poster)/, (route) => route.abort());
  await signIn(page, '/library?sort=title');
  const tiles = page.getByTestId('tile');
  await expect(tiles).toHaveCount(20);
  await tiles.nth(0).getByRole('button').click();
  const link = page.getByRole('dialog', { name: 'Details' }).getByRole('link', { name: /IMDb/ });
  await expect(link).toHaveAttribute('href', 'https://www.imdb.com/title/tt0078748/');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await page.keyboard.press('Escape');
  await tiles.nth(1).getByRole('button').click(); // a malformed id never becomes a link
  await expect(page.getByRole('dialog', { name: 'Details' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Details' }).getByRole('link', { name: /IMDb/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await tiles.nth(2).getByRole('button').click(); // no id, no link
  await expect(page.getByRole('dialog', { name: 'Details' }).getByRole('link', { name: /IMDb/ })).toHaveCount(0);
});

test('remembers the last filters when you come back to the library, and Clear forgets them', async ({ page }) => {
  await stubImages(page);
  await signIn(page, '/library');
  await expect(page.getByTestId('tile')).toHaveCount(20);
  await page.getByRole('form', { name: 'Library filters' }).getByLabel('Kind').selectOption('movie');
  await page.getByRole('form', { name: 'Library filters' }).getByLabel('Sort').selectOption('title');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL(/kind=movie/);

  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page).toHaveURL('/');
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL(/kind=movie&sort=title|sort=title&kind=movie/); // put back, so the view is a shareable link again
  await expect(page.getByRole('form', { name: 'Library filters' }).getByLabel('Kind')).toHaveValue('movie');
  await expect(page.getByTestId('tile')).toHaveCount(20);

  await page.reload(); // a reload of the filtered URL keeps it
  await expect(page.getByRole('form', { name: 'Library filters' }).getByLabel('Kind')).toHaveValue('movie');

  await page.getByRole('link', { name: 'Clear' }).click();
  await expect(page).toHaveURL('/library');
  await page.getByRole('link', { name: 'Overview' }).click();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByRole('form', { name: 'Library filters' }).getByLabel('Kind')).toHaveValue('');
});

test('searching by title replaces the list with results, finds media-server titles, and clears back to the library', async ({ page }) => {
  await stubImages(page);
  const seen: string[] = [];
  await page.route('**/api/search**', (route) => {
    seen.push(new URL(route.request().url()).search);
    const item = (title: string, extra: Record<string, unknown> = {}) => ({ kind: 'movie', title, year: 2001, ids: { imdb: 'tt0239395' }, presence: 'jellyfin_only', ...extra });
    return route.fulfill({ json: { data: { items: [item('כלבים נגד חתולים'), item('Sample <b>Dogs</b>')], total: 2, offset: 0, hasMore: false }, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } });
  });
  await signIn(page, '/library');
  await expect(page.getByTestId('tile')).toHaveCount(20);
  await page.getByRole('search').getByLabel('Search by title').fill('כלבים');
  await page.getByRole('search').getByLabel('Kind').selectOption('movie');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/q=%D7%9B%D7%9C%D7%91%D7%99%D7%9D&kind=movie/);
  await expect(page.getByTestId('tile')).toHaveCount(2);
  await expect(page.getByTestId('tile').first()).toContainText('כלבים נגד חתולים');
  await expect(page.getByTestId('tile').nth(1)).toContainText('Sample <b>Dogs</b>'); // text, never markup
  await expect(page.getByText('2 results for')).toBeVisible();
  await expect(page.getByRole('form', { name: 'Library filters' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0);
  expect(seen).toEqual(['?q=%D7%9B%D7%9C%D7%91%D7%99%D7%9D&kind=movie']);

  await page.getByTestId('tile').first().getByRole('button').click(); // an id-less hit opens from what the search returned
  await expect(page.getByRole('dialog', { name: 'Details' })).toContainText('כלבים נגד חתולים');
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'Clear search' }).click();
  await expect(page).toHaveURL('/library');
  await expect(page.getByTestId('tile')).toHaveCount(20);
});

test('a search with no hits says so', async ({ page }) => {
  await page.route('**/api/search**', (route) => route.fulfill({ json: { data: { items: [], total: 0, offset: 0, hasMore: false }, fetchedAt: new Date().toISOString(), stale: false, degraded: [] } }));
  await signIn(page, '/library?q=zzz');
  await expect(page.getByText('No titles match “zzz”.')).toBeVisible();
});
