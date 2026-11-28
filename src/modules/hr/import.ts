import "server-only";

import ExcelJS from "exceljs";

import { validateProbationEnd } from "./rules";
import { newEmployeeSchema, type NewEmployeeInput } from "./schemas";

/** Column order of the downloadable template (header text → field). */
export const IMPORT_COLUMNS = [
  ["Employee no.", "employeeNo"],
  ["Last name", "lastName"],
  ["First name", "firstName"],
  ["Middle name", "middleName"],
  ["Birth date (YYYY-MM-DD)", "birthDate"],
  ["Sex (Male/Female)", "sex"],
  ["Mobile", "mobile"],
  ["Address", "address"],
  ["Department", "department"],
  ["Position", "position"],
  ["Status (Probationary/Regular/Contractual/Project-based)", "status"],
  ["Date hired (YYYY-MM-DD)", "dateHired"],
  ["Probation end (YYYY-MM-DD)", "probationEndDate"],
  ["Pay basis (Hourly/Daily/Monthly)", "payBasis"],
  ["Rate (PHP)", "rate"],
  ["Allowance per cut-off (PHP)", "allowancePerCutoff"],
  ["Field crew (Yes/No)", "field"],
  ["Login email (blank = no login)", "email"],
  ["TIN", "tin"],
  ["SSS", "sss"],
  ["PhilHealth", "philhealth"],
  ["Pag-IBIG", "pagibig"],
  ["Bank", "bankName"],
  ["Bank account", "bankAccount"],
] as const;

type Field = (typeof IMPORT_COLUMNS)[number][1];
export type RawRow = Partial<Record<Field, string>>;

export interface PreviewRow {
  rowNo: number;
  name: string;
  input: NewEmployeeInput | null;
  errors: string[];
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
  }
  return String(v).trim();
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const norm = (h: string) =>
  h
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]/g, "");

/** Read a CSV or XLSX upload into raw rows keyed by template field. */
export async function readSheet(buf: Buffer, filename: string): Promise<RawRow[]> {
  let table: string[][];
  if (/\.csv$/i.test(filename)) {
    table = parseCsv(buf.toString("utf8").replace(/^﻿/, ""));
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    table = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const values = (r.values as ExcelJS.CellValue[]).slice(1).map(cellText);
      table.push(values);
    });
  }
  const [header, ...body] = table;
  if (!header) return [];
  const map = header.map(
    (h) =>
      IMPORT_COLUMNS.find(
        ([label, key]) => norm(label) === norm(h) || norm(key) === norm(h),
      )?.[1] ?? null,
  );
  return body.map((cells) => {
    const row: RawRow = {};
    map.forEach((key, i) => {
      if (key) row[key] = (cells[i] ?? "").trim();
    });
    return row;
  });
}

const STATUS: Record<string, string> = {
  probationary: "PROBATIONARY",
  regular: "REGULAR",
  contractual: "CONTRACTUAL",
  projectbased: "PROJECT_BASED",
  project: "PROJECT_BASED",
};
const BASIS: Record<string, string> = { hourly: "HOURLY", daily: "DAILY", monthly: "MONTHLY" };

/** Turn raw rows into validated create inputs (department/position matched by name or code). */
export function validateRows(
  rows: RawRow[],
  lookups: {
    departments: Array<{ id: string; name: string; code: string }>;
    positions: Array<{ id: string; title: string; departmentId: string }>;
    existingNos: Set<string>;
    existingEmails: Set<string>;
  },
): PreviewRow[] {
  const seenNos = new Set<string>();
  return rows.map((r, i) => {
    const errors: string[] = [];
    const dept = lookups.departments.find((d) =>
      [norm(d.name), norm(d.code)].includes(norm(r.department ?? "")),
    );
    if (!dept) errors.push(`Unknown department “${r.department ?? ""}”.`);
    const pos = r.position
      ? lookups.positions.find(
          (p) => p.departmentId === dept?.id && norm(p.title) === norm(r.position!),
        )
      : undefined;
    if (r.position && !pos)
      errors.push(`Position “${r.position}” isn't set up for that department.`);
    const status = STATUS[norm(r.status ?? "probationary")];
    if (!status) errors.push(`Unknown status “${r.status}”.`);
    const basis = BASIS[norm(r.payBasis ?? "")];
    if (!basis) errors.push("Pay basis must be Hourly, Daily or Monthly.");
    const input: NewEmployeeInput = {
      personal: {
        lastName: r.lastName ?? "",
        firstName: r.firstName ?? "",
        middleName: r.middleName,
        birthDate: r.birthDate,
        sex: r.sex
          ? ((norm(r.sex).startsWith("f") ? "FEMALE" : "MALE") as "FEMALE" | "MALE")
          : null,
        mobile: r.mobile,
        address: r.address,
      },
      employment: {
        employeeNo: r.employeeNo,
        departmentId: dept?.id ?? "",
        positionId: pos?.id,
        status: (status ?? "PROBATIONARY") as "PROBATIONARY",
        dateHired: r.dateHired ?? "",
        probationEndDate: r.probationEndDate,
        isApplicatorField: /^(y|yes|true|1)$/i.test(r.field ?? ""),
      },
      compensation: {
        payBasis: (basis ?? "MONTHLY") as "MONTHLY",
        rate: r.rate ?? "",
        allowancePerCutoff: r.allowancePerCutoff,
      },
      government: {
        tin: r.tin,
        sss: r.sss,
        philhealth: r.philhealth,
        pagibig: r.pagibig,
        bankName: r.bankName,
        bankAccount: r.bankAccount,
      },
      account: { createAccount: Boolean(r.email), email: r.email ?? "", roleKey: "APPLICATOR" },
    };
    const parsed = newEmployeeSchema.safeParse(input);
    if (!parsed.success)
      for (const iss of parsed.error.issues)
        errors.push(`${String(iss.path.at(-1) ?? "")}: ${iss.message}`);
    if (
      parsed.success &&
      parsed.data.employment.status === "PROBATIONARY" &&
      parsed.data.employment.probationEndDate
    ) {
      const err = validateProbationEnd(
        parsed.data.employment.dateHired,
        parsed.data.employment.probationEndDate,
      );
      if (err) errors.push(err);
    }
    const no = parsed.success ? parsed.data.employment.employeeNo : null;
    if (no && (lookups.existingNos.has(no) || seenNos.has(no)))
      errors.push(`Employee no. ${no} already exists.`);
    if (no) seenNos.add(no);
    if (r.email && lookups.existingEmails.has(r.email.toLowerCase()))
      errors.push(`Login email ${r.email} is already used.`);
    return {
      rowNo: i + 2,
      name: `${r.lastName ?? "?"}, ${r.firstName ?? "?"}`,
      input: errors.length ? null : input,
      errors: [...new Set(errors)],
    };
  });
}

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Employees");
  ws.addRow(IMPORT_COLUMNS.map(([label]) => label)).font = { bold: true };
  ws.addRow([
    "",
    "Santos",
    "Mario",
    "B",
    "1990-05-14",
    "Male",
    "0917 123 4567",
    "Naic, Cavite",
    "Operations",
    "Applicator",
    "Probationary",
    "2026-11-03",
    "",
    "Hourly",
    "70.00",
    "",
    "Yes",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  ws.columns.forEach((c) => (c.width = 22));
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}
