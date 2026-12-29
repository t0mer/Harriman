import { expect, test } from '@playwright/test';
import { control, reloadFresh, signIn } from './helpers.ts';

// These change shared server state (a service goes down, arr-mcp stops, the clock jumps), so they
// run once, last, on one project. The file name sorts after the others on purpose.
test.describe.configure({ mode: 'serial' });
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop-dark', 'outage scenarios run once');
});

const MIN = 60_000;

test('a service that is down is named in the status strip, then recovers', async ({ page }) => {
  await signIn(page);
  await expect(page.getByTestId('status-strip')).toBeVisible();
  await control('/service-down');
  await control(`/advance?ms=${2 * MIN}`); // health is cached for 60 s
  await reloadFresh(page);
  const strip = page.getByTestId('status-strip');
  await expect(strip).toHaveAttribute('data-status', 'down');
  await expect(strip).toContainText('radarr');
  await page.goto('/system');
  await expect(page.getByRole('region', { name: 'Services' })).toContainText('Down');

  await control('/service-up');
  await control(`/advance?ms=${10 * MIN}`);
  await page.goto('/'); // the status strip lives on the Overview
  await reloadFresh(page);
  await expect(page.getByTestId('status-strip')).toHaveAttribute('data-status', 'warning');
});

test('arr-mcp down: the last data stays on screen with its age and a notice', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('region', { name: 'Downloads' })).toContainText('8.0 GB');
  await control('/stop-arr-mcp');
  await control(`/advance?ms=${60 * MIN}`); // every cached entry is now stale
  await page.reload();
  const downloads = page.getByRole('region', { name: 'Downloads' });
  await expect(downloads).toContainText('8.0 GB'); // the old data, not an error screen
  await expect(downloads).toContainText(/Showing data as of/);
  await expect(page.getByRole('region', { name: 'Recent activity' })).toContainText('Showing data as of');
  // The status strip must not claim "all good" from an old snapshot.
  await expect(page.getByTestId('status-strip')).toHaveAttribute('data-status', 'stale');
  await expect(page.getByTestId('status-strip')).not.toContainText('All good');
});

test('an expired session while the dashboard is open sends the user to login and stops polling', async ({ page }) => {
  await signIn(page);
  await expect(page.getByTestId('status-strip')).toBeVisible();
  const calls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/panels') || r.url().includes('/api/meta')) calls.push(r.url()); });
  await control(`/advance?ms=${31 * 24 * 60 * MIN}`);
  await expect(page).toHaveURL(/\/login\?next=/, { timeout: 30_000 });
  await page.waitForTimeout(500);
  const after = calls.length;
  await page.waitForTimeout(12_000); // longer than the fastest poll (10 s)
  expect(calls.length).toBe(after); // nothing keeps polling once logged out
});
