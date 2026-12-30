/**
 * AES-GCM with a 256-bit key kept on this device. The key lives in the same
 * storage as the save, so this stops casual edits. It is not a defence against
 * a determined person with access to the device.
 */

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const KEY_NAME = 'sh.save.key';
const ALGORITHM = 'AES-GCM';
const IV_BYTES = 12;

function subtle(): SubtleCrypto {
  const api = globalThis.crypto?.subtle;
  if (!api) {
    throw new Error('WebCrypto is not available. Open the game over HTTPS or localhost.');
  }
  return api;
}

/** Loads the device key, or creates it on the first run. */
export async function loadOrCreateKey(storage: KeyValue): Promise<CryptoKey> {
  const stored = storage.get(KEY_NAME);
  if (stored) {
    return subtle().importKey('raw', fromBase64(stored), ALGORITHM, true, ['encrypt', 'decrypt']);
  }
  const key = await subtle().generateKey({ name: ALGORITHM, length: 256 }, true, ['encrypt', 'decrypt']);
  const raw = new Uint8Array(await subtle().exportKey('raw', key));
  storage.set(KEY_NAME, toBase64(raw));
  return key;
}

export async function seal(key: CryptoKey, plaintext: Uint8Array): Promise<{ iv: Uint8Array; ciphertext: Uint8Array }> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  // Copy into a plain ArrayBuffer view, which WebCrypto accepts.
  const data = new Uint8Array(plaintext);
  const cipher = await subtle().encrypt({ name: ALGORITHM, iv }, key, data);
  return { iv, ciphertext: new Uint8Array(cipher) };
}

/** Throws when the data was changed or the key is wrong. */
export async function open(key: CryptoKey, iv: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const plain = await subtle().decrypt({ name: ALGORITHM, iv: new Uint8Array(iv) }, key, new Uint8Array(ciphertext));
  return new Uint8Array(plain);
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
