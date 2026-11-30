/**
 * Inbox rules as pure functions (unit-tested): phone normalization, the 24-hour messaging
 * window, SLA due times inside office hours, channel signatures, email cleanup and canned
 * reply variables.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// ── Phones ──────────────────────────────────────────────────────────────────

/** Philippine mobile/landline → E.164 "+63…" (null when it isn't a PH number we recognise). */
export function normalizePhPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("63")) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  if (/^9\d{9}$/.test(d)) return `+63${d}`; // mobile
  if (/^[2-8]\d{7,9}$/.test(d)) return `+63${d}`; // landline with area code
  return null;
}

export const normalizeEmail = (e: string | null | undefined) => (e && /\S+@\S+\.\S+/.test(e) ? e.trim().toLowerCase() : null);

// ── 24-hour window (WhatsApp, Messenger) ────────────────────────────────────

export const WINDOW_MS = 24 * 3600_000;

/** Free-form replies are allowed within 24 h of the customer's last message; after that, templates only. */
export function messagingWindow(lastInboundAt: Date | null, now = new Date()) {
  if (!lastInboundAt) return { open: false, closesAt: null as Date | null, msLeft: 0 };
  const closesAt = new Date(lastInboundAt.getTime() + WINDOW_MS);
  const msLeft = closesAt.getTime() - now.getTime();
  return { open: msLeft > 0, closesAt, msLeft: Math.max(0, msLeft) };
}

export function windowLabel(msLeft: number) {
  if (msLeft <= 0) return "Window closed: templates only";
  const h = Math.floor(msLeft / 3600_000);
  const m = Math.floor((msLeft % 3600_000) / 60_000);
  return h >= 1 ? `Window closes in ${h} h` : `Window closes in ${m} min`;
}

export const WINDOW_CHANNELS = ["WHATSAPP", "MESSENGER"] as const;

// ── Office hours and SLA ────────────────────────────────────────────────────

export interface OfficeHours {
  days: readonly number[]; // 0 = Sunday
  start: string; // "07:00" Manila
  end: string; // "16:00"
}

const MANILA_OFFSET_MS = 8 * 3600_000;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Is this instant inside office hours (Manila)? */
export function isOfficeHours(at: Date, h: OfficeHours, holidays: ReadonlySet<string> = new Set()) {
  const local = new Date(at.getTime() + MANILA_OFFSET_MS);
  const ymd = local.toISOString().slice(0, 10);
  if (!h.days.includes(local.getUTCDay()) || holidays.has(ymd)) return false;
  const min = local.getUTCHours() * 60 + local.getUTCMinutes();
  return min >= toMin(h.start) && min < toMin(h.end);
}

/** Add `minutes` of office time to `from` (skipping nights, Sundays and holidays). */
export function addOfficeMinutes(from: Date, minutes: number, h: OfficeHours, holidays: ReadonlySet<string> = new Set()): Date {
  let local = new Date(from.getTime() + MANILA_OFFSET_MS);
  let left = minutes;
  for (let guard = 0; guard < 400; guard++) {
    const ymd = local.toISOString().slice(0, 10);
    const dayStart = Date.parse(`${ymd}T00:00:00Z`);
    const open = dayStart + toMin(h.start) * 60_000;
    const close = dayStart + toMin(h.end) * 60_000;
    const workday = h.days.includes(local.getUTCDay()) && !holidays.has(ymd);
    if (workday && local.getTime() < close) {
      const startAt = Math.max(local.getTime(), open);
      const avail = (close - startAt) / 60_000;
      if (left <= avail) return new Date(startAt + left * 60_000 - MANILA_OFFSET_MS);
      left -= avail;
    }
    local = new Date(dayStart + 86_400_000); // next day 00:00
  }
  throw new Error("Office hours never open");
}

// ── Signatures ──────────────────────────────────────────────────────────────

const safeEq = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** Meta (WhatsApp, Messenger): X-Hub-Signature-256 = "sha256=<hex HMAC of raw body with the app secret>". */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string) {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return safeEq(Buffer.from(header.slice(7), "hex"), expected);
}

/** Viber: X-Viber-Content-Signature = hex HMAC-SHA256 of the raw body with the bot token. */
export function verifyViberSignature(rawBody: string, header: string | null, token: string) {
  if (!header) return false;
  const expected = createHmac("sha256", token).update(rawBody).digest();
  return safeEq(Buffer.from(header, "hex"), expected);
}

// ── Email ───────────────────────────────────────────────────────────────────

/** Keep only the new part of an email reply (drop quoted history and signatures' "On … wrote:"). */
export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message\s*-{2,}/i.test(line) || /^From: .+/.test(line) && out.length > 0) break;
    if (line.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

/** Thread key: the first Message-ID in References, else In-Reply-To, else this Message-ID. */
export function emailThreadId(h: { messageId?: string | null; inReplyTo?: string | null; references?: string | string[] | null }) {
  const refs = Array.isArray(h.references) ? h.references : (h.references ?? "").split(/\s+/).filter(Boolean);
  return (refs[0] ?? h.inReplyTo ?? h.messageId ?? "").replace(/[<>]/g, "") || null;
}

/** The website's own notification emails must not become conversations (loops). */
export function isWebsiteNotification(from: string, subject: string) {
  return /no-?reply@|notifications?@/i.test(from) || /^\[CPPMI\]|Order CPPMI-\d{8}-\d{4}/.test(subject);
}

// ── Canned replies ──────────────────────────────────────────────────────────

export { fillCanned } from "./canned";

// ── Leads ───────────────────────────────────────────────────────────────────

export const LEAD_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"] as const;

/** Next Pinta lead reference for channel-born leads: LD-YYYYMMDD-#### (seq from the day's count). */
export function pintaLeadReference(ymd: string, seq: number) {
  return `LD-${ymd.replace(/-/g, "")}-${String(seq).padStart(4, "0")}`;
}
