import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * AES-256-GCM field encryption for government IDs and bank accounts.
 * Stored layout (Bytes column): [1 byte version][12 byte IV][16 byte tag][ciphertext].
 * The key comes from DATA_ENCRYPTION_KEY (32 bytes, base64).
 */
const VERSION = 1;
const IV_LEN = 12;
const TAG_LEN = 16;

function keyFrom(base64Key?: string): Buffer {
  const raw = base64Key ?? process.env.DATA_ENCRYPTION_KEY;
  if (!raw) throw new Error("DATA_ENCRYPTION_KEY is not set");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must decode to 32 bytes");
  return key;
}

export function encryptField(plaintext: string, base64Key?: string): Uint8Array<ArrayBuffer> {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(base64Key), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const out = Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ct]);
  return new Uint8Array(out);
}

export function decryptField(stored: Uint8Array, base64Key?: string): string {
  const buf = Buffer.from(stored);
  if (buf[0] !== VERSION) throw new Error(`Unknown encryption version ${buf[0]}`);
  const iv = buf.subarray(1, 1 + IV_LEN);
  const tag = buf.subarray(1 + IV_LEN, 1 + IV_LEN + TAG_LEN);
  const ct = buf.subarray(1 + IV_LEN + TAG_LEN);
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(base64Key), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

export function encryptOptional(value: string | null | undefined): Uint8Array<ArrayBuffer> | null {
  return value && value.trim() ? encryptField(value.trim()) : null;
}

export function decryptOptional(value: Uint8Array | null | undefined): string | null {
  return value ? decryptField(value) : null;
}

/** "123456789012" → "••••••••9012" */
export function maskValue(value: string | null | undefined, visible = 4): string {
  if (!value) return "—";
  const clean = value.replace(/\s/g, "");
  if (clean.length <= visible) return "•".repeat(clean.length);
  return "•".repeat(clean.length - visible) + clean.slice(-visible);
}

/** SHA-256 hex (for tokens stored hashed: password resets, iCal feeds, kiosk devices). */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** URL-safe random token. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Key rotation: decrypt with the old key, encrypt with the new one, and prove the round trip. */
export function reencryptField(stored: Uint8Array, oldBase64Key: string, newBase64Key: string): Uint8Array<ArrayBuffer> {
  const plain = decryptField(stored, oldBase64Key);
  const out = encryptField(plain, newBase64Key);
  if (decryptField(out, newBase64Key) !== plain) throw new Error("Re-encryption check failed");
  return out;
}
