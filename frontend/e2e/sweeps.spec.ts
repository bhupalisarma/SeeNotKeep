import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { SCENES, settle } from './scenes';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe('axe (WCAG 2.2 AA)', () => {
  for (const scene of SCENES) {
    test(scene.name, async ({ page }) => {
      await scene.open(page);
      await settle(page);
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      const summary = violations.map((v) => `${v.id}: ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).join('\n  ')}`);
      expect(summary, summary.join('\n')).toEqual([]);
    });
  }
});

test.describe('phone 390×844: no horizontal scroll', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const scene of SCENES) {
    test(scene.name, async ({ page }) => {
      await scene.open(page);
      // Checked straight away (entry animations may be running) and after everything settles.
      const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(await fits()).toBe(true);
      await settle(page);
      expect(await fits()).toBe(true);
    });
  }
});

test.describe('reduced motion: nothing animates', () => {
  test.use({ reducedMotion: 'reduce' });
  for (const scene of SCENES) {
    test(scene.name, async ({ page }) => {
      await scene.open(page);
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
      // Transitions are disabled too (resting style = final state).
      const moving = await page.evaluate(() =>
        [...document.querySelectorAll('*')].filter((el) => {
          const cs = getComputedStyle(el);
          return cs.transitionDuration.split(',').some((d) => parseFloat(d) > 0) || cs.animationName !== 'none';
        }).length);
      expect(moving).toBe(0);
    });
  }
});

test('axe: restore error line', async ({ page }) => {
  await SCENES.find((s) => s.name === 'my links: empty')!.open(page);
  await page.getByTestId('restore-input').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
  await expect(page.getByRole('alert')).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});
