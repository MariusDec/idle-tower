/**
 * The envelope every save is written in: the profile, its backups, the run
 * snapshot and the exported text.
 *
 * The point is to stop a player opening the file in a text editor and giving
 * themselves a million shards, not to stop a determined one: the key ships
 * in the bundle, so anyone who reads the source can forge a seal. Two layers:
 *
 * - a 64-bit keyed tag over the JSON, so an edit (or a file from another
 *   game) is caught on load and treated as a broken save;
 * - the JSON XORed with a keystream seeded by that tag, so the file is not
 *   readable — there are no numbers in it to find and change.
 *
 * Synchronous on purpose (no `crypto.subtle`): `snapshotRun` and
 * `exportProfile` stay sync, and a profile is small.
 *
 * Text form: `TWR1.` + base64(tag[8] ‖ body).
 */

const PREFIX = 'TWR1.';
const KEY = 'tower/7c1e9a4f-seal-2f86d0b3';

export class SealError extends Error {}

/** True on every platform the game ships to; `scramble`'s word path assumes it, and falls back otherwise. */
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/** Two 32-bit FNV-1a-style lanes over the key and `bytes`, mixed at the end. */
function tag(bytes: Uint8Array): Uint8Array {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  // The lane update is written out three times rather than called: a
  // closure call per byte cost ten times the loop (plans/bugs-and-perf-2026-12.md P1).
  for (let i = 0; i < KEY.length; i++) {
    const x = KEY.charCodeAt(i);
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b ^ x, 0x5bd1e995);
    b ^= b >>> 15;
  }
  for (let i = 0; i < bytes.length; i++) {
    const x = bytes[i];
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b ^ x, 0x5bd1e995);
    b ^= b >>> 15;
  }
  const n = bytes.length;
  for (const x of [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff]) {
    a = Math.imul(a ^ x, 0x01000193);
    b = Math.imul(b ^ x, 0x5bd1e995);
    b ^= b >>> 15;
  }
  a ^= a >>> 16; a = Math.imul(a, 0x85ebca6b); a ^= a >>> 13; a = Math.imul(a, 0xc2b2ae35); a ^= a >>> 16;
  b ^= Math.imul(a, 0x27d4eb2f); b ^= b >>> 13; b = Math.imul(b, 0x165667b1); b ^= b >>> 16;
  const out = new Uint8Array(8);
  const v = new DataView(out.buffer);
  v.setUint32(0, a >>> 0);
  v.setUint32(4, b >>> 0);
  return out;
}

/** XOR `bytes` in place with an xorshift128 stream seeded by the tag and the key. */
function scramble(bytes: Uint8Array, t: Uint8Array): void {
  const v = new DataView(t.buffer, t.byteOffset, 8);
  let x = v.getUint32(0) ^ 0x6a09e667;
  let y = v.getUint32(4) ^ 0xbb67ae85;
  let z = 0x3c6ef372;
  let w = 0xa54ff53a;
  for (let i = 0; i < KEY.length; i++) w = Math.imul(w ^ KEY.charCodeAt(i), 0x01000193);
  if ((x | y | z | w) === 0) x = 1;
  const n = bytes.length;
  let i = 0;
  // Whole words where the bytes sit on a 4-byte boundary: word k's
  // little-endian bytes are exactly the byte loop's `word >>> (j * 8)`.
  if (LITTLE_ENDIAN && (bytes.byteOffset & 3) === 0) {
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, n >>> 2);
    for (let k = 0; k < words.length; k++) {
      const s = x ^ (x << 11);
      x = y; y = z; z = w;
      w = (w ^ (w >>> 19) ^ s ^ (s >>> 8)) >>> 0;
      words[k] ^= w;
    }
    i = words.length * 4;
  }
  let word = 0;
  for (; i < n; i++) {
    if ((i & 3) === 0) {
      const s = x ^ (x << 11);
      x = y; y = z; z = w;
      w = (w ^ (w >>> 19) ^ s ^ (s >>> 8)) >>> 0;
      word = w;
    }
    bytes[i] ^= (word >>> ((i & 3) * 8)) & 0xff;
  }
}

/** 8 KiB per `fromCharCode`: spreading 32 KiB of arguments was half of `seal`'s time. */
const BASE64_CHUNK = 0x2000;

function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64_CHUNK) as unknown as number[]));
  }
  return btoa(parts.join(''));
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** True if `text` is in the sealed form at all (it may still fail to open). */
export function isSealed(text: string): boolean {
  return text.trim().startsWith(PREFIX);
}

/** `json` sealed. */
export function seal(json: string): string {
  const plain = new TextEncoder().encode(json);
  const t = tag(plain);
  const out = new Uint8Array(8 + plain.length);
  out.set(t, 0);
  out.set(plain, 8);
  scramble(out.subarray(8), t);
  return PREFIX + toBase64(out);
}

/** The JSON inside `text`. Throws `SealError` on anything not sealed by `seal`, or edited since. */
export function unseal(text: string): string {
  const s = text.trim();
  if (!s.startsWith(PREFIX)) throw new SealError('not sealed');
  let bytes: Uint8Array;
  try {
    bytes = fromBase64(s.slice(PREFIX.length));
  } catch {
    throw new SealError('not sealed');
  }
  if (bytes.length < 8) throw new SealError('not sealed');
  const t = bytes.slice(0, 8);
  const body = bytes.slice(8);
  scramble(body, t);
  const check = tag(body);
  for (let i = 0; i < 8; i++) if (check[i] !== t[i]) throw new SealError('seal broken');
  return new TextDecoder().decode(body);
}
