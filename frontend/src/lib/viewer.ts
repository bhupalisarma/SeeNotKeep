import { RATE_LIMIT_TITLE, rateLimitHint } from './api';
import type { ShareStatus } from './api';
import { decrypt, importKey } from './crypto';
import { base64ToBytes } from './encoding';
import { isJpeg } from './jpeg';
import type { ParsedLink } from './link';
import { formatDateHuman } from './presets';

/** Every state in which the viewer cannot show the document. */
export type Unavailable =
  | { kind: 'EXPIRED'; expiresAt: string | null }
  | { kind: 'REVOKED' }
  | { kind: 'LIMIT_REACHED' }
  | { kind: 'NOT_FOUND' }
  /** viewUsed: false when the key was rejected before any API call. */
  | { kind: 'DECRYPT'; viewUsed: boolean }
  | { kind: 'NETWORK' }
  /** 429: seconds from Retry-After when readable. */
  | { kind: 'RATE_LIMITED'; retryAfterSeconds: number | null }
  /** Any other API failure (e.g. 500), with the API's message. */
  | { kind: 'ERROR'; message: string };

export type UnavailableVisual =
  | { stamp: string; tone: 'muted' | 'danger' }
  | { icon: 'file-x' | 'alert' | 'wifi-off' | 'timer' };

export interface UnavailableContent {
  label: string;
  title: string;
  body: string;
  visual: UnavailableVisual;
  retry: boolean;
}

export function unavailableFromStatus(status: Exclude<ShareStatus, 'ACTIVE'>, expiresAt: string | null): Unavailable {
  return status === 'EXPIRED' ? { kind: 'EXPIRED', expiresAt } : { kind: status };
}

/** Copy for each unavailable state, from the redesign brief. */
export function unavailableContent(u: Unavailable): UnavailableContent {
  switch (u.kind) {
    case 'EXPIRED': {
      const d = u.expiresAt ? new Date(u.expiresAt) : null;
      const when = d && !Number.isNaN(d.getTime()) ? formatDateHuman(d) : 'its expiry date';
      return {
        label: 'Link expired', title: 'This link has expired.', visual: { stamp: 'Expired', tone: 'muted' }, retry: false,
        body: `The sender set it to stop working on ${when}. Ask them for a new link if you still need the document.`,
      };
    }
    case 'REVOKED':
      return {
        label: 'Link revoked', title: 'The sender revoked this link.', visual: { stamp: 'Revoked', tone: 'danger' }, retry: false,
        body: 'It no longer opens, and its encrypted copy has been deleted. Ask the sender if you still need the document.',
      };
    case 'LIMIT_REACHED':
      return {
        label: 'View limit reached', title: 'This link has been fully viewed.', visual: { stamp: 'All views used', tone: 'muted' }, retry: false,
        body: 'It allowed a set number of views and all of them have been used. Ask the sender for a new link.',
      };
    case 'NOT_FOUND':
      return {
        label: 'Not found', title: 'This link doesn’t exist.', visual: { icon: 'file-x' }, retry: false,
        body: 'Check that you copied the whole link, including everything after the # sign.',
      };
    case 'DECRYPT':
      return {
        label: 'Couldn’t decrypt', title: 'This document couldn’t be opened.', visual: { icon: 'alert' }, retry: false,
        body: 'The key in the link is missing or damaged. Ask the sender to send the full link again.'
          + (u.viewUsed ? ' This attempt used one view.' : ''),
      };
    case 'NETWORK':
      return {
        label: 'Connection problem', title: 'Can’t reach SeeNotKeep right now.', visual: { icon: 'wifi-off' }, retry: true,
        body: 'Check your connection and try again. If the service was idle, it can take up to a minute to wake up.',
      };
    case 'RATE_LIMITED':
      return {
        label: RATE_LIMIT_TITLE, title: `${RATE_LIMIT_TITLE}.`, visual: { icon: 'timer' }, retry: true,
        body: rateLimitHint(u.retryAfterSeconds),
      };
    case 'ERROR':
      return { label: 'Something went wrong', title: 'Something went wrong.', visual: { icon: 'alert' }, retry: true, body: u.message };
  }
}

/** A link that fails to parse never reaches the API. */
export function unavailableFromLink(reason: Extract<ParsedLink, { ok: false }>['reason']): Unavailable {
  return reason === 'BAD_ID' ? { kind: 'NOT_FOUND' } : { kind: 'DECRYPT', viewUsed: false };
}

/** "2:41 PM" style local time (the user's locale) for "VIEW COUNTED · {time}". */
export function formatViewTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export class DecryptError extends Error {}

/** Decrypts the opened share and checks the result is a JPEG. */
export async function decryptShare(keyB64Url: string, ivB64: string, blobB64: string): Promise<Blob> {
  let plaintext: Uint8Array;
  try {
    const key = await importKey(keyB64Url);
    plaintext = await decrypt(key, base64ToBytes(ivB64), base64ToBytes(blobB64));
  } catch {
    throw new DecryptError('This document could not be decrypted. The link may be incomplete or wrong.');
  }
  if (!isJpeg(plaintext)) throw new DecryptError('The decrypted file is not a valid image.');
  return new Blob([plaintext as BlobPart], { type: 'image/jpeg' });
}
