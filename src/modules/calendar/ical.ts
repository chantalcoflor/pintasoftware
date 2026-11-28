/**
 * Minimal RFC 5545 serializer for the per-user iCal feed. Times are written in
 * UTC ("…Z"); all-day events use VALUE=DATE with the Manila calendar date.
 */
import { toManilaYmd } from "@/lib/dates";

export interface IcalEvent {
  uid: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  description?: string | null;
  location?: string | null;
  url?: string | null;
  rrule?: string | null;
  categories?: string[];
  updatedAt?: Date;
}

/** Escape TEXT values: backslash, semicolon, comma and newlines. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Fold content lines longer than 75 octets (UTF-8) with CRLF + space. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const max = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (bytes + n > max) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function formatUtc(d: Date): string {
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function formatDate(d: Date): string {
  return toManilaYmd(d).replace(/-/g, "");
}

export function serializeCalendar(
  events: readonly IcalEvent[],
  name = "Pinta",
  now = new Date(),
): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CPPMI//Pinta//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    "X-WR-TIMEZONE:Asia/Manila",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${formatUtc(e.updatedAt ?? now)}`);
    if (e.allDay) {
      lines.push(
        `DTSTART;VALUE=DATE:${formatDate(e.start)}`,
        `DTEND;VALUE=DATE:${formatDate(e.end)}`,
      );
    } else {
      lines.push(`DTSTART:${formatUtc(e.start)}`, `DTEND:${formatUtc(e.end)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    if (e.rrule) lines.push(`RRULE:${e.rrule.replace(/^RRULE:/, "")}`);
    if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(escapeText).join(",")}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
