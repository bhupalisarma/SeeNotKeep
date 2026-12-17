import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';

async function create(page: Page, opts: { preset?: string; recipient?: string } = {}) {
  await page.goto('/');
  const jpeg = await makeRawJpeg(page, 600, 400);
  await page.setInputFiles('input[type=file]', { name: 'id.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg) });
  await page.getByLabel('For', { exact: true }).fill(opts.recipient ?? 'Priya Sharma');
  await page.getByLabel('Purpose', { exact: true }).fill('Hotel check-in');
  if (opts.preset) await page.getByRole('button', { name: opts.preset, exact: true }).click();
  await page.locator('button.progress-btn').click();
  await expect(page.getByLabel('Share link')).toBeVisible({ timeout: 15_000 });
}

test('link ready shows real creation data, link and live countdown', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const api = await MockApi.install(page);
  await create(page, { preset: 'Airbnb' });

  await expect(page.getByText('Link ready', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sealed for Priya Sharma.');
  await expect(page.getByText(/^Send this link to them\. It stops working after 3 views or on \d{1,2} [A-Z][a-z]{2} \d{4}, whichever comes first\.$/)).toBeVisible();

  const link = await page.getByLabel('Share link').inputValue();
  const id = [...api.shares.keys()][0];
  expect(link).toMatch(new RegExp(`/s/${id}#[A-Za-z0-9_-]{43}$`));

  const facts = page.getByTestId('ready-facts');
  await expect(facts).toContainText('Views 0 / 3');
  const countdown = page.getByTestId('countdown');
  await expect(countdown).toHaveAttribute('role', 'timer');
  await expect(countdown).toHaveText(/^1D 23H 59M \d{2}S$/);
  const first = await countdown.textContent();
  await expect.poll(() => countdown.textContent(), { timeout: 3000 }).not.toBe(first); // ticks

  // Stamp carries the real expiry from the API response.
  const expires = new Date(api.shares.get(id)!.fields.expiresAt);
  const day = String(expires.getDate()).padStart(2, '0');
  await expect(page.locator('.stamp')).toContainText(new RegExp(`Expires ${day} [A-Z][a-z]{2} ${expires.getFullYear()}`, 'i'));
  await expect(page.locator('.stamp')).toHaveClass(/stamp--impact/);

  // Preview is the exact uploaded JPEG, shown via a blob: URL.
  await expect(page.locator('.ready__side img')).toHaveAttribute('src', /^blob:/);
});

test('unlimited views: copy adapts and views read NO LIMIT', async ({ page }) => {
  await MockApi.install(page);
  await create(page, { preset: 'Landlord' });
  await expect(page.getByText(/^Send this link to them\. It stops working on \d{1,2} [A-Z][a-z]{2} \d{4}\.$/)).toBeVisible();
  await expect(page.getByTestId('ready-facts')).toContainText('Views 0 / NO LIMIT');
  await expect(page.getByTestId('countdown')).toHaveText(/^36[45]D \d{2}H \d{2}M \d{2}S$/);
});

test('icon morph: Copy → Copied for 1.6 s, then back; clipboard holds the link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await MockApi.install(page);
  await create(page);
  const btn = page.locator('.copy-btn');
  await btn.click();
  await expect(btn).toHaveAccessibleName('Copied');
  await expect(btn).toHaveClass(/is-copied/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await page.getByLabel('Share link').inputValue());
  await expect(btn).toHaveAccessibleName('Copy', { timeout: 2500 });
  await expect(btn).not.toHaveClass(/is-copied/);
});

test('share button only when navigator.share exists', async ({ page }) => {
  await MockApi.install(page);
  await create(page);
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0); // headless Chromium: no Web Share

  const page2 = await page.context().newPage();
  await page2.addInitScript(() => {
    (window as unknown as { __shared: unknown[] }).__shared = [];
    Object.defineProperty(navigator, 'share', {
      value: (data: unknown) => { (window as unknown as { __shared: unknown[] }).__shared.push(data); return Promise.resolve(); },
    });
  });
  await MockApi.install(page2);
  await create(page2);
  await page2.getByRole('button', { name: 'Share', exact: true }).click();
  const shared = await page2.evaluate(() => (window as unknown as { __shared: Array<{ url: string }> }).__shared);
  expect(shared[0].url).toBe(await page2.getByLabel('Share link').inputValue());
});

test('backup prompt downloads a backup; create another returns to an empty form', async ({ page }) => {
  await MockApi.install(page);
  await create(page);
  await expect(page.getByText('Back up your links')).toBeVisible();
  await expect(page.getByText('Revoking needs a token saved in this browser. If you clear it or switch devices, restore from a backup file.')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);

  const blobUrl = await page.locator('.ready__side img').getAttribute('src');
  await page.getByRole('button', { name: 'Create another link' }).click();
  await expect(page.getByTestId('dropzone')).toBeVisible();
  await expect(page.getByLabel('For', { exact: true })).toHaveValue('');
  // The preview object URL was revoked.
  const stillLoads = await page.evaluate((u) => fetch(u!).then(() => true, () => false), blobUrl);
  expect(stillLoads).toBe(false);
});

test('the key is never stored and never sent to the API', async ({ page }) => {
  const api = await MockApi.install(page);
  await create(page);
  const key = (await page.getByLabel('Share link').inputValue()).split('#')[1];
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain(key);
  expect(api.requestLog.length).toBeGreaterThan(0);
  expect(JSON.stringify(api.requestLog)).not.toContain(key);
});

const SPY = () => {
  const w = window as unknown as { __vt: number };
  w.__vt = 0;
  const orig = document.startViewTransition?.bind(document);
  if (orig) document.startViewTransition = ((arg: Parameters<typeof orig>[0]) => { w.__vt++; return orig(arg); }) as typeof orig;
};

test('shared layout transition: preview moves via the View Transitions API with a shared name', async ({ page }) => {
  await page.addInitScript(SPY);
  await MockApi.install(page);
  await page.goto('/');
  await page.setInputFiles('input[type=file]', { name: 'id.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await makeRawJpeg(page, 600, 400)) });
  const name = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).viewTransitionName);
  expect(await name('.preview-panel .doc-frame')).toBe('doc-preview');
  await page.getByLabel('For', { exact: true }).fill('Priya');
  await page.getByLabel('Purpose', { exact: true }).fill('Hotel');
  await page.locator('button.progress-btn').click();
  await expect(page.getByLabel('Share link')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => (window as unknown as { __vt: number }).__vt)).toBe(1);
  expect(await name('.ready__side .doc-frame')).toBe('doc-preview');
});

test.describe('phone (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('link on its own row; Copy link and amber Share side by side; no horizontal scroll', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: () => Promise.resolve() }));
    await MockApi.install(page);
    await create(page);
    const input = (await page.getByLabel('Share link').boundingBox())!;
    const copy = (await page.locator('.copy-btn').boundingBox())!;
    const share = page.getByRole('button', { name: 'Share', exact: true });
    const shareBox = (await share.boundingBox())!;
    await expect(page.locator('.copy-btn')).toHaveAccessibleName('Copy link');
    expect(copy.y).toBeGreaterThan(input.y + input.height - 1);
    expect(Math.abs(copy.y - shareBox.y)).toBeLessThan(2);
    expect(input.width).toBeGreaterThan(340);
    expect(await share.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(245, 166, 35)');
    // Checked immediately, while the stamp may still be animating from 1.5x, and after it settles.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('stamp is at rest immediately, no animations run, no view transition', async ({ page }) => {
    await page.addInitScript(SPY);
    await MockApi.install(page);
    await create(page);
    const stamp = page.locator('.stamp');
    expect(await stamp.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __vt: number }).__vt)).toBe(0);
  });
});
