import { afterEach, describe, expect, it, vi } from 'vitest';
import { getShareStatus, openShare } from './api';
import { encrypt, exportKey, generateKey } from './crypto';
import { bytesToBase64 } from './encoding';
import { decryptShare, DecryptError } from './viewer';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0xff, 0xd9]);

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('decryptShare', () => {
  it('decrypts what the create page encrypted', async () => {
    const key = await generateKey();
    const { iv, ciphertext } = await encrypt(key, JPEG);
    const blob = await decryptShare(await exportKey(key), bytesToBase64(iv), bytesToBase64(ciphertext));
    expect(blob.type).toBe('image/jpeg');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(JPEG);
  });

  it('fails cleanly with the wrong key or a non-image payload', async () => {
    const key = await generateKey();
    const { iv, ciphertext } = await encrypt(key, JPEG);
    const wrong = await exportKey(await generateKey());
    await expect(decryptShare(wrong, bytesToBase64(iv), bytesToBase64(ciphertext))).rejects.toBeInstanceOf(DecryptError);

    const notImage = await encrypt(key, new TextEncoder().encode('hello'));
    await expect(decryptShare(await exportKey(key), bytesToBase64(notImage.iv), bytesToBase64(notImage.ciphertext)))
      .rejects.toThrow('not a valid image');
  });
});

describe('status and open API', () => {
  it('reads ACTIVE and terminal statuses, including 404 NOT_FOUND', async () => {
    mockFetch(200, { status: 'ACTIVE', expiresAt: '2027-01-01T00:00:00Z' });
    expect(await getShareStatus('id')).toEqual({ status: 'ACTIVE', expiresAt: '2027-01-01T00:00:00Z' });
    mockFetch(200, { status: 'REVOKED', expiresAt: '2027-01-01T00:00:00Z' });
    expect((await getShareStatus('id')).status).toBe('REVOKED');
    mockFetch(404, { status: 'NOT_FOUND', expiresAt: null });
    expect(await getShareStatus('id')).toEqual({ status: 'NOT_FOUND', expiresAt: null });
  });

  it('opens with POST and maps 410/404 to a status', async () => {
    const fn = mockFetch(200, { iv: 'aXY=', blob: 'YmxvYg==' });
    expect(await openShare('abc')).toEqual({ ok: true, iv: 'aXY=', blob: 'YmxvYg==' });
    expect(fn).toHaveBeenCalledWith(expect.stringContaining('/api/s/abc/open'), expect.objectContaining({ method: 'POST' }));

    for (const status of ['EXPIRED', 'REVOKED', 'LIMIT_REACHED'] as const) {
      mockFetch(410, { status });
      expect(await openShare('abc')).toEqual({ ok: false, status });
    }
    mockFetch(404, { status: 'NOT_FOUND' });
    expect(await openShare('abc')).toEqual({ ok: false, status: 'NOT_FOUND' });
  });

  it('turns rate limits and network failures into readable errors', async () => {
    mockFetch(429, { error: 'RATE_LIMITED', message: 'Too many requests. Try again in 20 s.' });
    await expect(openShare('abc')).rejects.toMatchObject({
      status: 429, code: 'RATE_LIMITED', retryAfterSeconds: null, message: 'Too many attempts. Wait a minute and try again.',
    });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(getShareStatus('abc')).rejects.toMatchObject({ code: 'NETWORK' });
  });
});

describe('manage API', () => {
  it('sends the manage token header and maps 404 to null/false', async () => {
    const { getShareDetails, revokeShare } = await import('./api');
    const fn = mockFetch(200, { id: 'abc', status: 'ACTIVE', logs: [] });
    expect(await getShareDetails('abc', 'tok')).toMatchObject({ id: 'abc', status: 'ACTIVE' });
    expect(fn).toHaveBeenCalledWith(expect.stringContaining('/api/shares/abc'),
      expect.objectContaining({ headers: { 'X-Manage-Token': 'tok' } }));

    mockFetch(404, { error: 'NOT_FOUND', message: 'Share not found' });
    expect(await getShareDetails('abc', 'wrong')).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })));
    expect(await revokeShare('abc', 'tok')).toBe(true);
    mockFetch(404, { error: 'NOT_FOUND', message: 'Share not found' });
    expect(await revokeShare('abc', 'wrong')).toBe(false);
  });
});

describe('unavailable states', () => {
  it('fills the expiry date when known and falls back otherwise', async () => {
    const { unavailableContent } = await import('./viewer');
    const known = unavailableContent({ kind: 'EXPIRED', expiresAt: new Date(2026, 11, 19, 12).toISOString() });
    expect(known.body).toBe('The sender set it to stop working on 19 Dec 2026. Ask them for a new link if you still need the document.');
    expect(known.visual).toEqual({ stamp: 'Expired', tone: 'muted' });
    expect(unavailableContent({ kind: 'EXPIRED', expiresAt: null }).body).toContain('stop working on its expiry date.');
  });

  it('uses the right stamp or icon and offers retry only for connection/other errors', async () => {
    const { unavailableContent } = await import('./viewer');
    expect(unavailableContent({ kind: 'REVOKED' }).visual).toEqual({ stamp: 'Revoked', tone: 'danger' });
    expect(unavailableContent({ kind: 'LIMIT_REACHED' }).visual).toEqual({ stamp: 'All views used', tone: 'muted' });
    expect(unavailableContent({ kind: 'NOT_FOUND' }).visual).toEqual({ icon: 'file-x' });
    expect(unavailableContent({ kind: 'NETWORK' }).retry).toBe(true);
    expect(unavailableContent({ kind: 'ERROR', message: 'Too many requests.' })).toMatchObject({ retry: true, body: 'Too many requests.' });
    for (const k of ['REVOKED', 'LIMIT_REACHED', 'NOT_FOUND'] as const) expect(unavailableContent({ kind: k }).retry).toBe(false);
    expect(unavailableContent({ kind: 'DECRYPT', viewUsed: true }).retry).toBe(false);
  });

  it('mentions the used view only when the API was actually called', async () => {
    const { unavailableContent, unavailableFromLink } = await import('./viewer');
    expect(unavailableContent({ kind: 'DECRYPT', viewUsed: true }).body).toMatch(/This attempt used one view\.$/);
    expect(unavailableContent(unavailableFromLink('MISSING_KEY')).body).not.toContain('used one view');
    expect(unavailableFromLink('BAD_KEY')).toEqual({ kind: 'DECRYPT', viewUsed: false });
    expect(unavailableFromLink('BAD_ID')).toEqual({ kind: 'NOT_FOUND' });
  });
});

describe('rate limiting', () => {
  it('parses Retry-After as seconds or an HTTP date', async () => {
    const { parseRetryAfter } = await import('./api');
    expect(parseRetryAfter('20')).toBe(20);
    expect(parseRetryAfter(' 0 ')).toBe(1);
    const now = Date.parse('2026-12-17T10:00:00Z');
    expect(parseRetryAfter('Thu, 17 Dec 2026 10:00:45 GMT', now)).toBe(45);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter('soon')).toBeNull();
  });

  it('builds the hint from the seconds, with a fallback', async () => {
    const { rateLimitHint } = await import('./api');
    expect(rateLimitHint(20)).toBe('Wait 20 seconds and try again.');
    expect(rateLimitHint(1)).toBe('Wait 1 second and try again.');
    expect(rateLimitHint(150)).toBe('Wait 3 minutes and try again.');
    expect(rateLimitHint(null)).toBe('Wait a minute and try again.');
  });

  it('uses a readable Retry-After header and never the server text', async () => {
    const { getShareStatus } = await import('./api');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'RATE_LIMITED', message: 'raw server text' }), {
      status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '20' },
    })));
    await expect(getShareStatus('abc')).rejects.toMatchObject({
      retryAfterSeconds: 20, message: 'Too many attempts. Wait 20 seconds and try again.',
    });
  });

  it('viewer shows the Too many attempts state with a retry', async () => {
    const { unavailableContent } = await import('./viewer');
    expect(unavailableContent({ kind: 'RATE_LIMITED', retryAfterSeconds: 30 })).toMatchObject({
      label: 'Too many attempts', title: 'Too many attempts.', body: 'Wait 30 seconds and try again.', retry: true, visual: { icon: 'timer' },
    });
  });
});
