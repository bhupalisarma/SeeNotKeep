import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { accessSummary, presetSettings, PRESETS } from '../src/lib/presets';
import { makeRawJpeg } from './helpers';
import { MockApi } from './mockApi';

const FOR = (page: Page) => page.getByLabel('For', { exact: true });
const PURPOSE = (page: Page) => page.getByLabel('Purpose', { exact: true });
const CREATE = (page: Page) => page.locator('button.progress-btn');

async function chooseFile(page: Page, width = 600, height = 400) {
  const jpeg = await makeRawJpeg(page, width, height);
  await page.setInputFiles('input[type=file]', { name: 'aadhaar-front.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg) });
  await expect(page.getByTestId('file-row')).toBeVisible();
}

test('empty state: heading, drop zone, disabled button with caption', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('New link', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Share a view,\s*not a copy\./);
  await expect(page.getByTestId('dropzone')).toContainText('Drop your ID here');
  await expect(page.getByText('Stays on this device until encrypted')).toBeVisible();
  await expect(CREATE(page)).toBeDisabled();
  await expect(page.getByText('Choose a document to continue')).toBeVisible();
  await expect(page.getByText(/location data removed/i)).toHaveCount(0);
});

test('presets: pills use aria-pressed and the summary comes from the real preset logic', async ({ page }) => {
  await page.goto('/');
  const summary = page.getByTestId('access-summary');
  for (const p of PRESETS) {
    await page.getByRole('button', { name: p.label, exact: true }).click();
    await expect(page.getByRole('button', { name: p.label, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(summary).toHaveText(accessSummary(presetSettings(p, new Date())));
  }
  await expect(page.getByRole('button', { name: 'Landlord', exact: true })).toHaveAttribute('aria-pressed', 'false');

  // Custom reveals the existing date and view-limit inputs inline.
  await page.getByRole('button', { name: 'Custom', exact: true }).click();
  await expect(page.getByLabel('Expires on')).toBeVisible();
  await page.getByLabel('No view limit').uncheck();
  await page.getByLabel('View limit', { exact: true }).fill('2');
  const d = new Date(Date.now() + 10 * 86_400_000);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await page.getByLabel('Expires on').fill(ymd);
  await expect(summary).toHaveText(/^EXPIRES \d{2} [A-Z]{3} \d{4} · 2 VIEWS$/);
});

test('choosing a document shows the file row, preview and watermark line', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page);
  const row = page.getByTestId('file-row');
  await expect(row).toContainText('aadhaar-front.jpg');
  await expect(row).toContainText(/\d+ KB · JPEG · Location data will be removed/i);
  await expect(page.getByText(/location data removed/i)).toHaveCount(0);
  await expect(page.getByText('Preview', { exact: true })).toBeVisible();
  await expect(page.getByText('What they will see')).toBeVisible();
  await expect(CREATE(page)).toBeEnabled();
  await expect(page.getByText('Only the encrypted copy leaves this device.')).toBeVisible();
});

test('live watermark reflow: preview follows typing without layout shift', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page);
  const preview = page.getByTestId('watermark-preview');
  const before = await preview.boundingBox();
  const frontPixels = () => preview.locator('canvas.is-front').evaluate((c: HTMLCanvasElement) => c.toDataURL().length);
  const initial = await frontPixels();

  await FOR(page).fill('Priya Sharma');
  await PURPOSE(page).fill('Hotel check-in');
  await expect(page.getByTestId('watermark-line')).toContainText(/For Priya Sharma · Hotel check-in · \d{2}-[A-Z][a-z]{2}-\d{4}/);
  await expect.poll(frontPixels).not.toBe(initial); // the visible canvas was redrawn with the new text
  expect(await preview.boundingBox()).toEqual(before);
});

test('button to progress: labels step through the real steps in order', async ({ page }) => {
  const api = await MockApi.install(page);
  api.uploadDelayMs = 800;
  await page.goto('/');
  await chooseFile(page);
  await FOR(page).fill('Ravi');
  await PURPOSE(page).fill('Rental');

  // Record every label change and whether "Location data removed" is on the page at that moment.
  await page.evaluate(() => {
    const w = window as unknown as { __log: Array<{ label: string; removed: boolean; busy: string | null }> };
    w.__log = [];
    const btn = document.querySelector('button.progress-btn')!;
    const snap = () => w.__log.push({
      label: btn.textContent!.trim(),
      removed: /location data removed/i.test(document.body.innerText),
      busy: btn.getAttribute('aria-busy'),
    });
    new MutationObserver(snap).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const size = async () => { const b = (await CREATE(page).boundingBox())!; return { w: b.width, h: b.height }; };
  const before = await size();
  await CREATE(page).click();
  await expect(CREATE(page)).toHaveText('Uploading…');
  expect(await size()).toEqual(before); // keeps its size
  await expect(CREATE(page)).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByLabel('Share link')).toBeVisible({ timeout: 15_000 });

  const log = await page.evaluate(() => (window as unknown as { __log: Array<{ label: string; removed: boolean; busy: string | null }> }).__log);
  const labels = log.map((l) => l.label).filter((l, i, a) => l !== a[i - 1] && l !== 'Create link');
  expect(labels).toEqual(['Removing metadata…', 'Encrypting…', 'Uploading…']);
  // "Location data removed" never appears while metadata is still being removed.
  expect(log.filter((l) => l.label === 'Removing metadata…').every((l) => !l.removed)).toBe(true);
  expect(log.some((l) => l.label === 'Encrypting…' && l.removed)).toBe(true);
});

test('progress returns to the normal button with the error message on failure', async ({ page }) => {
  const api = await MockApi.install(page);
  api.failUploadWith = 500;
  await page.goto('/');
  await chooseFile(page);
  await FOR(page).fill('Ravi');
  await PURPOSE(page).fill('Rental');
  await CREATE(page).click();
  await expect(page.getByRole('alert')).toHaveText('Request failed.');
  await expect(CREATE(page)).toHaveText('Create link');
  await expect(CREATE(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByText(/location data removed/i)).toHaveCount(0);
});

test('drop zone: drag-over turns amber and dropping a file loads it', async ({ page }) => {
  await page.goto('/');
  const zone = page.getByTestId('dropzone');
  const jpeg = Buffer.from(await makeRawJpeg(page, 300, 200)).toString('base64');
  const dt = await page.evaluateHandle((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const t = new DataTransfer();
    t.items.add(new File([bytes], 'dropped.jpg', { type: 'image/jpeg' }));
    return t;
  }, jpeg);
  await zone.dispatchEvent('dragenter', { dataTransfer: dt });
  await expect(zone).toHaveClass(/is-over/);
  await expect.poll(() => zone.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(245, 166, 35)');
  await zone.dispatchEvent('drop', { dataTransfer: dt });
  await expect(page.getByTestId('file-row')).toContainText('dropped.jpg');
});

test('drop zone opens the file picker from the keyboard (Enter and Space)', async ({ page }) => {
  await page.goto('/');
  // Count picker openings (input.click()) instead of waiting on the native chooser, which is
  // unreliable under parallel headless load.
  await page.evaluate(() => {
    const w = window as unknown as { __pickerOpens: number };
    w.__pickerOpens = 0;
    HTMLInputElement.prototype.click = function () { if (this.type === 'file') w.__pickerOpens++; };
  });
  const zone = page.getByTestId('dropzone');
  await zone.press('Enter');
  await zone.press('Space');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pickerOpens: number }).__pickerOpens)).toBe(2);
});

test('rejects non-image files with the existing message', async ({ page }) => {
  await page.goto('/');
  await page.setInputFiles('input[type=file]', { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await expect(page.getByRole('alert')).toHaveText('Please choose a JPEG or PNG image.');
});

test.describe('phone (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('order is heading, drop zone, fields, button; phone copy; no horizontal scroll', async ({ page }) => {
    await page.goto('/');
    const dz = page.getByTestId('dropzone');
    await expect(dz.getByText('Choose your ID', { exact: true })).toBeVisible();
    await expect(dz.getByText('Photo or file · JPEG or PNG', { exact: true })).toBeVisible();
    await expect(dz.getByText('Drop your ID here', { exact: true })).toBeHidden();
    await expect(dz).not.toContainText('5 MB');
    const y = async (l: ReturnType<Page['locator']>) => (await l.boundingBox())!.y;
    const h1 = await y(page.getByRole('heading', { level: 1 }));
    const zone = await y(page.getByTestId('dropzone'));
    const field = await y(FOR(page));
    const button = await y(CREATE(page));
    expect(h1 < zone && zone < field && field < button).toBe(true);
    expect((await CREATE(page).boundingBox())!.width).toBeGreaterThan(330); // full width
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await chooseFile(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('preview frames swap with no animation', async ({ page }) => {
    await page.goto('/');
    await chooseFile(page);
    await FOR(page).fill('Asha');
    await expect(page.getByTestId('watermark-line')).toContainText('For Asha');
    await page.waitForTimeout(200);
    const running = await page.getByTestId('watermark-preview').evaluate((el) => el.getAnimations({ subtree: true }).length);
    expect(running).toBe(0);
  });
});

test('missing For/Purpose shows a validation message matching the labels', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page);
  await CREATE(page).click();
  await expect(page.getByRole('alert')).toHaveText('Fill in who it’s for and the purpose.');
  await expect(CREATE(page)).toHaveText('Create link');
});

test('429 on create shows "Too many attempts" instead of the server text', async ({ page }) => {
  const api = await MockApi.install(page);
  api.failUploadWith = 429;
  await page.goto('/');
  await chooseFile(page);
  await FOR(page).fill('Ravi');
  await PURPOSE(page).fill('Rental');
  await CREATE(page).click();
  await expect(page.getByRole('alert')).toHaveText('Too many attempts. Wait a minute and try again.');
  await expect(CREATE(page)).toHaveText('Create link');
});
