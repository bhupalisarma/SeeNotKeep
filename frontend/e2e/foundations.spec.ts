import { expect, test } from '@playwright/test';
import { MockApi } from './mockApi';

const AMBER = 'rgb(245, 166, 35)';

test('fonts are self-hosted WOFF2 and load under the production CSP', async ({ page }) => {
  const fontRequests: string[] = [];
  const cspErrors: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'font' || /fonts\.(googleapis|gstatic)\.com/.test(r.url())) fontRequests.push(r.url()); });
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) cspErrors.push(m.text()); });
  await MockApi.install(page);
  await page.goto('/');

  const loaded = await page.evaluate(async () => {
    await document.fonts.load('600 16px "Space Grotesk"');
    await document.fonts.load('500 12px "IBM Plex Mono"');
    await document.fonts.ready;
    return {
      grotesk: document.fonts.check('600 16px "Space Grotesk"'),
      plex: document.fonts.check('500 12px "IBM Plex Mono"'),
      bodyFont: getComputedStyle(document.body).fontFamily,
    };
  });
  expect(loaded.grotesk).toBe(true);
  expect(loaded.plex).toBe(true);
  expect(loaded.bodyFont).toContain('Space Grotesk');

  expect(fontRequests.length).toBeGreaterThan(0);
  for (const url of fontRequests) {
    expect(new URL(url).origin).toBe('http://localhost:4173');
    expect(url).toMatch(/\.woff2$/);
  }
  expect(cspErrors).toEqual([]);
});

test('header nav: active tab and pill glide', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const create = nav.getByRole('link', { name: 'Create' });
  const links = nav.getByRole('link', { name: 'My links' });
  await expect(create).toHaveAttribute('aria-current', 'page');
  await expect(nav.locator('.seg')).toHaveAttribute('data-active', '0');

  await links.click();
  await expect(page).toHaveURL(/\/links$/);
  await expect(links).toHaveAttribute('aria-current', 'page');
  await expect(create).not.toHaveAttribute('aria-current', 'page');
  await expect(nav.locator('.seg')).toHaveAttribute('data-active', '1');
  // The pill moves with transform only.
  await expect.poll(() => nav.locator('.seg__pill').evaluate((el) => getComputedStyle(el).transform)).not.toBe('none');
});

test('header nav: keyboard order and amber focus ring', async ({ page }) => {
  await page.goto('/');
  const create = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Create' });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'SeeNotKeep' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(create).toBeFocused();
  const outline = await create.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, offset: s.outlineOffset };
  });
  expect(outline).toEqual({ style: 'solid', width: '2px', color: AMBER, offset: '2px' });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/links$/);
});

test('recipient pages show the logo and "Encrypted document", with no nav', async ({ page }) => {
  await MockApi.install(page);
  await page.goto('/s/00000000-0000-4000-8000-0000000000aa#' + 'A'.repeat(43));
  const header = page.locator('header');
  await expect(header.getByRole('link', { name: 'SeeNotKeep' })).toBeVisible();
  await expect(header.getByText('Encrypted document')).toBeVisible();
  await expect(header.getByRole('navigation')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(header.getByText('Encrypted', { exact: true })).toBeVisible();
  await expect(header.getByText('Encrypted document')).toBeHidden();
});

test('icons are lucide outlines with stroke width 1.5 and hidden from assistive tech', async ({ page }) => {
  await MockApi.install(page);
  for (const path of ['/', '/s/00000000-0000-4000-8000-0000000000aa#' + 'A'.repeat(43)]) {
    await page.goto(path);
    const icons = page.locator('svg.lucide');
    expect(await icons.count()).toBeGreaterThan(0);
    for (const icon of await icons.all()) {
      await expect(icon).toHaveAttribute('stroke-width', '1.5');
      await expect(icon).toHaveAttribute('fill', 'none');
      await expect(icon).toHaveAttribute('aria-hidden', 'true');
    }
  }
});

test('dark theme tokens are applied', async ({ page }) => {
  await page.goto('/');
  const colors = await page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    text: getComputedStyle(document.body).color,
    scheme: getComputedStyle(document.documentElement).colorScheme,
  }));
  expect(colors).toEqual({ bg: 'rgb(19, 19, 19)', text: 'rgb(237, 236, 231)', scheme: 'dark' });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the nav pill changes instantly with no transition', async ({ page }) => {
    await page.goto('/');
    const pill = page.locator('.seg__pill');
    expect(await pill.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0s/);
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'My links' }).click();
    expect(await pill.evaluate((el) => el.getAnimations().length)).toBe(0);
  });
});

test.describe('page overflow clipping (390×844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('main uses overflow-x: clip: no scroll container, focus rings at the edges are not cut', async ({ page }) => {
    await page.goto('/');
    const main = page.locator('main.page');
    const style = await main.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { x: cs.overflowX, y: cs.overflowY };
    });
    expect(style).toEqual({ x: 'clip', y: 'visible' }); // 'hidden' would force y to 'auto' (a scroll container)

    // Not a scroll container: programmatic horizontal scrolling has no effect.
    expect(await main.evaluate((el) => { el.scrollLeft = 50; return el.scrollLeft; })).toBe(0);

    // Full-width fields sit at the content edges; their 2px ring + 2px offset must stay inside main's box.
    const input = page.getByLabel('For', { exact: true });
    await page.keyboard.press('Tab');
    await input.focus();
    await expect(input).toBeFocused();
    const ring = await input.evaluate((el) => {
      const cs = getComputedStyle(el);
      const grow = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
      const r = el.getBoundingClientRect();
      const m = el.closest('main')!.getBoundingClientRect();
      return { style: cs.outlineStyle, left: r.left - grow, right: r.right + grow, mLeft: m.left, mRight: m.right };
    });
    expect(ring.style).not.toBe('none');
    expect(ring.left).toBeGreaterThanOrEqual(ring.mLeft);
    expect(ring.right).toBeLessThanOrEqual(ring.mRight);
  });
});
