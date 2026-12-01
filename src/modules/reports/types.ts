import type { PermissionKey } from "@/config/permissions";

import type { Row } from "./aggregate";

export type ReportGroup = "hr" | "payroll" | "sales" | "ops";
export const GROUP_LABEL: Record<ReportGroup, string> = { hr: "HR", payroll: "Payroll", sales: "Sales and CRM", ops: "Operations" };

export interface ReportColumn {
  key: string;
  label: string;
  /** money = centavos; hours/number plain; percent 0–100 */
  kind?: "text" | "money" | "number" | "percent";
}

export interface ReportChart {
  type: "bar" | "line" | "pie";
  x: string;
  series: Array<{ key: string; label: string }>;
  stacked?: boolean;
  money?: boolean;
}

export interface ReportResult {
  columns: ReportColumn[];
  rows: Row[];
  chart?: ReportChart;
  note?: string;
}

export interface ReportFilters {
  from: string;
  to: string;
  departmentId?: string;
}

export interface ReportDef {
  key: string;
  group: ReportGroup;
  title: string;
  description: string;
  permission: PermissionKey;
  /** Shows the department filter */
  byDepartment?: boolean;
  run: (f: ReportFilters) => Promise<ReportResult>;
}
