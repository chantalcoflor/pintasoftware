/**
 * Time-zone bridge for FullCalendar (client-safe).
 *
 * FullCalendar v6 needs a plugin (luxon/moment) for named time zones, which we
 * don't ship. Manila is a fixed UTC+8 with no daylight saving, so we use the
 * "UTC trick": FullCalendar runs with timeZone="UTC" and receives Manila
 * WALL-CLOCK strings without an offset; Dates it hands back are wall-clock
 * values in UTC fields, and we subtract 8 h to get the real instant.
 */
const OFFSET_MS = 8 * 60 * 60 * 1000;

/** ISO instant → Manila wall-clock "YYYY-MM-DDTHH:mm:ss" (no offset). */
export function toWall(iso: string | Date): string {
  const t = typeof iso === "string" ? Date.parse(iso) : iso.getTime();
  return new Date(t + OFFSET_MS).toISOString().slice(0, 19);
}

/** ISO instant → Manila date "YYYY-MM-DD". */
export function toWallDate(iso: string | Date): string {
  return toWall(iso).slice(0, 10);
}

/** FullCalendar Date (wall clock stored in UTC fields) → ISO instant. */
export function fromFcDate(d: Date): string {
  return new Date(d.getTime() - OFFSET_MS).toISOString();
}

/** "YYYY-MM-DDTHH:mm" or "YYYY-MM-DD" Manila wall time → ISO instant. */
export function wallToIso(wall: string): string {
  const full = wall.length === 10 ? `${wall}T00:00:00` : wall.length === 16 ? `${wall}:00` : wall;
  return new Date(Date.parse(`${full}Z`) - OFFSET_MS).toISOString();
}

/** Today's Manila date. */
export function manilaToday(now = new Date()): string {
  return toWallDate(now);
}
