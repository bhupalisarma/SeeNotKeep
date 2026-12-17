import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';
import { SCENES, settle } from './scenes';

interface Stop { tag: string; type: string; name: string; ring: boolean; visible: boolean }

/** Tabs through the page (up to `max` stops) and describes each focused element. */
async function tabStops(page: Page, max = 40): Promise<Stop[]> {
  const stops: Stop[] = [];
  // Start from the top of the document, whatever was last clicked: blur() alone keeps Chrome's
  // sequential-focus starting point at the old element, so focus a temporary anchor at the top.
  await page.evaluate(() => {
    const a = document.createElement('span');
    a.tabIndex = -1;
    a.id = '__tab-anchor';
    document.body.prepend(a);
    a.focus();
  });
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (i === 0) await page.evaluate(() => document.getElementById('__tab-anchor')?.remove());
    const s = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      if (el.dataset.tabSeen) return 'wrapped'; // back at a stop already visited
      el.dataset.tabSeen = '1';
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? (el as HTMLInputElement).value ?? '').trim().slice(0, 40);
      return {
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') ?? '',
        name,
        ring: cs.outlineStyle === 'solid' && parseFloat(cs.outlineWidth) >= 2 && cs.outlineColor === 'rgb(245, 166, 35)',
        visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden',
      };
    });
    if (!s || s === 'wrapped') break;
    stops.push(s);
  }
  await page.evaluate(() => document.querySelectorAll('[data-tab-seen]').forEach((el) => el.removeAttribute('data-tab-seen')));
  return stops;
}

for (const scene of SCENES) {
  test(`every tab stop shows the amber focus ring: ${scene.name}`, async ({ page }) => {
    await scene.open(page);
    await settle(page);
    const stops = await tabStops(page);
    expect(stops.length).toBeGreaterThan(0);
    const bad = stops.filter((s) => !s.ring || !s.visible);
    expect(bad, JSON.stringify(bad, null, 1)).toEqual([]);
  });
}

test('collapsed access-log content and the hidden file inputs are never tab stops', async ({ page }) => {
  await SCENES.find((s) => s.name === 'my links: rows + open log')!.open(page);
  await page.getByRole('button', { name: /^Log/ }).first().click(); // close it again
  await settle(page);
  const stops = await tabStops(page);
  expect(stops.some((s) => s.tag === 'input')).toBe(false); // no file input, no log content
  expect(stops.filter((s) => /^Log/.test(s.name))).toHaveLength(2); // Active + Revoked rows have logs; Not found has none
  await MockApi.install(page);
  await page.goto('/');
  expect((await tabStops(page)).some((s) => s.type === 'file')).toBe(false);
});

test('keyboard only: create, copy, open, close, then revoke', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const api = await MockApi.install(page);
  await page.goto('/');
  const jpeg = Buffer.from(await makeRawJpeg(page, 600, 400));

  // Drop zone → picker via Enter.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  let guard = 0;
  while (!(await page.getByTestId('dropzone').evaluate((el) => el === document.activeElement)) && guard++ < 10) await page.keyboard.press('Tab');
  page.once('filechooser', (fc) => void fc.setFiles({ name: 'id.jpg', mimeType: 'image/jpeg', buffer: jpeg }));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('file-row')).toBeVisible();

  // Fields and pills, by Tab and typing only.
  await page.getByLabel('For', { exact: true }).focus();
  await page.keyboard.type('Keyboard User');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Rental');
  await page.keyboard.press('Tab'); // Landlord pill
  await page.keyboard.press('Tab'); // Airbnb pill
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Airbnb', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Create link' }).focus();
  await page.keyboard.press('Enter');

  // Link ready: Copy with Enter.
  const linkField = page.getByLabel('Share link');
  await expect(linkField).toBeVisible({ timeout: 15_000 });
  await page.locator('.copy-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.copy-btn')).toHaveAccessibleName('Copied');
  const link = await linkField.inputValue();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  // Viewer: open with Enter, close from the header with Enter.
  await page.goto(link);
  await page.getByRole('button', { name: 'View document' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.viewer__doc img')).toBeVisible();
  await page.locator('header').getByRole('button', { name: 'Close document' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'View document' })).toBeVisible();

  // My links: open the log with Enter, revoke by holding Space.
  await page.goto('/links');
  const row = page.getByTestId('link-card');
  await expect(row.getByTestId('row-status')).toHaveText('Active');
  await row.getByRole('button', { name: /^Log/ }).focus();
  await page.keyboard.press('Enter');
  await expect(row.getByTestId('log-entry')).toHaveCount(1);
  await row.getByTestId('hold-revoke').focus();
  await page.keyboard.down('Space');
  await page.waitForTimeout(1450);
  await page.keyboard.up('Space');
  await expect(row.getByTestId('row-status')).toHaveText('Revoked');
  expect([...api.shares.values()][0].status).toBe('REVOKED');
});

test('focus is not lost while creating: the busy button keeps focus', async ({ page }) => {
  const api = await MockApi.install(page);
  api.uploadDelayMs = 600;
  await page.goto('/');
  await page.setInputFiles('input[type=file]', { name: 'id.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await makeRawJpeg(page, 300, 200)) });
  await page.getByLabel('For', { exact: true }).fill('A');
  await page.getByLabel('Purpose', { exact: true }).fill('B');
  const btn = page.locator('button.progress-btn');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveText('Uploading…');
  await expect(btn).toBeFocused();
});
