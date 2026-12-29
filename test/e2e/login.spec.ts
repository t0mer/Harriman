import { expect, test } from '@playwright/test';

const USER = 'walter';
const PASS = 'correct horse battery';

async function signIn(page: import('@playwright/test').Page, password = PASS) {
  await page.getByLabel('Username').fill(USER);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('asks for login, shows errors, returns to the requested page, logs out', async ({ page }) => {
  await page.goto('/system?tab=1');
  await expect(page).toHaveURL(/\/login\?next=%2Fsystem%3Ftab%3D1$/);
  await expect(page.getByRole('heading', { name: 'Harriman' })).toBeVisible();

  // Password managers: real form, standard autocomplete tokens.
  await expect(page.locator('form')).toHaveCount(1);
  await expect(page.getByLabel('Username')).toHaveAttribute('autocomplete', 'username');
  await expect(page.getByLabel('Password')).toHaveAttribute('autocomplete', 'current-password');

  await signIn(page, 'not the password!');
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password.');
  await expect(page).toHaveURL(/\/login/);

  await signIn(page);
  await expect(page).toHaveURL('/system?tab=1');
  await expect(page.getByRole('region', { name: 'Services' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('region', { name: 'Services' })).toBeVisible(); // the session survives a reload

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/); // the server session is gone, not just the page state
});

test('never follows an off-site return path', async ({ page }) => {
  for (const next of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`);
    await signIn(page);
    await expect(page).toHaveURL('/');
    await page.getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL('/login');
  }
});

test('has no horizontal scroll and kiosk mode hides logout', async ({ page }) => {
  await page.goto('/login');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await signIn(page);
  await page.goto('/?kiosk=1');
  await expect(page.getByTestId('status-strip')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(0);
});

test('page makes no request outside its own origin and loads nothing inline', async ({ page }) => {
  const external: string[] = [];
  const violations: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1')) external.push(r.url());
  });
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  await page.goto('/login');
  await signIn(page);
  await expect(page.getByTestId('status-strip')).toBeVisible();
  expect(external).toEqual([]);
  expect(violations).toEqual([]);
});

test('the favicon is public, linked from the page and served as SVG', async ({ page, request }) => {
  await page.goto('/login');
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
  const res = await request.get('/favicon.svg');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/svg+xml');
  expect(await res.text()).not.toMatch(/<script/i);
});
