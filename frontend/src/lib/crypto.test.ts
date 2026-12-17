import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, exportKey, generateKey, importKey, IV_BYTES } from './crypto';

describe('AES-GCM encrypt/decrypt', () => {
  it('round-trips through an exported/imported key', async () => {
    const plaintext = crypto.getRandomValues(new Uint8Array(50_000));
    const key = await generateKey();
    const { iv, ciphertext } = await encrypt(key, plaintext);

    expect(iv).toHaveLength(IV_BYTES);
    expect(ciphertext.length).toBe(plaintext.length + 16); // GCM tag
    const raw = await exportKey(key);
    expect(raw).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const recipientKey = await importKey(raw);
    expect(await decrypt(recipientKey, iv, ciphertext)).toEqual(plaintext);
  });

  it('uses a fresh IV for every encryption', async () => {
    const key = await generateKey();
    const a = await encrypt(key, new Uint8Array([1, 2, 3]));
    const b = await encrypt(key, new Uint8Array([1, 2, 3]));
    expect(a.iv).not.toEqual(b.iv);
    expect(a.ciphertext).not.toEqual(b.ciphertext);
  });

  it('rejects a wrong key and tampered ciphertext', async () => {
    const key = await generateKey();
    const { iv, ciphertext } = await encrypt(key, new Uint8Array([9, 8, 7]));
    const other = await importKey(await exportKey(await generateKey()));
    await expect(decrypt(other, iv, ciphertext)).rejects.toThrow();

    const tampered = ciphertext.slice();
    tampered[0] ^= 1;
    await expect(decrypt(await importKey(await exportKey(key)), iv, tampered)).rejects.toThrow();
  });

  it('rejects keys of the wrong length or alphabet', async () => {
    await expect(importKey('abc')).rejects.toThrow();
    await expect(importKey('!'.repeat(43))).rejects.toThrow();
  });
});
