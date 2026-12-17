import { buildExifSegment, findMetadata, insertAfterSoi, orientationLayout, readOrientation, stripMetadata } from './jpeg';

export const MAX_LONG_SIDE = 2000;
export const JPEG_QUALITY = 0.85;

export type ImageKind = 'jpeg' | 'png';

/** Detects type from magic bytes rather than trusting the file's MIME type. */
export function sniffImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return 'png';
  return null;
}

/** Output size: long side capped at MAX_LONG_SIDE, never upscaled. */
export function fitWithin(width: number, height: number, maxLongSide = MAX_LONG_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxLongSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), type, quality));
}

let autoOrientationProbe: Promise<boolean> | null = null;

/**
 * Does this browser already apply EXIF orientation when decoding? Decodes a 2x1 JPEG tagged
 * orientation 6 (rotate 90°): if it comes back 1x2, the browser rotated it. Cached.
 */
export function browserAppliesExifOrientation(): Promise<boolean> {
  autoOrientationProbe ??= (async () => {
    try {
      const c = document.createElement('canvas');
      c.width = 2;
      c.height = 1;
      c.getContext('2d')!.fillRect(0, 0, 2, 1);
      const raw = new Uint8Array(await (await canvasToBlob(c, 'image/jpeg')).arrayBuffer());
      const tagged = insertAfterSoi(raw, buildExifSegment(6));
      const bmp = await createImageBitmap(new Blob([tagged as BlobPart], { type: 'image/jpeg' }), { imageOrientation: 'from-image' });
      const applied = bmp.width === 1 && bmp.height === 2;
      bmp.close();
      return applied;
    } catch {
      return true; // createImageBitmap orientation support is universal in current browsers
    }
  })();
  return autoOrientationProbe;
}

export interface LoadedImage {
  bitmap: ImageBitmap;
  /** Orientation still to apply manually (1 when the browser already applied it). */
  pendingOrientation: number;
  /** Upright dimensions. */
  width: number;
  height: number;
}

export async function loadImage(file: File): Promise<LoadedImage> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImageKind(bytes);
  if (!kind) throw new Error('Please choose a JPEG or PNG image.');
  const orientation = kind === 'jpeg' ? readOrientation(bytes) : 1;
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: `image/${kind}` }), {
    imageOrientation: 'from-image',
  });
  const pending = orientation !== 1 && !(await browserAppliesExifOrientation()) ? orientation : 1;
  const swap = pending >= 5;
  return {
    bitmap,
    pendingOrientation: pending,
    width: swap ? bitmap.height : bitmap.width,
    height: swap ? bitmap.width : bitmap.height,
  };
}

/** Draws the upright, downscaled image and the repeated diagonal watermark. */
export function renderWatermarked(canvas: HTMLCanvasElement, img: LoadedImage, text: string): void {
  const { width, height } = fitWithin(img.width, img.height);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ffffff'; // PNG transparency would otherwise turn black in JPEG
  ctx.fillRect(0, 0, width, height);

  const swap = img.pendingOrientation >= 5;
  const rawW = swap ? height : width;
  const rawH = swap ? width : height;
  ctx.setTransform(...orientationLayout(img.pendingOrientation, rawW, rawH).matrix);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img.bitmap, 0, 0, rawW, rawH);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  drawWatermark(ctx, width, height, text);
}

function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, text: string): void {
  const diagonal = Math.hypot(width, height);
  const fontSize = Math.max(14, Math.round(diagonal / 40));
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(1, fontSize / 12);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';

  const stepY = fontSize * 3.2;
  const textWidth = ctx.measureText(text).width + fontSize * 3;
  for (let y = -diagonal / 2, row = 0; y <= diagonal / 2; y += stepY, row++) {
    const offset = (row % 2) * (textWidth / 2); // stagger rows
    for (let x = -diagonal / 2 - offset; x <= diagonal / 2 + textWidth; x += textWidth) {
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

/**
 * Exports the canvas as JPEG and guarantees no metadata leaves the device. Canvas encoders
 * write a fresh file without the source's EXIF; this check enforces that rather than trusting it.
 */
export async function exportJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  let bytes: Uint8Array = new Uint8Array(await (await canvasToBlob(canvas, "image/jpeg", JPEG_QUALITY)).arrayBuffer());
  if (findMetadata(bytes).length > 0) bytes = stripMetadata(bytes);
  if (findMetadata(bytes).length > 0) throw new Error('Could not remove image metadata.');
  return bytes;
}
