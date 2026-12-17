import { describe, expect, it } from 'vitest';
import { buildShareLink, parseShareLink } from './link';
import { exportKey, generateKey } from './crypto';

const ID = '3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c';

describe('share link', () => {
  it('builds /s/{id}#{key} and parses it back', async () => {
    const key = await exportKey(await generateKey());
    const link = buildShareLink('https://seenotkeep.example', ID, key);
    expect(link).toBe(`https://seenotkeep.example/s/${ID}#${key}`);

    const url = new URL(link);
    const id = url.pathname.split('/')[2];
    expect(parseShareLink(id, url.hash)).toEqual({ ok: true, id: ID, key });
    expect(parseShareLink(id, key)).toEqual({ ok: true, id: ID, key });
  });

  it('keeps the key out of the parts sent to the server', async () => {
    const key = await exportKey(await generateKey());
    const url = new URL(buildShareLink('https://x.example', ID, key));
    expect(url.pathname + url.search).not.toContain(key);
  });

  it('reports a missing or invalid key and a bad id', () => {
    expect(parseShareLink(ID, '')).toEqual({ ok: false, reason: 'MISSING_KEY' });
    expect(parseShareLink(ID, '#')).toEqual({ ok: false, reason: 'MISSING_KEY' });
    expect(parseShareLink(ID, '#tooShort')).toEqual({ ok: false, reason: 'BAD_KEY' });
    expect(parseShareLink(ID, '#' + '*'.repeat(43))).toEqual({ ok: false, reason: 'BAD_KEY' });
    expect(parseShareLink('not-a-uuid', '#' + 'A'.repeat(43))).toEqual({ ok: false, reason: 'BAD_ID' });
    expect(parseShareLink(undefined, '#' + 'A'.repeat(43))).toEqual({ ok: false, reason: 'BAD_ID' });
  });
});
