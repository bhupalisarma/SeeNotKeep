import { base64UrlToBytes } from './encoding';
import { KEY_BYTES } from './crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The key lives only in the fragment, which browsers never send to the server. */
export function buildShareLink(origin: string, id: string, keyB64Url: string): string {
  return `${origin}/s/${id}#${keyB64Url}`;
}

export type ParsedLink = { ok: true; id: string; key: string } | { ok: false; reason: 'BAD_ID' | 'MISSING_KEY' | 'BAD_KEY' };

/** Validates the id from the path and the key from location.hash (with or without '#'). */
export function parseShareLink(id: string | undefined, hash: string): ParsedLink {
  if (!id || !UUID_RE.test(id)) return { ok: false, reason: 'BAD_ID' };
  const key = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!key) return { ok: false, reason: 'MISSING_KEY' };
  try {
    if (base64UrlToBytes(key).length !== KEY_BYTES) return { ok: false, reason: 'BAD_KEY' };
  } catch {
    return { ok: false, reason: 'BAD_KEY' };
  }
  return { ok: true, id, key };
}
