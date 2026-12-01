/**
 * Security review (Stage 14): walks every route handler and every server action and fails if
 * one doesn't check the session and permission (or isn't on the short, reviewed public list).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
// loadEditable (calendar) calls requirePermission itself
const GUARDS = /\b(requirePermission|requireUser|isCronAuthorized|getSession|loadEditable)\s*\(/;

/** Public on purpose; each has its own check (token, signature, device cookie) noted here. */
const PUBLIC_ROUTES: Record<string, RegExp> = {
  "src/app/api/health/route.ts": /up\/down only, no data/, // uptime check
  "src/app/api/calendar/feed/[token]/route.ts": /calendarFeedTokenHash: sha256/, // private iCal token
  "src/app/api/portal/[token]/photo/[uploadId]/route.ts": /jobForToken\(token\)/, // customer job link
  "src/app/api/integrations/website/webhook/route.ts": /verify|signature/i, // HMAC-signed webhooks
  "src/app/api/integrations/whatsapp/webhook/route.ts": /verify|signature/i,
  "src/app/api/integrations/messenger/webhook/route.ts": /verify|signature/i,
  "src/app/api/integrations/viber/webhook/route.ts": /verify|signature/i,
};
const PUBLIC_ACTIONS: Record<string, RegExp> = {
  applyAction: /rateLimit\(`apply:/, // careers form: rate-limited, open positions only
  portalSignOffAction: /jobForToken\(token\)/, // customer link sign-off
  kioskPunchAction: /kiosk|device/i, // device cookie + employee no. + PIN
  loginAction: /rateLimit|authenticate|signIn/i,
  forgotPasswordAction: /rateLimit/,
  resetPasswordAction: /token/i,
  verifyTwoFactorAction: /pending|token|totp/i,
  logoutAction: /signOut|session/i,
  changePasswordAction: /session|getSession|currentUser|auth/i,
  saveAttendanceRowAction: /return saveAttendanceGridAction\(/, // delegates to a guarded action
  todayYmd: /return toManilaYmd\(\);/, // returns today's date, nothing else
};

function files(dir: string, test: (f: string) => boolean, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, test, out);
    else if (test(p)) out.push(p);
  }
  return out;
}

/** Bodies of exported functions: name → source between the matching braces. */
function exportedBodies(src: string, pattern: RegExp) {
  const out: Array<{ name: string; body: string }> = [];
  for (const m of src.matchAll(pattern)) {
    // Close the parameter list by matching parentheses (parameter types may contain braces)
    let k = m.index! + m[0].length - 1;
    for (let d = 0; k < src.length; k++) {
      if (src[k] === "(") d++;
      else if (src[k] === ")" && --d === 0) break;
    }
    // Then the body's brace, skipping a return type such as Promise<{ ok: boolean }>
    let i = k;
    for (let angle = 0; i < src.length; i++) {
      if (src[i] === "<") angle++;
      else if (src[i] === ">" && src[i - 1] !== "=") angle--;
      else if (src[i] === "{" && angle === 0) break;
    }
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}" && --depth === 0) break;
    }
    out.push({ name: m[1]!, body: src.slice(i, j + 1) });
  }
  return out;
}

const rel = (p: string) => relative(ROOT, p).split(String.fromCharCode(92)).join("/");

describe("every route handler checks the session and permission", () => {
  const routes = files(join(ROOT, "src", "app"), (f) => f.endsWith("route.ts"));
  it("found the route handlers", () => expect(routes.length).toBeGreaterThan(20));
  for (const f of routes) {
    it(rel(f), () => {
      const src = readFileSync(f, "utf8");
      const handlers = exportedBodies(src, /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\s*\(/g);
      expect(handlers.length, "exports at least one handler").toBeGreaterThan(0);
      const allowed = PUBLIC_ROUTES[rel(f)];
      for (const h of handlers) {
        if (allowed) expect(allowed.test(src), `${h.name}: public route without its token/signature check`).toBe(true);
        else expect(GUARDS.test(h.body), `${h.name} has no requirePermission/requireUser/isCronAuthorized`).toBe(true);
      }
    });
  }
});

describe("every server action checks the session and permission", () => {
  const actionFiles = files(join(ROOT, "src"), (f) => /\.(ts|tsx)$/.test(f) && !f.includes("generated") && /^\s*["']use server["']/.test(readFileSync(f, "utf8")));
  it("found the server action files", () => expect(actionFiles.length).toBeGreaterThan(15));
  for (const f of actionFiles) {
    it(rel(f), () => {
      const src = readFileSync(f, "utf8");
      for (const a of exportedBodies(src, /export\s+async\s+function\s+(\w+)\s*\(/g)) {
        const allowed = PUBLIC_ACTIONS[a.name];
        // Thin wrappers that delegate to a guarded action in another module are fine
        const delegates = /await import\(["']@\/modules\/[\w/-]+["']\)/.test(a.body);
        if (allowed) expect(allowed.test(a.body), `${a.name}: public action without its own check`).toBe(true);
        else expect(GUARDS.test(a.body) || delegates, `${a.name} in ${rel(f)} has no requirePermission/requireUser`).toBe(true);
      }
    });
  }
});
