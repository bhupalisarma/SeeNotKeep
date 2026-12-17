import { describe, expect, it } from 'vitest';
import { addLink, isStoredLink, loadLinks, STORAGE_KEY } from './storage';
import type { StoredLink } from './storage';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

const link = (id: string, extra: Record<string, unknown> = {}): StoredLink => ({
  id, manageToken: 'tok-' + id, recipient: 'R', purpose: 'P',
  expiresAt: '2027-01-01T00:00:00Z', maxViews: 3, createdAt: '2026-12-16T00:00:00Z', ...extra,
} as StoredLink);

describe('link storage', () => {
  it('saves newest first, replaces duplicates by id', () => {
    const s = new MemoryStorage();
    addLink(link('a'), s);
    addLink(link('b'), s);
    addLink(link('a', { recipient: 'R2' }), s);
    expect(loadLinks(s).map((l) => [l.id, l.recipient])).toEqual([['a', 'R2'], ['b', 'R']]);
  });

  it('never persists fields outside the schema (e.g. a key)', () => {
    const s = new MemoryStorage();
    addLink(link('a', { key: 'SECRET-KEY' }), s);
    expect(s.getItem(STORAGE_KEY)).not.toContain('SECRET-KEY');
  });

  it('ignores corrupt storage and invalid entries', () => {
    const s = new MemoryStorage();
    s.setItem(STORAGE_KEY, '{not json');
    expect(loadLinks(s)).toEqual([]);
    s.setItem(STORAGE_KEY, JSON.stringify([link('ok'), { id: 'x' }, link('bad', { maxViews: 0 })]));
    expect(loadLinks(s).map((l) => l.id)).toEqual(['ok']);
  });

  it('validates the stored shape', () => {
    expect(isStoredLink(link('a'))).toBe(true);
    expect(isStoredLink(link('a', { maxViews: null }))).toBe(true);
    expect(isStoredLink(link('a', { manageToken: '' }))).toBe(false);
    expect(isStoredLink(null)).toBe(false);
  });
});
