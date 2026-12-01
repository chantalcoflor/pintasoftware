export const SESSION_COOKIE = "pinta_session";
export const IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1000;
export const ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
export const REMEMBER_TIMEOUT_MS = 14 * 24 * 60 * 60 * 1000;
/** Only write lastActivityAt when it's older than this (saves a write per request). */
export const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
/** Paths that never need a session. */
export const PUBLIC_PATHS = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/styleguide",
  "/kiosk",
  "/offline",
  "/careers",
  "/portal",
  "/api/integrations",
  "/api/portal",
  "/api/cron",
  "/api/calendar/feed",
  "/api/health",
];
