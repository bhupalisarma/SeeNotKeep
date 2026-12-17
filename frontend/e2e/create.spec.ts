import { expect, test } from '@playwright/test';
import { buildExifSegment, findMetadata, insertAfterSoi, parseSegments, readOrientation } from '../src/lib/jpeg';
import { decryptUpload, fillCreateForm, makeRawJpeg, probeJpeg, simulateBrowserIgnoringExif } from './helpers';
import type { Probe } from './helpers';
import { MockApi } from './mockApi';

// Raw image: top half red. Where the red half must end up once drawn upright.
const CASES: Array<{ orientation: number; label: string; upright: (p: Probe) => boolean }> = [
  { orientation: 1, label: 'none', upright: (p) => p.top === 'red' && p.bottom === 'blue' && p.width > p.height },
  { orientation: 6, label: 'phone upright, 90° CW', upright: (p) => p.right === 'red' && p.left === 'blue' && p.height > p.width },
  { orientation: 3, label: '180°', upright: (p) => p.bottom === 'red' && p.top === 'blue' && p.width > p.height },
  { orientation: 8, label: '90° CCW', upright: (p) => p.left === 'red' && p.right === 'blue' && p.height > p.width },
];

for (const path of ['browser applies EXIF', 'browser ignores EXIF'] as const) {
  test.describe(`create page: ${path}`, () => {
    for (const c of CASES) {
      test(`orientation ${c.orientation} (${c.label}) is upright and upload has no metadata`, async ({ page }) => {
        if (path === 'browser ignores EXIF') await simulateBrowserIgnoringExif(page);
        const api = await MockApi.install(page);
        await page.goto('/');

        const input = insertAfterSoi(await makeRawJpeg(page, 3000, 2000), buildExifSegment(c.orientation, { withGps: true, littleEndian: true }));
        expect(findMetadata(input)).toContain('EXIF');

        const link = await fillCreateForm(page, input);
        const [share] = [...api.shares.values()];
        expect(Object.keys(share.fields).sort()).toEqual(['expiresAt', 'iv', 'purpose', 'recipient']);

        const jpeg = await decryptUpload(link, share.iv, share.blob);
        expect(findMetadata(jpeg)).toEqual([]);
        // Text search over every non-image-data segment. (Compressed scan data is excluded: it is
        // random-looking and can contain "GPS" by chance.)
        const headers = parseSegments(jpeg)
          .filter((seg) => seg.marker !== 0xda)
          .map((seg) => Buffer.from(jpeg.subarray(seg.start, seg.end)).toString('latin1'))
          .join('');
        expect(headers).not.toMatch(/Exif|GPS|xmp|ICC_PROFILE/);
        expect(parseSegments(jpeg).map((seg) => seg.marker).filter((m) => m >= 0xe1 && m <= 0xef)).toEqual([]);
        expect(readOrientation(jpeg)).toBe(1);

        const probe = await probeJpeg(page, jpeg);
        expect(Math.max(probe.width, probe.height)).toBe(2000);
        expect(c.upright(probe), JSON.stringify(probe)).toBe(true);
      });
    }
  });
}

test('the simulated EXIF-ignoring browser really does not rotate', async ({ page }) => {
  await simulateBrowserIgnoringExif(page);
  await page.goto('/');
  const tagged = insertAfterSoi(await makeRawJpeg(page, 30, 10), buildExifSegment(6));
  expect(await probeJpeg(page, tagged)).toMatchObject({ width: 30, height: 10 });
});

test('the decryption key never reaches the server', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url() + ' ' + (r.postData() ?? '') + JSON.stringify(r.headers())));
  await MockApi.install(page);
  await page.goto('/');
  const link = await fillCreateForm(page, await makeRawJpeg(page, 400, 300));
  const key = link.split('#')[1];
  expect(key).toHaveLength(43);
  for (const r of requests) expect(r).not.toContain(key);
});
