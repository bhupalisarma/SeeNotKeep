import type { Page } from '@playwright/test';

/** Encodes a JPEG in the page: top half red, bottom half blue (raw, unrotated pixels). */
export async function makeRawJpeg(page: Page, width: number, height: number): Promise<Uint8Array> {
  const b64 = await page.evaluate(async ([w, h]) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d')!;
    x.fillStyle = '#ff0000';
    x.fillRect(0, 0, w, h / 2);
    x.fillStyle = '#0000ff';
    x.fillRect(0, h / 2, w, h / 2);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (const v of bytes) s += String.fromCharCode(v);
    return btoa(s);
  }, [width, height] as const);
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export interface Probe {
  width: number;
  height: number;
  top: string;
  bottom: string;
  left: string;
  right: string;
}

/** Decodes JPEG bytes in the page (without applying any orientation) and samples edge colours. */
export async function probeJpeg(page: Page, jpeg: Uint8Array): Promise<Probe> {
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const x = c.getContext('2d')!;
    x.drawImage(bmp, 0, 0);
    const px = (fx: number, fy: number) => {
      const d = x.getImageData(Math.floor(bmp.width * fx), Math.floor(bmp.height * fy), 1, 1).data;
      if (d[0] > 150 && d[2] < 100) return 'red';
      if (d[2] > 150 && d[0] < 100) return 'blue';
      return `rgb(${d[0]},${d[1]},${d[2]})`;
    };
    return { width: bmp.width, height: bmp.height, top: px(0.5, 0.04), bottom: px(0.5, 0.96), left: px(0.04, 0.5), right: px(0.96, 0.5) };
  }, Buffer.from(jpeg).toString('base64'));
}

/** Decrypts what the mock server stored, using the key from the share link's fragment. */
export async function decryptUpload(link: string, iv: string, blob: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', Buffer.from(link.split('#')[1], 'base64url'), 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(iv, 'base64') }, key, blob as BufferSource));
}

/**
 * Makes the page behave like a browser that ignores EXIF orientation: APP1 Exif is removed from
 * JPEGs before decoding. (imageOrientation: 'none' cannot be used; Chromium still rotates.)
 */
export async function simulateBrowserIgnoringExif(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const orig = window.createImageBitmap.bind(window);
    window.createImageBitmap = (async (src: ImageBitmapSource, opts?: ImageBitmapOptions) => {
      if (src instanceof Blob && src.type === 'image/jpeg') {
        const b = new Uint8Array(await src.arrayBuffer());
        const parts: Uint8Array[] = [b.subarray(0, 2)];
        let p = 2;
        while (p < b.length && b[p] === 0xff && b[p + 1] !== 0xda) {
          const len = (b[p + 2] << 8) | b[p + 3];
          const isExif = b[p + 1] === 0xe1 && String.fromCharCode(...b.subarray(p + 4, p + 8)) === 'Exif';
          if (!isExif) parts.push(b.subarray(p, p + 2 + len));
          p += 2 + len;
        }
        parts.push(b.subarray(p));
        src = new Blob(parts as BlobPart[], { type: 'image/jpeg' });
      }
      return orig(src, opts);
    }) as typeof window.createImageBitmap;
  });
}

export async function fillCreateForm(page: Page, jpeg: Uint8Array): Promise<string> {
  await page.setInputFiles('input[type=file]', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg) });
  await page.getByLabel('For', { exact: true }).fill('Ravi Kumar');
  await page.getByLabel('Purpose', { exact: true }).fill('Rental agreement');
  await page.getByRole('button', { name: 'Create link' }).click();
  return page.getByLabel('Share link').inputValue({ timeout: 15_000 });
}
