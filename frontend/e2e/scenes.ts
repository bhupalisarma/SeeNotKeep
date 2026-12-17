import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { fillCreateForm, makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';
import type { Status } from './mockApi';

/** Every page and state of the app, reachable with the mock API, for the cross-cutting sweeps. */
export interface Scene {
  name: string;
  open: (page: Page) => Promise<void>;
}

const ID = '00000000-0000-4000-8000-0000000000cc';
const KEY = 'A'.repeat(43);
const STORAGE_KEY = 'seenotkeep.links';

async function chosen(page: Page) {
  await MockApi.install(page);
  await page.goto('/');
  const jpeg = await makeRawJpeg(page, 600, 400);
  await page.setInputFiles('input[type=file]', { name: 'id.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg) });
  await page.getByLabel('For', { exact: true }).fill('Priya Sharma');
  await page.getByLabel('Purpose', { exact: true }).fill('Hotel check-in');
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await page.getByLabel('No view limit').uncheck();
  await expect(page.getByTestId('watermark-line')).toContainText('Priya Sharma');
}

async function unavailable(page: Page, status: Status) {
  const api = await MockApi.install(page);
  api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', status, expiresAt: new Date(Date.now() - 86_400_000).toISOString() });
  await page.goto(`/s/${ID}#${KEY}`);
  await expect(page.locator('.viewer--unavailable')).toBeVisible();
}

async function linksWithRows(page: Page) {
  const api = await MockApi.install(page);
  const ids = ['01', '02', '03'].map((n) => `00000000-0000-4000-8000-0000000000${n}`);
  api.seed(ids[0], {
    blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', fields: { maxViews: '3' }, viewCount: 1,
    logs: [
      { viewedAt: new Date().toISOString(), ip: '203.0.113.7', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', result: 'OK' },
      { viewedAt: new Date().toISOString(), ip: '198.51.100.4', userAgent: 'curl/8.5.0', result: 'LIMIT_REACHED' },
    ],
  });
  api.seed(ids[1], { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA', status: 'REVOKED' });
  const stored = ids.map((id, i) => ({
    id, manageToken: 'tok-' + id, recipient: ['Priya Sharma', 'A very long recipient name that should wrap nicely', 'Gone'][i],
    purpose: 'Hotel check-in', expiresAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), maxViews: i === 1 ? null : 3,
    createdAt: new Date().toISOString(),
  }));
  await page.goto('/links');
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(stored)] as const);
  await page.reload();
  await expect(page.getByTestId('row-status')).toHaveText(['Active', 'Revoked', 'Not found']);
  await page.getByRole('button', { name: /^(Log|Access log)/ }).first().click();
}

export const SCENES: Scene[] = [
  { name: 'create: empty', open: async (page) => { await MockApi.install(page); await page.goto('/'); } },
  { name: 'create: chosen + custom access', open: chosen },
  {
    name: 'create: error',
    open: async (page) => {
      await chosen(page);
      await page.getByLabel('Purpose', { exact: true }).fill('');
      await page.locator('button.progress-btn').click();
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'link ready',
    open: async (page) => {
      await MockApi.install(page);
      await page.goto('/');
      await fillCreateForm(page, await makeRawJpeg(page, 600, 400));
    },
  },
  {
    name: 'viewer: before opening',
    open: async (page) => {
      const api = await MockApi.install(page);
      api.seed(ID, { blob: new Uint8Array([1]), iv: 'AAAAAAAAAAAAAAAA' });
      await page.goto(`/s/${ID}#${KEY}`);
      await expect(page.getByRole('button', { name: 'View document' })).toBeVisible();
    },
  },
  {
    name: 'viewer: document open',
    open: async (page) => {
      await MockApi.install(page);
      await page.goto('/');
      const link = await fillCreateForm(page, await makeRawJpeg(page, 600, 400));
      await page.goto(link);
      await page.getByRole('button', { name: 'View document' }).click();
      await expect(page.locator('.viewer__doc img')).toBeVisible();
    },
  },
  { name: 'viewer: expired', open: (page) => unavailable(page, 'EXPIRED') },
  { name: 'viewer: revoked', open: (page) => unavailable(page, 'REVOKED') },
  { name: 'viewer: limit reached', open: (page) => unavailable(page, 'LIMIT_REACHED') },
  {
    name: 'viewer: not found',
    open: async (page) => { await MockApi.install(page); await page.goto(`/s/${ID}#${KEY}`); await expect(page.locator('.viewer--unavailable')).toBeVisible(); },
  },
  {
    name: 'viewer: bad key',
    open: async (page) => { await MockApi.install(page); await page.goto(`/s/${ID}#short`); await expect(page.locator('.viewer--unavailable')).toBeVisible(); },
  },
  {
    name: 'viewer: connection problem',
    open: async (page) => {
      await page.route('https://api.test/**', (r) => r.abort());
      await page.goto(`/s/${ID}#${KEY}`);
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    },
  },
  {
    name: 'viewer: too many attempts',
    open: async (page) => {
      const api = await MockApi.install(page);
      api.failStatusWith = 429;
      api.retryAfter = '20';
      await page.goto(`/s/${ID}#${KEY}`);
      await expect(page.getByText('Wait 20 seconds and try again.')).toBeVisible();
    },
  },
  { name: 'my links: rows + open log', open: linksWithRows },
  {
    name: 'my links: restore notice',
    open: async (page) => {
      await linksWithRows(page);
      const extra = {
        id: '00000000-0000-4000-8000-000000000009', manageToken: 'tok-9', recipient: 'Restored person', purpose: 'Visa',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(), maxViews: 1, createdAt: new Date().toISOString(),
      };
      await page.getByTestId('restore-input').setInputFiles({
        name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([extra, { id: 'broken' }])),
      });
      await expect(page.getByText('RESTORED 1 · SKIPPED 1 INVALID')).toBeVisible();
    },
  },
  { name: 'my links: empty', open: async (page) => { await MockApi.install(page); await page.goto('/links'); } },
  { name: '404', open: async (page) => { await page.goto('/no/such/page'); await expect(page.locator('.stamp')).toBeVisible(); } },
];

/** Resolves once no animation is running (all have finished or none exist). */
export async function settle(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  await page.waitForTimeout(250); // trailing CSS transitions (e.g. 200ms expansion)
}
