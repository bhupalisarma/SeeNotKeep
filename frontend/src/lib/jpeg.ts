/**
 * Minimal JPEG segment walker. Used to read EXIF orientation from the input and to prove
 * (and enforce) that the exported JPEG carries no metadata such as EXIF/GPS, XMP or comments.
 */

export interface Segment {
  marker: number; // second byte of the marker, e.g. 0xE1 for APP1
  start: number; // offset of the 0xFF byte
  end: number; // offset just past the segment (and past entropy-coded data for SOS)
}

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const COM = 0xfe;

function isStandalone(m: number): boolean {
  return m === 0x01 || (m >= 0xd0 && m <= 0xd7);
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === SOI;
}

/** Throws on malformed structure. Walks every segment, including markers between progressive scans. */
export function parseSegments(bytes: Uint8Array): Segment[] {
  if (!isJpeg(bytes)) throw new Error('Not a JPEG');
  const segments: Segment[] = [];
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) throw new Error(`Expected marker at ${pos}`);
    while (bytes[pos + 1] === 0xff) pos++; // fill bytes
    const marker = bytes[pos + 1];
    if (marker === undefined) throw new Error('Truncated JPEG');
    if (marker === EOI) {
      segments.push({ marker, start: pos, end: pos + 2 });
      return segments;
    }
    if (isStandalone(marker)) {
      segments.push({ marker, start: pos, end: pos + 2 });
      pos += 2;
      continue;
    }
    if (pos + 3 >= bytes.length) throw new Error('Truncated JPEG');
    const length = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (length < 2) throw new Error('Bad segment length');
    let end = pos + 2 + length;
    if (end > bytes.length) throw new Error('Truncated JPEG');
    if (marker === SOS) {
      // Skip entropy-coded data: stop at 0xFF followed by a real marker (not stuffing or RSTn).
      while (end < bytes.length) {
        if (bytes[end] === 0xff) {
          const next = bytes[end + 1];
          if (next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        }
        end++;
      }
    }
    segments.push({ marker, start: pos, end });
    pos = end;
  }
  return segments; // no EOI; tolerated
}

function startsWithAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

export type MetadataKind = 'EXIF' | 'XMP' | 'ICC' | 'COMMENT' | 'APP';

function classify(bytes: Uint8Array, s: Segment): MetadataKind | null {
  const payload = s.start + 4;
  if (s.marker === COM) return 'COMMENT';
  if (s.marker === 0xe1) {
    if (startsWithAscii(bytes, payload, 'Exif\0')) return 'EXIF';
    if (startsWithAscii(bytes, payload, 'http://ns.adobe.com/')) return 'XMP';
    return 'APP';
  }
  if (s.marker === 0xe2 && startsWithAscii(bytes, payload, 'ICC_PROFILE')) return 'ICC';
  // APP0 (JFIF) and APP14 (Adobe colour transform) carry no personal data.
  if (s.marker >= 0xe2 && s.marker <= 0xef && s.marker !== 0xee) return 'APP';
  return null;
}

/** Lists metadata segments present (EXIF includes GPS, camera, timestamps). */
export function findMetadata(bytes: Uint8Array): MetadataKind[] {
  return parseSegments(bytes)
    .map((s) => classify(bytes, s))
    .filter((k): k is MetadataKind => k !== null);
}

/** Returns a copy without EXIF/XMP/ICC/comment/other APPn segments. Image data is untouched. */
export function stripMetadata(bytes: Uint8Array): Uint8Array {
  const kept = parseSegments(bytes).filter((s) => classify(bytes, s) === null);
  const size = 2 + kept.reduce((n, s) => n + (s.end - s.start), 0);
  const out = new Uint8Array(size);
  out[0] = 0xff;
  out[1] = SOI;
  let o = 2;
  for (const s of kept) {
    out.set(bytes.subarray(s.start, s.end), o);
    o += s.end - s.start;
  }
  return out;
}

/** EXIF orientation (1..8) from the first APP1 Exif segment; 1 when absent or unreadable. */
export function readOrientation(bytes: Uint8Array): number {
  let segments: Segment[];
  try {
    segments = parseSegments(bytes);
  } catch {
    return 1;
  }
  for (const s of segments) {
    if (s.marker !== 0xe1 || !startsWithAscii(bytes, s.start + 4, 'Exif\0\0')) continue;
    const tiff = s.start + 10;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (tiff + 8 > s.end) return 1;
    const order = view.getUint16(tiff);
    if (order !== 0x4949 && order !== 0x4d4d) return 1;
    const le = order === 0x4949;
    if (view.getUint16(tiff + 2, le) !== 0x002a) return 1;
    const ifd = tiff + view.getUint32(tiff + 4, le);
    if (ifd + 2 > s.end) return 1;
    const count = view.getUint16(ifd, le);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > s.end) return 1;
      if (view.getUint16(entry, le) === 0x0112) {
        const value = view.getUint16(entry + 8, le);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
    return 1;
  }
  return 1;
}

export interface OrientedLayout {
  width: number; // output (display) width
  height: number;
  /** Canvas transform; then draw the raw image at (0,0) with size srcWidth x srcHeight. */
  matrix: [number, number, number, number, number, number];
}

/**
 * Maps EXIF orientation to a canvas transform. w/h are the raw (stored, unrotated) drawn size.
 * Orientations 5-8 swap width and height.
 */
export function orientationLayout(orientation: number, w: number, h: number): OrientedLayout {
  switch (orientation) {
    case 2: return { width: w, height: h, matrix: [-1, 0, 0, 1, w, 0] };
    case 3: return { width: w, height: h, matrix: [-1, 0, 0, -1, w, h] };
    case 4: return { width: w, height: h, matrix: [1, 0, 0, -1, 0, h] };
    case 5: return { width: h, height: w, matrix: [0, 1, 1, 0, 0, 0] };
    case 6: return { width: h, height: w, matrix: [0, 1, -1, 0, h, 0] };
    case 7: return { width: h, height: w, matrix: [0, -1, -1, 0, h, w] };
    case 8: return { width: h, height: w, matrix: [0, -1, 1, 0, 0, w] };
    default: return { width: w, height: h, matrix: [1, 0, 0, 1, 0, 0] };
  }
}

/** Builds an APP1 Exif segment holding an orientation tag (and optionally a dummy GPS IFD). */
export function buildExifSegment(orientation: number, opts: { littleEndian?: boolean; withGps?: boolean } = {}): Uint8Array {
  const le = opts.littleEndian ?? false;
  const entries = opts.withGps ? 2 : 1;
  // TIFF header (8) + IFD0 (2 + 12*n + 4) + optional GPS IFD (2 + 12 + 4)
  const ifd0Size = 2 + 12 * entries + 4;
  const gpsSize = opts.withGps ? 2 + 12 + 4 : 0;
  const tiff = new Uint8Array(8 + ifd0Size + gpsSize);
  const v = new DataView(tiff.buffer);
  v.setUint16(0, le ? 0x4949 : 0x4d4d);
  v.setUint16(2, 0x002a, le);
  v.setUint32(4, 8, le);
  v.setUint16(8, entries, le);
  // Orientation: tag 0x0112, SHORT, count 1
  v.setUint16(10, 0x0112, le); v.setUint16(12, 3, le); v.setUint32(14, 1, le); v.setUint16(18, orientation, le);
  if (opts.withGps) {
    const gpsOffset = 8 + ifd0Size;
    v.setUint16(22, 0x8825, le); v.setUint16(24, 4, le); v.setUint32(26, 1, le); v.setUint32(30, gpsOffset, le);
    // GPS IFD with one GPSLatitudeRef = 'N' (ASCII, count 2)
    v.setUint16(gpsOffset, 1, le);
    v.setUint16(gpsOffset + 2, 0x0001, le); v.setUint16(gpsOffset + 4, 2, le); v.setUint32(gpsOffset + 6, 2, le);
    tiff[gpsOffset + 10] = 'N'.charCodeAt(0);
  }
  const header = new TextEncoder().encode('Exif\0\0');
  const length = 2 + header.length + tiff.length;
  const seg = new Uint8Array(2 + length);
  seg[0] = 0xff; seg[1] = 0xe1; seg[2] = length >> 8; seg[3] = length & 0xff;
  seg.set(header, 4);
  seg.set(tiff, 4 + header.length);
  return seg;
}

/** Inserts a segment right after SOI. */
export function insertAfterSoi(jpeg: Uint8Array, segment: Uint8Array): Uint8Array {
  const out = new Uint8Array(jpeg.length + segment.length);
  out.set(jpeg.subarray(0, 2), 0);
  out.set(segment, 2);
  out.set(jpeg.subarray(2), 2 + segment.length);
  return out;
}
