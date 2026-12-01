import "server-only";

import { z } from "zod";

/**
 * Server environment, validated once on first access. Integration variables are
 * optional: features check the `is*Configured()` helpers and hide themselves when
 * their variables are blank instead of crashing.
 */
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const base64Key32 = z
  .string()
  .min(1, "DATA_ENCRYPTION_KEY is required (32 bytes, base64)")
  .refine((v) => Buffer.from(v, "base64").length === 32, "must decode to exactly 32 bytes");

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_POOL_MAX: optional,
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET is required (at least 16 characters)"),
  APP_URL: z.url().default("http://localhost:3000"),
  DATA_ENCRYPTION_KEY: base64Key32,

  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  SMTP_FROM: z.string().default("Pinta <coverall.incorporated@gmail.com>"),

  WEBSITE_API_BASE: optional,
  WEBSITE_API_KEY: optional,
  WEBSITE_WEBHOOK_SECRET: optional,

  META_APP_SECRET: optional,
  WHATSAPP_TOKEN: optional,
  WHATSAPP_PHONE_NUMBER_ID: optional,
  WHATSAPP_VERIFY_TOKEN: optional,
  MESSENGER_PAGE_TOKEN: optional,
  VIBER_BOT_TOKEN: optional,

  IMAP_HOST: z.string().default("imap.gmail.com"),
  IMAP_USER: optional,
  IMAP_PASSWORD: optional,

  CRON_SECRET: optional,

  /** Optional: lets the Pinta assistant phrase answers with Claude (Stage 13). Never receives payroll or 201 data. */
  ANTHROPIC_API_KEY: optional,

  /** Web push (Stage 12). Generate with: npx web-push generate-vapid-keys */
  VAPID_PUBLIC_KEY: optional,
  VAPID_PRIVATE_KEY: optional,
  VAPID_SUBJECT: z.string().default("mailto:coverall.incorporated@gmail.com"),
  PAYROLL_FIXTURE_PATH: optional,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | undefined;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const parsed = serverEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${issues}`);
  }
  return parsed.data;
}

/** Drop the parsed environment so the next env() call re-reads process.env (after IT saves a secret). */
export function resetEnvCache() {
  cached = undefined;
}

export function env(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

export const isEmailConfigured = (): boolean => Boolean(env().SMTP_USER && env().SMTP_PASSWORD);
export const isWebsiteApiConfigured = (): boolean =>
  Boolean(env().WEBSITE_API_BASE && env().WEBSITE_API_KEY);
export const isWebsiteWebhookConfigured = (): boolean => Boolean(env().WEBSITE_WEBHOOK_SECRET);
export const isWhatsAppConfigured = (): boolean =>
  Boolean(
    env().META_APP_SECRET &&
    env().WHATSAPP_TOKEN &&
    env().WHATSAPP_PHONE_NUMBER_ID &&
    env().WHATSAPP_VERIFY_TOKEN,
  );
export const isMessengerConfigured = (): boolean =>
  Boolean(env().META_APP_SECRET && env().MESSENGER_PAGE_TOKEN);
export const isViberConfigured = (): boolean => Boolean(env().VIBER_BOT_TOKEN);
export const isImapConfigured = (): boolean => Boolean(env().IMAP_USER && env().IMAP_PASSWORD);
export const isPushConfigured = (): boolean => Boolean(env().VAPID_PUBLIC_KEY && env().VAPID_PRIVATE_KEY);
