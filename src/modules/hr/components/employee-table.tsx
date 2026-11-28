"use client";

import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
  type VisibilityState,
} from "@tanstack/react-table";
import { ArrowUpDown, Columns3, Download, Search, Star, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";

import { StatusBadge } from "@/components/common/status-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPHP } from "@/lib/money";

import type { EmployeeRow } from "../queries";

interface SavedView {
  name: string;
  query: string;
  department: string;
  field: string;
  hidden: VisibilityState;
}

const VIEWS_KEY = "pinta.hr.savedViews";

function readViews(): SavedView[] {
  try {
    return JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "[]") as SavedView[];
  } catch {
    return [];
  }
}
const NO_VIEWS: SavedView[] = [];
const viewListeners = new Set<() => void>();
let viewsCache: SavedView[] | null = null;
function subscribeViews(fn: () => void) {
  viewListeners.add(fn);
  return () => viewListeners.delete(fn);
}
function getViews() {
  viewsCache ??= readViews();
  return viewsCache;
}
function writeViews(v: SavedView[]) {
  viewsCache = v;
  try {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
  viewListeners.forEach((f) => f());
}

const fmt = (ymd: string | null) =>
  ymd
    ? new Date(`${ymd}T12:00:00+08:00`).toLocaleDateString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

export function EmployeeTable({
  rows,
  tab,
  today,
  showSalary,
  departments,
}: {
  rows: EmployeeRow[];
  tab: string;
  today: string;
  showSalary: boolean;
  departments: Array<{ id: string; name: string }>;
}) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [field, setField] = useState("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "name", desc: false }]);
  const [visibility, setVisibility] = useState<VisibilityState>({ supervisor: false, rate: false });
  const views = useSyncExternalStore(subscribeViews, getViews, () => NO_VIEWS);

  const data = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!department || r.departmentId === department) &&
          (!field || (field === "yes" ? r.field : !r.field)) &&
          (!query ||
            `${r.name} ${r.employeeNo} ${r.position ?? ""} ${r.department}`
              .toLowerCase()
              .includes(query.toLowerCase())),
      ),
    [rows, department, field, query],
  );

  const columns = useMemo<ColumnDef<EmployeeRow>[]>(() => {
    const cols: ColumnDef<EmployeeRow>[] = [
      {
        id: "name",
        accessorKey: "name",
        header: "Employee",
        cell: ({ row: { original: r } }) => (
          <Link
            href={`/admin/hr/employees/${r.id}`}
            className="flex items-center gap-3 hover:underline"
          >
            <Avatar className="size-8">
              {r.photoUploadId ? (
                <AvatarImage src={`/api/files/${r.photoUploadId}`} alt="" />
              ) : null}
              <AvatarFallback className="text-[11px]">
                {r.name
                  .split(/[ ,]+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((x) => x[0])
                  .join("")}
              </AvatarFallback>
            </Avatar>
            <span className="font-medium">{r.name}</span>
          </Link>
        ),
      },
      {
        accessorKey: "employeeNo",
        header: "No.",
        cell: (c) => <span className="font-mono text-xs">{c.getValue<string>()}</span>,
      },
      { accessorKey: "position", header: "Position", cell: (c) => c.getValue<string>() ?? "—" },
      { accessorKey: "department", header: "Department" },
      {
        accessorKey: "status",
        header: "Status",
        cell: (c) => <StatusBadge status={c.getValue<string>()} />,
      },
      {
        accessorKey: "dateHired",
        header: "Hired",
        cell: ({ row: { original: r } }) => (
          <span className="whitespace-nowrap">
            {fmt(r.dateHired)}
            {r.hiredEstimated ? (
              <span
                className="ml-1 text-xs font-medium text-warning"
                title="Estimated: January 1 of the year in the employee number"
              >
                est.
              </span>
            ) : null}
          </span>
        ),
      },
      { accessorKey: "tenure", header: "Tenure", enableSorting: false },
      {
        accessorKey: "probationEnd",
        header: "Probation end",
        cell: ({ row: { original: r } }) => {
          if (r.status !== "PROBATIONARY" || !r.probationEnd) return "—";
          const left = Math.round((Date.parse(r.probationEnd) - Date.parse(today)) / 86_400_000);
          return (
            <span className="whitespace-nowrap">
              {fmt(r.probationEnd)}{" "}
              {r.deemedRegular ? (
                <span className="inline-flex items-center gap-0.5 text-xs font-medium text-danger">
                  <TriangleAlert className="size-3" /> overdue
                </span>
              ) : left <= 30 ? (
                <span className="text-xs font-medium text-warning">due in {left} d</span>
              ) : null}
            </span>
          );
        },
      },
      { accessorKey: "supervisor", header: "Supervisor", cell: (c) => c.getValue<string>() ?? "—" },
    ];
    if (showSalary) {
      cols.push({
        id: "rate",
        accessorKey: "rateCentavos",
        header: "Rate",
        cell: ({ row: { original: r } }) =>
          r.rateCentavos === null
            ? "—"
            : `${formatPHP(r.rateCentavos)}/${r.payBasis === "MONTHLY" ? "mo" : r.payBasis === "DAILY" ? "day" : "h"}`,
      });
    }
    return cols;
  }, [showSalary, today]);

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table v8 is not React Compiler compatible; it simply opts out.
  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnVisibility: visibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const exportHref = (format: "csv" | "xlsx") =>
    `/api/hr/employees/export?${new URLSearchParams({ format, tab, q: query, department, field })}`;

  const saveView = () => {
    const name = window.prompt("Name this view");
    if (!name) return;
    writeViews([
      ...views.filter((v) => v.name !== name),
      { name, query, department, field, hidden: visibility },
    ]);
  };
  const applyView = (v: SavedView) => {
    setQuery(v.query);
    setDepartment(v.department);
    setField(v.field);
    setVisibility(v.hidden);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, number, position"
            className="h-9 pl-8"
            aria-label="Search employees"
          />
        </div>
        <select
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          className="h-9 rounded-lg border bg-background px-2 text-sm"
          aria-label="Department"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          value={field}
          onChange={(e) => setField(e.target.value)}
          className="h-9 rounded-lg border bg-background px-2 text-sm"
          aria-label="Field crew"
        >
          <option value="">Field and office</option>
          <option value="yes">Field applicators</option>
          <option value="no">Office and plant</option>
        </select>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="h-9" />}>
            <Columns3 data-icon="inline-start" /> Columns
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              {table
                .getAllLeafColumns()
                .filter((c) => c.id !== "name")
                .map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.id}
                    checked={c.getIsVisible()}
                    onCheckedChange={(v) => c.toggleVisibility(Boolean(v))}
                  >
                    {typeof c.columnDef.header === "string" ? c.columnDef.header : c.id}
                  </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="h-9" />}>
            <Star data-icon="inline-start" /> Views
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={saveView}>Save current view…</DropdownMenuItem>
            {views.length ? <DropdownMenuSeparator /> : null}
            {views.map((v) => (
              <DropdownMenuItem key={v.name} onClick={() => applyView(v)}>
                {v.name}
              </DropdownMenuItem>
            ))}
            {views.length ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => writeViews([])}>
                  Clear saved views
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="h-9" />}>
            <Download data-icon="inline-start" /> Export
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem render={<a href={exportHref("xlsx")} download />}>
              Excel (.xlsx)
            </DropdownMenuItem>
            <DropdownMenuItem render={<a href={exportHref("csv")} download />}>
              CSV
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead key={h.id} className="whitespace-nowrap">
                    {h.column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={h.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <ArrowUpDown className="size-3 opacity-50" />
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-muted-foreground"
                >
                  No employees match.
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((r) => (
                <TableRow key={r.id}>
                  {r.getVisibleCells().map((c) => (
                    <TableCell key={c.id}>
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        {data.length} of {rows.length} shown
      </p>
    </div>
  );
}
