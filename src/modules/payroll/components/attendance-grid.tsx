"use client";

import { Save, Upload } from "lucide-react";
import type * as React from "react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { cn } from "@/lib/utils";

import { addAdjustmentAction, addLoanEntryAction, importAttendanceAction, saveAttendanceGridAction } from "../actions";
import type { AttendanceRow } from "../service";

import { useAction } from "./run-controls";

const cell = "h-9 w-20 rounded-md border border-input bg-transparent px-2 text-right text-sm tabular-nums outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";
const selectCls = "h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9";
const inputCls = selectCls;

export interface GridPerson {
  id: string;
  name: string;
  employeeNo: string | null;
  basis: string;
}

/** Same columns as the Excel Attendance sheet. */
export const GRID_COLS: Array<{ key: keyof AttendanceRow; label: string; money?: boolean; legacyOnly?: boolean }> = [
  { key: "hours", label: "Total working hours" },
  { key: "otHours", label: "Overtime" },
  { key: "holidayWorkedHours", label: "Reg holiday OT" },
  { key: "leaveHours", label: "SL/VL" },
  { key: "holidayHours", label: "Reg holiday" },
  { key: "nightHours", label: "Night h" },
  { key: "transpo", label: "Transpo ₱", money: true },
  { key: "caNew", label: "CA ₱", money: true },
  { key: "typedTax", label: "Tax (typed) ₱", money: true, legacyOnly: true },
  { key: "rate", label: "Rate override" },
];

type Cells = Record<string, string>;
const toCells = (row: AttendanceRow, cols: typeof GRID_COLS): Cells =>
  Object.fromEntries(
    cols.map((c) => {
      const v = row[c.key] as number | null | undefined;
      return [c.key, v === null || v === undefined ? "" : String(c.money ? v / 100 : v)];
    }),
  );

/**
 * Spreadsheet-like grid: arrow keys and Enter move between cells, pasting a block copied
 * from Excel fills right and down, cells that differ from the timesheets are highlighted,
 * and every change is saved (and audited) in one batch.
 */
export function AttendanceGridTable({ runId, people, grid, editable, legacy }: { runId: string; people: GridPerson[]; grid: Record<string, AttendanceRow>; editable: boolean; legacy: boolean }) {
  const { pending, run } = useAction();
  const cols = GRID_COLS.filter((c) => legacy || !c.legacyOnly);
  const shown = people.filter((p) => grid[p.id]);
  const initial = () => Object.fromEntries(shown.map((p) => [p.id, toCells(grid[p.id]!, cols)])) as Record<string, Cells>;
  const [cells, setCells] = useState(initial);
  const base = Object.fromEntries(shown.map((p) => [p.id, grid[p.id]!.base ? toCells({ ...grid[p.id]!, ...grid[p.id]!.base } as AttendanceRow, cols) : null]));
  const start = initial();
  const dirty = shown.filter((p) => cols.some((c) => cells[p.id]![c.key] !== start[p.id]![c.key]));

  const focus = (r: number, c: number) => document.querySelector<HTMLInputElement>(`[data-cell="${r}:${c}"]`)?.focus();
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      focus(r + 1, c);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focus(r - 1, c);
    }
    else if (e.key === "ArrowRight" && e.currentTarget.selectionStart === e.currentTarget.value.length) focus(r, c + 1);
    else if (e.key === "ArrowLeft" && e.currentTarget.selectionStart === 0) focus(r, c - 1);
  };
  const onPaste = (e: React.ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault();
    const block = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((line) => line.split("\t"));
    setCells((prev) => {
      const next = { ...prev };
      block.forEach((vals, i) => {
        const person = shown[r + i];
        if (!person) return;
        const row = { ...next[person.id]! };
        vals.forEach((v, j) => {
          const col = cols[c + j];
          if (col) row[col.key] = v.trim().replace(/,/g, "");
        });
        next[person.id] = row;
      });
      return next;
    });
  };

  return (
    <div className="space-y-3">
      {editable ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!dirty.length || pending} onClick={() => run(() => saveAttendanceGridAction(runId, Object.fromEntries(dirty.map((p) => [p.id, cells[p.id]!]))))}>
            <Save data-icon="inline-start" /> Save changes{dirty.length ? ` (${dirty.length})` : ""}
          </Button>
          <p className="text-xs text-muted-foreground">
            Tip: copy a block from Excel and paste it into the first cell. Highlighted cells differ from the timesheets.
          </p>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Attendance for this cut-off, one row per employee</caption>
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="sticky left-0 bg-muted px-3 py-2 text-left">
                Employee
              </th>
              {cols.map((c) => (
                <th key={c.key} scope="col" className="px-1 py-2 text-right font-medium whitespace-nowrap">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((person, r) => (
              <tr key={person.id} className="border-b last:border-0">
                <th scope="row" className="sticky left-0 bg-card px-3 py-2 text-left font-medium whitespace-nowrap">
                  {person.name}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {person.employeeNo ?? "No number"} · {person.basis === "MONTHLY" ? "Monthly" : "Hourly"}
                    {grid[person.id]!.edited ? " · edited" : ""}
                  </span>
                </th>
                {cols.map((c, ci) => {
                  const v = cells[person.id]![c.key] ?? "";
                  const differs = base[person.id] && (base[person.id]![c.key] ?? "") !== v && c.key !== "typedTax" && c.key !== "rate";
                  return (
                    <td key={c.key} className="px-1 py-2">
                      <input
                        data-cell={`${r}:${ci}`}
                        aria-label={`${c.label} for ${person.name}`}
                        className={cn(cell, differs && "border-warning bg-warning/10")}
                        title={differs ? `Timesheets: ${base[person.id]![c.key] || "0"}` : undefined}
                        inputMode="decimal"
                        disabled={!editable}
                        value={v}
                        placeholder={c.key === "rate" ? "—" : undefined}
                        onKeyDown={(e) => onKey(e, r, ci)}
                        onPaste={(e) => onPaste(e, r, ci)}
                        onChange={(e) => setCells((prev) => ({ ...prev, [person.id]: { ...prev[person.id]!, [c.key]: e.target.value } }))}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Upload the Excel attendance sheet for a transition month (same columns, matched by employee no.). */
export function AttendanceImport({ runId }: { runId: string }) {
  const { pending, run } = useAction();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("runId", runId);
        run(() => importAttendanceAction(fd), () => setKey((k) => k + 1));
      }}
    >
      <label className="block space-y-1.5 text-sm font-medium">
        Import from Excel (.xlsx)
        <input name="file" type="file" accept=".xlsx" required className="block text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5" />
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        <Upload data-icon="inline-start" /> Import
      </Button>
      <p className="w-full text-xs text-muted-foreground">
        Columns: Employee no., Total working hours, Overtime, Reg holiday OT, SL/VL, Reg holiday, Transpo, CA. Rows are matched by employee number.
      </p>
    </form>
  );
}

export function AdjustmentForm({ people, periodCode }: { people: GridPerson[]; periodCode: string }) {
  const { pending, run } = useAction();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("periodCode", periodCode);
        run(() => addAdjustmentAction(fd), () => setKey((k) => k + 1));
      }}
    >
      <label className="block space-y-1.5 text-sm font-medium">
        Employee
        <select name="employeeId" className={selectCls} required>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Type
        <select name="kind" className={selectCls}>
          <option value="EARNING">Earning (add to pay)</option>
          <option value="DEDUCTION">Deduction</option>
        </select>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Label on payslip
        <input name="label" className={inputCls} placeholder="e.g. Underpaid OT May" required />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Amount (₱)
        <input name="amount" className={inputCls} inputMode="decimal" required />
      </label>
      <label className="block space-y-1.5 text-sm font-medium sm:col-span-2">
        Reason (kept in the audit log)
        <input name="reason" className={inputCls} required />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" name="isTaxable" defaultChecked className="size-4" /> Taxable
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" disabled={pending}>
          Add adjustment
        </Button>
      </div>
    </form>
  );
}

export function LoanEntryForm({ people, today }: { people: GridPerson[]; today: string }) {
  const { pending, run } = useAction();
  const [key, setKey] = useState(0);
  return (
    <form
      key={key}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        run(() => addLoanEntryAction(fd), () => setKey((k) => k + 1));
      }}
    >
      <label className="block space-y-1.5 text-sm font-medium">
        Employee
        <select name="employeeId" className={selectCls} required>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Loan
        <select name="type" className={selectCls}>
          <option value="CASH_ADVANCE">Cash advance</option>
          <option value="SSS_LOAN">SSS loan</option>
          <option value="PAGIBIG_LOAN">Pag-IBIG loan</option>
          <option value="COMPANY_LOAN">Company loan</option>
        </select>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Entry
        <select name="kind" className={selectCls}>
          <option value="NEW">New loan / additional</option>
          <option value="ADJUSTMENT">Adjustment (negative to reduce)</option>
        </select>
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Amount (₱)
        <input name="amount" className={inputCls} inputMode="decimal" required />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Deduct per cut-off (₱)
        <input name="instalment" className={inputCls} inputMode="decimal" />
      </label>
      <label className="block space-y-1.5 text-sm font-medium">
        Date
        <input name="date" type="date" className={inputCls} defaultValue={today} required />
      </label>
      <label className="block space-y-1.5 text-sm font-medium sm:col-span-2 lg:col-span-3">
        Note
        <input name="note" className={inputCls} />
      </label>
      <div className="sm:col-span-2 lg:col-span-3">
        <Button type="submit" disabled={pending}>
          Add to ledger
        </Button>
      </div>
    </form>
  );
}
