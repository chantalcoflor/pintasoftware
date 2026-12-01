/**
 * Server boot and error capture (Node runtime). Runs outside the React server environment,
 * so it uses `pg` directly instead of the app's server-only modules.
 */
import { createDecipheriv } from "node:crypto";

import pg from "pg";

const SECRET_KEYS = [
  "WEBSITE_API_BASE",
  "WEBSITE_API_KEY",
  "WEBSITE_WEBHOOK_SECRET",
  "META_APP_SECRET",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "MESSENGER_PAGE_TOKEN",
  "VIBER_BOT_TOKEN",
  "SMTP_USER",
  "SMTP_PASSWORD",
  "IMAP_USER",
  "IMAP_PASSWORD",
  "ANTHROPIC_API_KEY",
];

/** Same format as src/lib/crypto.ts: version(1) | iv(12) | tag(16) | ciphertext. */
function decrypt(b64: string): string {
  const buf = Buffer.from(b64, "base64");
  const key = Buffer.from(process.env.DATA_ENCRYPTION_KEY ?? "", "base64");
  if (key.length !== 32 || buf[0] !== 1) throw new Error("bad secret");
  const d = createDecipheriv("aes-256-gcm", key, buf.subarray(1, 13));
  d.setAuthTag(buf.subarray(13, 29));
  return Buffer.concat([d.update(buf.subarray(29)), d.final()]).toString("utf8");
}

async function withClient<T>(fn: (c: pg.Client) => Promise<T>): Promise<T | null> {
  if (!process.env.DATABASE_URL) return null;
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await c.connect();
    return await fn(c);
  } catch {
    return null;
  } finally {
    await c.end().catch(() => undefined);
  }
}

/** Load secrets IT stored in Pinta into process.env; real environment variables win. */
export async function loadStoredSecrets() {
  await withClient(async (c) => {
    const r = await c.query<{ key: string; value: { enc: string } }>(`SELECT key, value FROM "Setting" WHERE key LIKE 'secret.%'`);
    for (const row of r.rows) {
      const k = row.key.slice(7);
      if (!SECRET_KEYS.includes(k) || process.env[k]?.trim()) continue;
      try {
        process.env[k] = decrypt(row.value.enc);
      } catch {
        /* wrong key or corrupt: leave unset */
      }
    }
  });
}

/** Strip obvious personal data before storing a stack trace. */
export function redact(s: string) {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/(\+?63|0)9\d{9}/g, "[phone]")
    .replace(/\b\d{2}-\d{7}-\d\b/g, "[id]")
    .replace(/\b\d{3}-\d{3}-\d{3}(-\d{3,5})?\b/g, "[id]")
    .replace(/\b\d{10,16}\b/g, "[number]")
    .replace(/\b(Bearer\s+)?[A-Za-z0-9_-]{32,}\b/g, "[token]")
    .slice(0, 4000);
}

export async function logServerError(message: string, stack: string | undefined, path: string | undefined, requestId: string | undefined) {
  await withClient((c) =>
    c.query(`INSERT INTO "ErrorLog" (id, "requestId", path, message, stack, "createdAt", "updatedAt") VALUES (gen_random_uuid()::text, $1, $2, $3, $4, now(), now())`, [requestId ?? null, path?.slice(0, 300) ?? null, redact(message).slice(0, 1000), stack ? redact(stack) : null]),
  );
}
