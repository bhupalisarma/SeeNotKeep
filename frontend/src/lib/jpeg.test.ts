import { describe, expect, it } from 'vitest';
import { buildExifSegment, findMetadata, insertAfterSoi, orientationLayout, parseSegments, readOrientation, stripMetadata } from './jpeg';
import { fitWithin, sniffImageKind } from './image';

/** Structurally valid JPEG skeleton: SOI, APP0 JFIF, DQT, SOF0, SOS + entropy data, EOI. */
function baseJpeg(): Uint8Array {
  const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload];
  return new Uint8Array([
    0xff, 0xd8,
    ...seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xdb, [0, ...new Array(64).fill(1)]),
    ...seg(0xc0, [8, 0, 1, 0, 2, 1, 1, 0x11, 0]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
    0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, // entropy data with stuffing and a restart marker
    0xff, 0xd9,
  ]);
}

function withComment(jpeg: Uint8Array, text: string): Uint8Array {
  const body = new TextEncoder().encode(text);
  const seg = new Uint8Array([0xff, 0xfe, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]);
  return insertAfterSoi(jpeg, seg);
}

describe('EXIF orientation', () => {
  it('reads orientation in both byte orders', () => {
    for (const le of [true, false]) {
      for (let o = 1; o <= 8; o++) {
        expect(readOrientation(insertAfterSoi(baseJpeg(), buildExifSegment(o, { littleEndian: le, withGps: true })))).toBe(o);
      }
    }
  });

  it('defaults to 1 when absent or malformed', () => {
    expect(readOrientation(baseJpeg())).toBe(1);
    expect(readOrientation(new Uint8Array([1, 2, 3]))).toBe(1);
    expect(readOrientation(insertAfterSoi(baseJpeg(), buildExifSegment(42)))).toBe(1);
  });

  /** Applies the canvas matrix to a raw-image corner. */
  const map = (m: number[], x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  it('maps every orientation so the raw image lands exactly inside the upright canvas', () => {
    const w = 400, h = 300;
    for (let o = 1; o <= 8; o++) {
      const { width, height, matrix } = orientationLayout(o, w, h);
      expect([width, height]).toEqual(o >= 5 ? [h, w] : [w, h]);
      const corners = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => map(matrix, x, y));
      const xs = corners.map((c) => c[0]).sort((a, b) => a - b);
      const ys = corners.map((c) => c[1]).sort((a, b) => a - b);
      expect([xs[0], xs[3], ys[0], ys[3]]).toEqual([0, width, 0, height]);
    }
  });

  it('rotates orientation 6 (phone held upright) 90° clockwise', () => {
    // Raw top-left must end up at the top-right of the upright image.
    const { width, matrix } = orientationLayout(6, 400, 300);
    expect(map(matrix, 0, 0)).toEqual([width, 0]);
  });
});

describe('metadata stripping', () => {
  it('detects EXIF (with GPS), XMP and comments', () => {
    const xmp = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<x/>');
    const xmpSeg = new Uint8Array([0xff, 0xe1, (xmp.length + 2) >> 8, (xmp.length + 2) & 0xff, ...xmp]);
    let jpeg = insertAfterSoi(baseJpeg(), buildExifSegment(6, { withGps: true }));
    jpeg = insertAfterSoi(jpeg, xmpSeg);
    jpeg = withComment(jpeg, 'shot at 12.97N 77.59E');
    expect(findMetadata(jpeg).sort()).toEqual(['COMMENT', 'EXIF', 'XMP']);
  });

  it('removes all metadata and leaves image data byte-identical', () => {
    const clean = baseJpeg();
    const dirty = withComment(insertAfterSoi(clean, buildExifSegment(6, { withGps: true })), 'GPS 12.97N');
    const stripped = stripMetadata(dirty);
    expect(findMetadata(stripped)).toEqual([]);
    expect(stripped).toEqual(clean);
    expect(readOrientation(stripped)).toBe(1);
  });

  it('finds metadata placed between progressive scans', () => {
    const clean = baseJpeg();
    const eoi = clean.length - 2;
    const exif = buildExifSegment(1, { withGps: true });
    const sos = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0x77];
    const tricky = new Uint8Array([...clean.subarray(0, eoi), ...exif, ...sos, 0xff, 0xd9]);
    expect(findMetadata(tricky)).toEqual(['EXIF']);
    expect(findMetadata(stripMetadata(tricky))).toEqual([]);
  });

  it('walks segments to EOI and rejects non-JPEG input', () => {
    const segs = parseSegments(baseJpeg());
    expect(segs.at(-1)!.marker).toBe(0xd9);
    expect(() => parseSegments(new Uint8Array([0x89, 0x50]))).toThrow();
  });
});

describe('image helpers', () => {
  it('sniffs JPEG and PNG by magic bytes', () => {
    expect(sniffImageKind(baseJpeg())).toBe('jpeg');
    expect(sniffImageKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffImageKind(new TextEncoder().encode('GIF89a'))).toBeNull();
  });

  it('caps the long side at 2000 px without upscaling', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1500, height: 2000 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
