import { expect, test } from '@playwright/test';
import { buildExifSegment, insertAfterSoi } from '../src/lib/jpeg';
import type { Page } from '@playwright/test';
import { fillCreateForm, makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';
import type { Status } from './mockApi';

const ID = '00000000-0000-4000-8000-0000000000aa';
const SOME_KEY = 'A'.repeat(43); // valid shape (32 bytes) but not the right key

/** Samples the displayed <img> (drawn to a canvas; no fetch, which the CSP's connect-src blocks for blob:). */
async function probeDisplayed(page: Page) {
  return page.locator('.viewer img').evaluate((img: HTMLImageElement) => {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    const px = (fx: number, fy: number) => {
      const d = x.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data;
      return d[0] > 150 && d[2] < 100 ? 'red' : d[2] > 150 && d[0] < 100 ? 'blue' : `rgb(${d[0]},${d[1]},${d[2]})`;
    };
    return { width: c.width, height: c.height, left: px(0.04, 0.5), right: px(0.96, 0.5) };
  });
}

/** True if the URL still loads as an image (img-src allows blob:). */
function loadsAsImage(page: Page, url: string): Promise<boolean> {
  return page.evaluate((u) => new Promise<boolean>((resolve) => {
    const i = new Image();
    i.onload = () => resolve(true);
    i.onerror = () => resolve(false);
    i.src = u;
  }), url);
}

test('round trip: created link opens only on click and shows the upright watermarked image', async ({ page }) => {
  const api = await MockApi.install(page);
  await page.goto('/');
  const photo = insertAfterSoi(await makeRawJpeg(page, 1200, 800), buildExifSegment(6, { withGps: true }));
  const link = await fillCreateForm(page, photo);

  await page.goto(link);
  const viewButton = page.getByRole('button', { name: 'View document' });
  await expect(viewButton).toBeVisible();
  expect(api.statusCalls).toBeGreaterThanOrEqual(1);
  expect(api.openCalls).toBe(0); // loading the page (e.g. by a link-preview bot) does not consume a view

  await viewButton.click();
  const img = page.locator('.viewer img');
  await expect(img).toBeVisible();
  expect(api.openCalls).toBe(1);

  expect(await img.getAttribute('draggable')).toBe('false');
  expect(await img.getAttribute('src')).toMatch(/^blob:/);
  const contextMenuBlocked = await img.evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  expect(contextMenuBlocked).toBe(true);

  // Decrypted image is the uploaded one: portrait (orientation 6 applied), red half on the right.
  const probe = await probeDisplayed(page);
  expect(probe).toMatchObject({ width: 800, height: 1200, right: 'red', left: 'blue' });
});

test('object URL is revoked when leaving the viewer', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/');
  const link = await fillCreateForm(page, await makeRawJpeg(page, 300, 200));
  await page.goto(link);
  await page.getByRole('button', { name: 'View document' }).click();
  const src = await page.locator('.viewer img').getAttribute('src');
  expect(await loadsAsImage(page, src!)).toBe(true);

  await page.getByRole('link', { name: 'SeeNotKeep' }).click(); // client-side navigation unmounts the viewer
  await expect(page.locator('.viewer img')).toHaveCount(0);
  expect(await loadsAsImage(page, src!)).toBe(false);
});

const TERMINAL: Array<[Status | 'NOT_FOUND', string]> = [
  ['EXPIRED', 'This link has expired'],
  ['REVOKED', 'The sender revoked this link.'],
  ['LIMIT_REACHED', 'This link has been fully viewed.'],
  ['NOT_FOUND', 'This link doesn’t exist.'],
];

for (const [status, heading] of TERMINAL) {
  test(`status ${status} shows a clear message and never calls /open`, async ({ page }) => {
    const api = await MockApi.install(page);
    if (status !== 'NOT_FOUND') api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', status });
    await page.goto(`/s/${ID}#${SOME_KEY}`);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await expect(page.getByRole('button', { name: 'View document' })).toHaveCount(0);
    expect(api.openCalls).toBe(0);
  });
}

test('a link that runs out between status check and click shows the 410 reason', async ({ page }) => {
  const api = await MockApi.install(page);
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA' });
  await page.goto(`/s/${ID}#${SOME_KEY}`);
  await expect(page.getByRole('button', { name: 'View document' })).toBeVisible();
  api.shares.get(ID)!.status = 'LIMIT_REACHED';
  await page.getByRole('button', { name: 'View document' }).click();
  await expect(page.getByRole('heading', { name: 'This link has been fully viewed.' })).toBeVisible();
});

for (const [hash, text] of [['', 'missing or damaged'], ['#short', 'missing or damaged'], ['#' + '!'.repeat(43), 'missing or damaged']]) {
  test(`invalid fragment "${hash.slice(0, 8)}" shows an error without calling the API`, async ({ page }) => {
    const api = await MockApi.install(page);
    await page.goto(`/s/${ID}${hash}`);
    await expect(page.getByRole('heading', { name: 'This document couldn’t be opened.' })).toBeVisible();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByText('used one view')).toHaveCount(0); // no API call, so no view used
    expect(api.statusCalls + api.openCalls).toBe(0);
  });
}

test('a wrong key reports a decryption error and offers no retry', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/');
  const link = await fillCreateForm(page, await makeRawJpeg(page, 300, 200));
  await page.goto(link.split('#')[0] + '#' + SOME_KEY);
  await page.getByRole('button', { name: 'View document' }).click();
  await expect(page.getByRole('heading', { name: 'This document couldn’t be opened.' })).toBeVisible();
  await expect(page.getByText('This attempt used one view.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('a server that cannot be reached offers a retry', async ({ page }) => {
  await page.route('https://api.test/**', (r) => r.abort());
  await page.goto(`/s/${ID}#${SOME_KEY}`);
  await expect(page.getByRole('heading', { name: 'Can’t reach SeeNotKeep right now.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('production security headers (from vercel.json) are served and the app works under them', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await MockApi.install(page);
  const res = await page.goto('/');
  const csp = res!.headers()['content-security-policy'];
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(res!.headers()['referrer-policy']).toBe('no-referrer');

  const link = await fillCreateForm(page, await makeRawJpeg(page, 300, 200));
  await page.goto(link);
  await page.getByRole('button', { name: 'View document' }).click();
  await expect(page.locator('.viewer img')).toBeVisible();
  expect(errors.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
});

test('CSP connect-src allows only the app and the API origin; other origins are blocked', async ({ page }) => {
  const res = await page.goto('/');
  const csp = res!.headers()['content-security-policy'];
  // Production lists the Render API; the preview server swaps in the mock API origin only.
  expect(csp).toMatch(/connect-src 'self' https:\/\/api\.test;/);
  expect(csp).not.toMatch(/connect-src[^;]*\bhttps:(\s|;)/); // no blanket https: wildcard
  const outcome = await page.evaluate(() =>
    fetch('https://elsewhere.example/steal', { method: 'POST', body: 'x' }).then(() => 'sent', (e) => String(e)));
  expect(outcome).toMatch(/TypeError|Failed to fetch/);
});
