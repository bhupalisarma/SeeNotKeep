import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SCENES, settle } from './scenes';

/** Starts collecting layout-shift entries not caused by recent user input (the CLS definition). */
async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number; __shifts: string[] };
    w.__cls = 0;
    w.__shifts = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: Array<{ node?: Node }> }>) {
        if (e.hadRecentInput) continue;
        w.__cls += e.value;
        w.__shifts.push(`${e.value.toFixed(4)} @${Math.round(e.startTime)}ms fonts=${document.fonts.status} ` + (e.sources ?? []).map((s) => {
          const n = s.node as Element | undefined;
          const r = s as unknown as { previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly };
          return `[${n?.className || n?.nodeName || '?'} "${(n?.textContent ?? '').slice(0, 30)}" y ${Math.round(r.previousRect.y)}→${Math.round(r.currentRect.y)} h ${Math.round(r.previousRect.height)}→${Math.round(r.currentRect.height)}]`;
        }).join(' '));
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}
const cls = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __cls: number; __shifts: string[] };
  return { __cls: w.__cls, __shifts: w.__shifts };
});

for (const scene of SCENES) {
  test(`no layout shift: ${scene.name}`, async ({ page }) => {
    await watchShifts(page);
    await scene.open(page);
    await settle(page);
    await page.waitForTimeout(1200); // let countdowns tick
    const { __cls, __shifts } = await cls(page);
    expect(__cls, __shifts.join('\n')).toBeLessThan(0.01);
  });
}

test('live watermark: fast typing redraws the preview once per pause, not per keystroke', async ({ page }) => {
  await SCENES.find((s) => s.name === 'create: chosen + custom access')!.open(page);
  await settle(page);
  await page.evaluate(() => {
    const w = window as unknown as { __draws: number };
    w.__draws = 0;
    const orig = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: Parameters<typeof orig>) {
      w.__draws++;
      return orig.apply(this, args);
    } as typeof orig;
  });
  const field = page.getByLabel('For', { exact: true });
  await field.fill('');
  await field.pressSequentially('Somebody With A Long Name', { delay: 20 }); // 25 keystrokes, < 120ms apart
  await page.waitForTimeout(400);
  const draws = await page.evaluate(() => (window as unknown as { __draws: number }).__draws);
  expect(draws).toBeGreaterThan(0);
  expect(draws).toBeLessThanOrEqual(2);
});

test('countdowns update text only (no layout shift across ticks on My links)', async ({ page }) => {
  await watchShifts(page);
  await SCENES.find((s) => s.name === 'my links: rows + open log')!.open(page);
  await settle(page);
  const before = (await cls(page)).__cls;
  await page.waitForTimeout(2500);
  expect((await cls(page)).__cls - before).toBe(0);
});

test('fonts: five same-origin preloads, each font downloaded once, nothing from Google', async ({ page }) => {
  const fontRequests: string[] = [];
  page.on('request', (r) => { if (/\.woff2$/.test(r.url()) || /fonts\.(googleapis|gstatic)\.com/.test(r.url())) fontRequests.push(r.url()); });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const preloads = await page.locator('link[rel=preload][as=font]').evaluateAll((els) =>
    els.map((e) => ({ href: (e as HTMLLinkElement).href, cors: e.getAttribute('crossorigin') })));
  expect(preloads).toHaveLength(5);
  for (const p of preloads) {
    expect(new URL(p.href).origin).toBe(new URL(page.url()).origin);
    expect(p.cors).toBe(''); // anonymous, matching the font fetch so the preload is reused
  }
  expect(fontRequests.every((u) => new URL(u).origin === new URL(page.url()).origin)).toBe(true);
  expect(new Set(fontRequests).size).toBe(fontRequests.length); // no double downloads
});
