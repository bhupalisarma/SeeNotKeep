import { describe, expect, it } from 'vitest';
import { MAX_BACKUP_BYTES, mergeLinks, parseBackup } from './storage';
import type { StoredLink } from './storage';

const link = (id: string, createdAt: string, extra: Partial<StoredLink> & Record<string, unknown> = {}): StoredLink => ({
  id, manageToken: 'tok-' + id, recipient: 'R-' + id, purpose: 'P',
  expiresAt: '2027-06-01T00:00:00Z', maxViews: null, createdAt, ...extra,
} as StoredLink);

describe('mergeLinks', () => {
  it('adds new links, dedupes by id, keeps existing entries, sorts newest first', () => {
    const existing = [link('a', '2026-12-01T00:00:00Z'), link('b', '2026-12-05T00:00:00Z')];
    const incoming = [
      link('b', '2026-12-05T00:00:00Z', { recipient: 'CHANGED' }),
      link('c', '2026-12-10T00:00:00Z'),
      link('c', '2026-12-10T00:00:00Z'), // duplicate inside the backup itself
      link('d', '2026-11-01T00:00:00Z'),
    ];
    const { links, added } = mergeLinks(existing, incoming);
    expect(added).toBe(2);
    expect(links.map((l) => l.id)).toEqual(['c', 'b', 'a', 'd']);
    expect(links.find((l) => l.id === 'b')!.recipient).toBe('R-b');
  });

  it('is idempotent: restoring the same backup twice adds nothing', () => {
    const backup = [link('a', '2026-12-01T00:00:00Z'), link('b', '2026-12-02T00:00:00Z')];
    const once = mergeLinks([], backup);
    const twice = mergeLinks(once.links, backup);
    expect(twice.added).toBe(0);
    expect(twice.links).toEqual(once.links);
  });
});

describe('parseBackup', () => {
  it('accepts a backup and strips unknown fields', () => {
    const text = JSON.stringify([link('a', '2026-12-01T00:00:00Z', { key: 'SECRET' })]);
    const parsed = parseBackup(text);
    expect(parsed).toMatchObject({ ok: true, skipped: 0 });
    if (parsed.ok) expect(JSON.stringify(parsed.links)).not.toContain('SECRET');
  });

  it('skips invalid entries but keeps valid ones', () => {
    const text = JSON.stringify([link('a', '2026-12-01T00:00:00Z'), { id: 'x' }, 'junk', link('b', '2026-12-01T00:00:00Z', { maxViews: -1 })]);
    const parsed = parseBackup(text);
    expect(parsed).toMatchObject({ ok: true, skipped: 3 });
    if (parsed.ok) expect(parsed.links.map((l) => l.id)).toEqual(['a']);
  });

  it('accepts an empty backup', () => {
    expect(parseBackup('[]')).toEqual({ ok: true, links: [], skipped: 0 });
  });

  it('rejects non-JSON, non-arrays, all-invalid files and oversized files', () => {
    expect(parseBackup('not json')).toMatchObject({ ok: false });
    expect(parseBackup('{"links": []}')).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify([{ id: 1 }, null]))).toMatchObject({ ok: false });
    expect(parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toMatchObject({ ok: false });
  });
});
