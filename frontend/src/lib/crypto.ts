import { base64UrlToBytes, bytesToBase64Url } from './encoding';

const ALGO = 'AES-GCM';
export const KEY_BYTES = 32;
export const IV_BYTES = 12;

export async function generateKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: ALGO, length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function encrypt(key: CryptoKey, plaintext: Uint8Array): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = await crypto.subtle.encrypt({ name: ALGO, iv: iv as BufferSource }, key, plaintext as BufferSource);
  return { iv, ciphertext: new Uint8Array(ct) };
}

/** Rejects if the key is wrong or the ciphertext was tampered with (GCM auth tag). */
export async function decrypt(key: CryptoKey, iv: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const pt = await crypto.subtle.decrypt({ name: ALGO, iv: iv as BufferSource }, key, ciphertext as BufferSource);
  return new Uint8Array(pt);
}

export async function exportKey(key: CryptoKey): Promise<string> {
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
}

export async function importKey(b64url: string): Promise<CryptoKey> {
  const raw = base64UrlToBytes(b64url);
  if (raw.length !== KEY_BYTES) throw new Error('Key must be 32 bytes');
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: ALGO }, false, ['decrypt']);
}
