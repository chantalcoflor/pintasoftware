import "server-only";

import type { SessionUser } from "@/lib/auth/session";

import { HR_REPORTS } from "./defs/hr";
import { OPS_REPORTS } from "./defs/ops";
import { PAYROLL_REPORTS } from "./defs/payroll";
import { SALES_REPORTS } from "./defs/sales";
import type { ReportDef } from "./types";

export const REPORTS: ReportDef[] = [...HR_REPORTS, ...PAYROLL_REPORTS, ...SALES_REPORTS, ...OPS_REPORTS];

export const reportFor = (key: string) => REPORTS.find((r) => r.key === key) ?? null;

/** Reports this user may open: reports.view plus the report's own module permission. */
export function reportsFor(user: Pick<SessionUser, "permissions">) {
  if (!user.permissions.has("reports.view")) return [];
  return REPORTS.filter((r) => user.permissions.has(r.permission));
}
