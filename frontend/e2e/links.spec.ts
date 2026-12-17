import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { fillCreateForm, makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';

const STORAGE_KEY = 'seenotkeep.links';
const HOLD_MS = 1200;

const stored = (id: string, extra: Record<string, unknown> = {}) => ({
  id, manageToken: 'tok-' + id, recipient: 'Recipient ' + id.slice(-2), purpose: 'Purpose',
  expiresAt: new Date(Date.now() + 3 * 86_400_000 + 3_600_000).toISOString(), maxViews: 3,
  createdAt: new Date().toISOString(), ...extra,
});
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function setStorage(page: Page, links: unknown[]) {
  await page.goto('/links');
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(links)] as const);
  await page.reload();
}

function seedActive(api: MockApi, id: string, extra: Record<string, unknown> = {}) {
  api.seed(id, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', fields: { maxViews: '3' }, ...extra });
}

/** Holds the pointer on the button for `ms`, then releases. */
async function hold(page: Page, button: Locator, ms: number) {
  const b = (await button.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('lists a created link: status, live short countdown, views, and the access log', async ({ page }) => {
  const api = await MockApi.install(page);
  await page.goto('/');
  const link = await fillCreateForm(page, await makeRawJpeg(page, 300, 200));
  await page.goto(link);
  await page.getByRole('button', { name: 'View document' }).click();
  await expect(page.locator('.viewer img')).toBeVisible();

  await page.goto('/links');
  await expect(page.getByTestId('links-count')).toHaveText('1 link on this device');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('My links');
  const row = page.getByTestId('link-card');
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Ravi Kumar')).toBeVisible();
  await expect(row.getByText('Rental agreement')).toBeVisible();
  await expect(row.getByTestId('row-status')).toHaveText('Active');
  await expect(row.getByTestId('row-left')).toHaveText(/^36[45]D \d{1,2}H$/); // Landlord: 1 year
  await expect(row.getByTestId('row-views')).toHaveText('1 / NO LIMIT');

  const toggle = row.getByRole('button', { name: /^Log/ });
  const region = row.getByRole('region', { name: 'Access log for Ravi Kumar', includeHidden: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(region).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const entry = row.getByTestId('log-entry');
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText(/\d{2} [A-Z]{3} \d{4} \d{2}:\d{2}/);
  await expect(entry).toContainText('Viewed');
  await expect(entry).toContainText('203.0.113.7');
  await expect(entry).toContainText(/Chrome · (Linux|Windows|macOS)/); // headless Chromium's UA, summarised
  expect(await row.locator('.log-toggle__chev').evaluate((el) => getComputedStyle(el).transform)).not.toBe('none');
  await toggle.click();
  await expect(region).toBeHidden();
  expect(api.manageCalls).toBeGreaterThan(0);
});

test('blocked log entries are shown in the danger colour', async ({ page }) => {
  const api = await MockApi.install(page);
  const id = ID(7);
  seedActive(api, id, {
    logs: [{ viewedAt: new Date().toISOString(), ip: '198.51.100.4', userAgent: 'curl/8.5.0', result: 'LIMIT_REACHED' }],
  });
  await setStorage(page, [stored(id)]);
  const row = page.getByTestId('link-card');
  await row.getByRole('button', { name: /^Log/ }).click();
  const blocked = row.locator('.log-entry__blocked');
  await expect(blocked).toHaveText('Blocked · limit reached');
  expect(await blocked.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(240, 138, 141)');
  await expect(row.getByTestId('log-entry')).toContainText('curl/8.5.0');
});

test('hold to revoke: a click or early release does nothing; a full hold revokes with the seal morph', async ({ page }) => {
  const api = await MockApi.install(page);
  const id = ID(1);
  seedActive(api, id);
  await setStorage(page, [stored(id, { recipient: 'Asha' })]);
  const row = page.getByTestId('link-card');
  const btn = row.getByRole('button', { name: 'Hold to revoke the link for Asha' });
  await expect(btn).toBeVisible();
  const hint = await btn.getAttribute('aria-describedby');
  await expect(page.locator(`[id="${hint}"]`)).toContainText('Press and hold');

  await btn.click();
  await hold(page, btn, 500);
  await page.waitForTimeout(HOLD_MS);
  expect(api.shares.get(id)!.status).toBe('ACTIVE');
  await expect(row.getByTestId('row-status')).toHaveText('Active');
  expect(await btn.locator('.hold-btn__fill').evaluate((el) => getComputedStyle(el).transform)).toMatch(/matrix\(0, 0, 0, 1, 0, 0\)|none/);

  await hold(page, btn, HOLD_MS + 250);
  await expect(row.getByTestId('row-status')).toHaveText('Revoked');
  await expect(row.getByTestId('row-status')).toHaveClass(/status--danger/);
  await expect(row.getByTestId('row-left')).toHaveText('—');
  await expect(row.getByTestId('hold-revoke')).toHaveCount(0);
  expect(api.shares.get(id)!.status).toBe('REVOKED');
});

test('hold to revoke works from the keyboard (hold Enter), and releasing early cancels', async ({ page }) => {
  const api = await MockApi.install(page);
  const id = ID(2);
  seedActive(api, id);
  await setStorage(page, [stored(id, { recipient: 'Kiran' })]);
  const btn = page.getByRole('button', { name: 'Hold to revoke the link for Kiran' });
  await btn.focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(400);
  await page.keyboard.up('Enter');
  await page.waitForTimeout(HOLD_MS);
  expect(api.shares.get(id)!.status).toBe('ACTIVE');

  await page.keyboard.down('Space');
  await page.waitForTimeout(HOLD_MS + 250);
  await page.keyboard.up('Space');
  await expect(page.getByTestId('row-status')).toHaveText('Revoked');
});

test('rolling numbers: the views count rolls when it changes after a refresh', async ({ page }) => {
  const api = await MockApi.install(page);
  const id = ID(3);
  seedActive(api, id);
  await setStorage(page, [stored(id)]);
  const used = page.getByTestId('views-used');
  await expect(used).toHaveText('0');
  await expect(used).not.toHaveClass(/is-rolling/); // first value: no motion

  api.shares.get(id)!.viewCount = 2;
  // Revoke triggers a quiet refresh that brings the new count.
  await hold(page, page.getByTestId('hold-revoke'), HOLD_MS + 250);
  await expect(used).toHaveText('2');
  await expect(used).toHaveClass(/is-rolling/);
});

test('skeleton handoff: stored details show at once, placeholders hold the cells, no layout shift', async ({ page }) => {
  const api = await MockApi.install(page);
  const id = ID(4);
  seedActive(api, id);
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(`https://api.test/api/shares/${id}`, async (route) => { await gate; await api.handle(route); });
  await setStorage(page, [stored(id, { recipient: 'Meera' })]);
  const row = page.getByTestId('link-card');
  await expect(row.getByText('Meera')).toBeVisible();
  await expect(row.locator('.skel')).toHaveCount(3);
  const h1 = (await row.boundingBox())!.height;
  release();
  await expect(row.getByTestId('row-status')).toHaveText('Active');
  await expect(row.locator('.skel')).toHaveCount(0);
  expect((await row.boundingBox())!.height).toBe(h1);
});

test('backup downloads stored links without any decryption key', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/');
  const link = await fillCreateForm(page, await makeRawJpeg(page, 300, 200));
  const key = link.split('#')[1];
  await page.locator('header').getByRole('link', { name: 'My links' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Back up' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^seenotkeep-links-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await readFile((await download.path())!, 'utf8');
  const data = JSON.parse(text);
  expect(data).toHaveLength(1);
  expect(Object.keys(data[0]).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'manageToken', 'maxViews', 'purpose', 'recipient']);
  expect(text).not.toContain(key);
});

test('restore merges, dedupes by id and shows a dismissible summary line', async ({ page }) => {
  const api = await MockApi.install(page);
  const a = ID(10);
  const b = ID(11);
  for (const id of [a, b]) seedActive(api, id);
  await setStorage(page, [stored(a)]);
  await expect(page.getByTestId('link-card')).toHaveCount(1);

  const backup = JSON.stringify([stored(a), stored(b), stored(b), { id: 'broken' }]);
  await page.getByTestId('restore-input').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  const line = page.getByRole('status').filter({ hasText: 'RESTORED' });
  await expect(line).toHaveText('RESTORED 1 · ALREADY HERE 2 · SKIPPED 1 INVALID');
  await expect(page.getByTestId('link-card')).toHaveCount(2);
  await expect(page.getByTestId('links-count')).toHaveText('2 links on this device');
  await line.getByRole('button', { name: 'Dismiss' }).click();
  await expect(line).toHaveCount(0);

  const ids = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).map((l: { id: string }) => l.id), STORAGE_KEY);
  expect(ids.sort()).toEqual([a, b]);
});

test('restore rejects a file that is not a backup', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/links');
  await page.getByTestId('restore-input').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByRole('alert')).toContainText('not a SeeNotKeep backup');
  await expect(page.getByTestId('link-card')).toHaveCount(0);
});

test('not found: Remove takes it off the device and the rows below spring up', async ({ page }) => {
  const api = await MockApi.install(page);
  const gone = ID(20);
  const kept = ID(21);
  seedActive(api, kept);
  await setStorage(page, [stored(gone, { recipient: 'Gone' }), stored(kept, { recipient: 'Kept' })]);
  const rows = page.getByTestId('link-card');
  await expect(rows.first().getByTestId('row-status')).toHaveText('Not found');
  await expect(rows.first().getByText('no longer has this link')).toBeVisible();
  await expect(rows.first().getByTestId('hold-revoke')).toHaveCount(0);

  page.once('dialog', (d) => d.accept());
  await rows.first().getByRole('button', { name: 'Remove' }).click();
  await expect(rows).toHaveCount(1);
  // Layout Spring: the remaining row starts offset and animates back to its place.
  const transition = await rows.first().evaluate((el) => (el as HTMLElement).style.transition);
  expect(transition).toMatch(/transform 220ms/);
  await expect.poll(() => rows.first().evaluate((el) => (el as HTMLElement).style.transform)).toBe('');
});

test('removing the last link shows the empty state', async ({ page }) => {
  await MockApi.install(page);
  await setStorage(page, [stored(ID(30))]);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('links-count')).toHaveText('0 links on this device');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('No links on this device yet');
  await expect(page.getByRole('button', { name: 'Back up' })).toBeDisabled();
});

test('an unreachable server shows the error with Retry and keeps stored details', async ({ page }) => {
  let fail = true;
  const api = new MockApi();
  const id = ID(40);
  seedActive(api, id);
  await page.route('https://api.test/**', (r) => (fail ? r.abort() : api.handle(r)));
  await setStorage(page, [stored(id, { recipient: 'Offline Person' })]);
  const row = page.getByTestId('link-card');
  await expect(row.getByText('Offline Person')).toBeVisible();
  await expect(row.getByText('Could not reach the server')).toBeVisible();
  await expect(row.getByTestId('row-status')).toHaveText('Unknown');
  fail = false;
  await row.getByRole('button', { name: 'Retry' }).click();
  await expect(row.getByTestId('row-status')).toHaveText('Active');
});

test('fetches statuses at most 4 at a time', async ({ page }) => {
  const api = new MockApi();
  const ids = Array.from({ length: 9 }, (_, i) => ID(50 + i));
  ids.forEach((id) => seedActive(api, id));
  let inFlight = 0;
  let peak = 0;
  await page.route('https://api.test/**', async (route) => {
    const manage = route.request().url().includes('/api/shares/');
    if (manage) { inFlight++; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, 150)); }
    await api.handle(route);
    if (manage) inFlight--;
  });
  await setStorage(page, ids.map((id) => stored(id)));
  await expect(page.getByTestId('row-status')).toHaveText(Array(9).fill('Active'));
  expect(peak).toBeLessThanOrEqual(4);
  expect(peak).toBeGreaterThan(1);
});

test('footer note about share links', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/links');
  await expect(page.getByText('Share links aren’t stored here — they contain the key. Keep the message you sent.')).toBeVisible();
});

test('empty state: icon, copy and actions', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/links');
  await expect(page.getByTestId('links-count')).toHaveText('0 links on this device');
  await expect(page.getByText('Links you create here appear in this list. Made them in another browser? Restore them from your backup file.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create a link' })).toHaveAttribute('href', '/');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null),
    page.getByRole('button', { name: 'Restore from backup' }).click(),
  ]);
  expect(chooser).not.toBeNull();
});

test('404: grey stamp, copy and an ArrowRight icon link to Create', async ({ page }) => {
  await page.goto('/nope/nothing');
  await expect(page.locator('.stamp')).toHaveText('404 · No record');
  await expect(page.locator('.stamp')).toHaveClass(/stamp--muted/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('There’s no page here.');
  await expect(page.getByText('If someone sent you a link, check that you copied all of it, including everything after the # sign.')).toBeVisible();
  const link = page.getByRole('link', { name: 'Go to Create' });
  await expect(link).toHaveAttribute('href', '/');
  await expect(link.locator('svg.lucide-arrow-right')).toHaveCount(1);
  await expect(link).not.toContainText('→');
  await link.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Share a view/);
});

test.describe('phone (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('header buttons split the width; row shows status/left·views on top and two equal buttons', async ({ page }) => {
    const api = await MockApi.install(page);
    const id = ID(60);
    seedActive(api, id);
    await setStorage(page, [stored(id, { recipient: 'Phone Person' })]);
    const [backup, restore] = [page.getByRole('button', { name: 'Back up' }), page.getByRole('button', { name: 'Restore' })];
    const [bb, rb] = [(await backup.boundingBox())!, (await restore.boundingBox())!];
    expect(Math.abs(bb.width - rb.width)).toBeLessThan(2);
    expect(Math.abs(bb.y - rb.y)).toBeLessThan(2);
    expect(bb.y).toBeGreaterThan((await page.getByRole('heading', { level: 1 }).boundingBox())!.y);

    const row = page.getByTestId('link-card');
    await expect(row.getByTestId('row-status')).toHaveText('Active');
    const status = (await row.getByTestId('row-status').boundingBox())!;
    const views = (await row.getByTestId('row-views').boundingBox())!;
    const who = (await row.getByText('Phone Person').boundingBox())!;
    expect(Math.abs(status.y - views.y)).toBeLessThan(6);
    expect(who.y).toBeGreaterThan(status.y);

    const log = row.getByRole('button', { name: /Access log/ });
    const holdBtn = row.getByTestId('hold-revoke');
    const [lb, hb] = [(await log.boundingBox())!, (await holdBtn.boundingBox())!];
    expect(Math.abs(lb.width - hb.width)).toBeLessThan(2);
    expect(Math.abs(lb.y - hb.y)).toBeLessThan(2);
    expect(lb.height).toBeGreaterThanOrEqual(44);
    expect(lb.y).toBeGreaterThan(who.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await log.click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('hold keeps its 1200ms timing with an instant fill; no animations anywhere', async ({ page }) => {
    const api = await MockApi.install(page);
    const id = ID(70);
    seedActive(api, id);
    await setStorage(page, [stored(id, { recipient: 'Calm' })]);
    const btn = page.getByTestId('hold-revoke');
    const b = (await btn.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(100);
    // Fill jumps straight to full (no transition) ...
    expect(await btn.locator('.hold-btn__fill').evaluate((el) => getComputedStyle(el).transform)).toBe('matrix(1, 0, 0, 1, 0, 0)');
    await page.waitForTimeout(600);
    expect(api.shares.get(id)!.status).toBe('ACTIVE'); // ... but the hold time is unchanged
    await page.waitForTimeout(HOLD_MS);
    await page.mouse.up();
    await expect(page.getByTestId('row-status')).toHaveText('Revoked');
    await page.getByRole('button', { name: /^Log/ }).click();
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });
});
