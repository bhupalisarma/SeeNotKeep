import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fillCreateForm, makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';

const ID = '00000000-0000-4000-8000-0000000000bb';
const KEY = 'A'.repeat(43);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d: Date) => `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
const human = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const VIEW = (page: Page) => page.getByRole('button', { name: 'View document' });

/** Creates a real share through the Create page and returns its link (and the mock). */
async function realLink(page: Page) {
  const api = await MockApi.install(page);
  await page.goto('/');
  const link = await fillCreateForm(page, await makeRawJpeg(page, 600, 400));
  return { api, link };
}

test('before opening: sealed placeholder, copy, real expiry row, and /open only on click', async ({ page }) => {
  const api = await MockApi.install(page);
  const expires = new Date(Date.now() + 3 * 86_400_000 + 3_600_000);
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', expiresAt: expires.toISOString() });
  await page.goto(`/s/${ID}#${KEY}`);

  await expect(page.getByText('Shared with you', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Someone shared a document with you.');
  await expect(page.getByText('It’s watermarked for you and decrypts on this device only. Opening it uses one of its views.')).toBeVisible();
  await expect(page.locator('.sealed')).toHaveAttribute('aria-hidden', 'true');
  const facts = page.locator('.viewer__facts');
  await expect(facts).toContainText(`Expires ${short(expires)}`, { ignoreCase: true });
  await expect(page.getByTestId('countdown')).toHaveText(/^3D 0[01]H \d{2}M \d{2}S$/);
  await expect(facts).not.toContainText(/views|for /i); // status API has no recipient or views
  await expect(VIEW(page)).toBeVisible();
  await expect(VIEW(page).locator('svg')).toHaveCount(1); // Eye icon
  await expect(page.getByText('We never save it to your device.')).toBeVisible();
  await expect(page.getByText('Encrypted document')).toBeVisible();
  await page.waitForTimeout(300);
  expect(api.openCalls).toBe(0);
});

test('opening shows real steps, ignores repeat clicks, then reveals with the redaction sweep', async ({ page }) => {
  const { api, link } = await realLink(page);
  api.openDelayMs = 600;
  await page.goto(link);
  await VIEW(page).click();
  const busy = page.locator('.viewer__action .btn');
  await expect(busy).toHaveText('Opening…');
  await expect(busy).toHaveAttribute('aria-busy', 'true');
  await busy.click({ force: true });
  await busy.click({ force: true });

  const img = page.locator('.viewer__doc img');
  await expect(img).toBeVisible({ timeout: 10_000 });
  expect(api.openCalls).toBe(1);

  // Redaction Sweep: starts only after decode, then rests off to the right.
  const panel = page.getByTestId('redaction');
  await expect(panel).toHaveClass(/is-revealed/);
  await expect.poll(() => panel.evaluate((el) => el.getAnimations().every((a) => a.playState === 'finished'))).toBe(true);
  const [p, i] = [(await panel.boundingBox())!, (await img.boundingBox())!];
  expect(p.x).toBeGreaterThanOrEqual(i.x + i.width); // no longer covers the image

  // Rows and caption.
  await expect(page.getByText(/^View counted · \d{1,2}:\d{2}/i)).toBeVisible();
  await expect(page.getByText(/Link expires in/i)).toBeVisible();
  await expect(page.getByText('This copy is watermarked for the person it was shared with. Closing it doesn’t give the view back.')).toBeVisible();
  // Image protections kept.
  await expect(img).toHaveAttribute('draggable', 'false');
  expect(await img.evaluate((el) => {
    const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  })).toBe(true);
});

test('close document: header button discards the copy and shows the real status again', async ({ page }) => {
  const { link } = await realLink(page);
  await page.goto(link);
  await expect(page.getByRole('button', { name: /close/i })).toHaveCount(0);
  await VIEW(page).click();
  const img = page.locator('.viewer__doc img');
  await expect(img).toBeVisible();
  const url = (await img.getAttribute('src'))!;
  const close = page.locator('header').getByRole('button', { name: 'Close document' });
  await expect(close).toBeVisible();
  await expect(page.getByText('Encrypted document')).toHaveCount(0);

  await close.click();
  await expect(VIEW(page)).toBeVisible(); // status re-checked: still ACTIVE (unlimited)
  await expect(page.locator('header').getByRole('button', { name: /close/i })).toHaveCount(0);
  const loads = await page.evaluate((u) => new Promise<boolean>((r) => { const i = new Image(); i.onload = () => r(true); i.onerror = () => r(false); i.src = u; }), url);
  expect(loads).toBe(false); // object URL revoked
});

const STAMPS = [
  ['EXPIRED', 'Link expired', 'This link has expired.', 'Expired'],
  ['REVOKED', 'Link revoked', 'The sender revoked this link.', 'Revoked'],
  ['LIMIT_REACHED', 'View limit reached', 'This link has been fully viewed.', 'All views used'],
] as const;

for (const [status, label, title, stamp] of STAMPS) {
  test(`${status}: label, heading, stamp with impact, no retry`, async ({ page }) => {
    const api = await MockApi.install(page);
    const expires = new Date(Date.now() - 86_400_000);
    api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', status, expiresAt: expires.toISOString() });
    await page.goto(`/s/${ID}#${KEY}`);
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    const s = page.locator('.stamp');
    await expect(s).toHaveText(stamp);
    await expect(s).toHaveClass(/stamp--impact/);
    await expect(s).toHaveClass(status === 'REVOKED' ? /stamp--danger/ : /stamp--muted/);
    if (status === 'EXPIRED') {
      await expect(page.getByText(`The sender set it to stop working on ${human(expires)}. Ask them for a new link if you still need the document.`)).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    expect(api.openCalls).toBe(0);
  });
}

test('expired between status and click: 410 uses the date already known', async ({ page }) => {
  const api = await MockApi.install(page);
  const expires = new Date(Date.now() + 86_400_000);
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', expiresAt: expires.toISOString() });
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(VIEW(page)).toBeVisible();
  api.shares.get(ID)!.status = 'EXPIRED';
  await VIEW(page).click();
  await expect(page.getByText(`stop working on ${human(expires)}.`)).toBeVisible();
});

test('NOT_FOUND shows the FileX icon state; a bad id never calls the API', async ({ page }) => {
  const api = await MockApi.install(page);
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(page.getByText('Not found', { exact: true })).toBeVisible();
  await expect(page.getByText('Check that you copied the whole link, including everything after the # sign.')).toBeVisible();
  await expect(page.locator('.viewer__icon--file-x')).toBeVisible();
  await expect(page.locator('.stamp')).toHaveCount(0);

  const calls = api.statusCalls;
  await page.goto(`/s/not-a-uuid#${KEY}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link doesn’t exist.');
  expect(api.statusCalls).toBe(calls);
});

test('network error: WifiOff state, Try again re-checks and recovers', async ({ page }) => {
  let fail = true;
  const api = new MockApi();
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA' });
  await page.route('https://api.test/**', (route) => (fail ? route.abort() : api.handle(route)));
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(page.getByText('Connection problem', { exact: true })).toBeVisible();
  await expect(page.getByText('Check your connection and try again. If the service was idle, it can take up to a minute to wake up.')).toBeVisible();
  await expect(page.locator('.viewer__icon--wifi-off')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(VIEW(page)).toBeVisible();
});

test('429: "Too many attempts" without the server text; falls back when Retry-After is hidden', async ({ page }) => {
  const api = await MockApi.install(page);
  api.failStatusWith = 429;
  api.retryAfter = '20';
  api.exposeRetryAfter = false; // e.g. a proxy that strips the CORS expose header: fall back
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(page.getByText('Too many attempts', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Too many attempts.');
  await expect(page.getByText('Wait a minute and try again.')).toBeVisible();
  await expect(page.getByText(/Too many requests|Try again in/)).toHaveCount(0);
  await expect(page.locator('.viewer__icon--timer')).toBeVisible();

  // Retry works once the limit has passed.
  api.failStatusWith = null;
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA' });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(VIEW(page)).toBeVisible();
});

test('429 uses the Retry-After seconds when the API exposes the header', async ({ page }) => {
  const api = await MockApi.install(page);
  api.failStatusWith = 429;
  api.retryAfter = '20';
  api.exposeRetryAfter = true;
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(page.getByText('Wait 20 seconds and try again.')).toBeVisible();
});

test('other API errors (500) show a generic message with a retry', async ({ page }) => {
  const api = await MockApi.install(page);
  api.failStatusWith = 500;
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Something went wrong.');
  await expect(page.getByText('Request failed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('countdown reaching zero re-checks the server once (no loop on clock skew)', async ({ page }) => {
  test.setTimeout(45_000);
  const api = await MockApi.install(page);
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', expiresAt: new Date(Date.now() + 4_000).toISOString() });
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(VIEW(page)).toBeVisible();
  // Server disagrees with the clock and keeps saying ACTIVE with the same (now past) expiry.
  await expect.poll(() => api.statusCalls, { timeout: 8000 }).toBe(2);
  await page.waitForTimeout(2500);
  expect(api.statusCalls).toBe(2);

  // Real expiry: the re-check shows EXPIRED.
  const api2 = await MockApi.install(page);
  api2.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', expiresAt: new Date(Date.now() + 5_000).toISOString() });
  await page.reload(); // goto(same URL) would only be a hash navigation
  await expect(VIEW(page)).toBeVisible();
  api2.shares.get(ID)!.status = 'EXPIRED';
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This link has expired.', { timeout: 9000 });
});

test.describe('phone (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('full-width action, "Close" in header, no horizontal scroll in any state', async ({ page }) => {
    const { link } = await realLink(page);
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    await page.goto(link);
    await expect(VIEW(page)).toBeVisible();
    expect((await VIEW(page).boundingBox())!.width).toBeGreaterThan(340);
    expect(await noScroll()).toBe(true);
    await VIEW(page).click();
    const close = page.locator('header').getByRole('button', { name: 'Close' });
    await expect(close).toBeVisible();
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await noScroll()).toBe(true);

    await page.goto(`/s/${ID}#${KEY}`); // not found (unknown to this mock)
    await expect(page.getByText('Not found', { exact: true })).toBeVisible();
    expect(await noScroll()).toBe(true);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('document shows immediately with no sweep; stamps appear at rest', async ({ page }) => {
    const { link, api } = await realLink(page);
    await page.goto(link);
    await VIEW(page).click();
    const img = page.locator('.viewer__doc img');
    await expect(img).toBeVisible();
    await expect(page.getByTestId('redaction')).toHaveClass(/is-revealed/);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    const [p, i] = [(await page.getByTestId('redaction').boundingBox())!, (await img.boundingBox())!];
    expect(p.x).toBeGreaterThanOrEqual(i.x + i.width);

    const id = [...api.shares.keys()][0];
    api.shares.get(id)!.status = 'REVOKED';
    await page.reload(); // goto(same URL) would only be a hash navigation
    await expect(page.locator('.stamp')).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await page.locator('.stamp').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });
});
