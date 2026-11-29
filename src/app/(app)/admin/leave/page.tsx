import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, eachDay, formatManila, toManilaYmd } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { PendingLeavesTable } from "@/modules/dashboard/components/pending-leaves";
import { getPendingLeaves } from "@/modules/dashboard/queries";
import { AdjustBalanceButton } from "@/modules/leave/components/adjust-balance";
import { CancelLeaveButton } from "@/modules/leave/components/cancel-leave-button";
import { OpenYearButton } from "@/modules/leave/components/open-year-button";
import { available } from "@/modules/leave/rules";
import { getSetting } from "@/modules/leave/service";

export const metadata: Metadata = { title: "Leave" };

const TABS = [
  ["pending", "Pending"],
  ["calendar", "Team calendar"],
  ["balances", "Balances"],
  ["reports", "Reports"],
] as const;

export default async function AdminLeavePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireUser({ permission: "leave.approve", path: "/admin/leave" });
  const { tab: raw } = await searchParams;
  const tab = TABS.some(([k]) => k === raw) ? raw! : "pending";
  const today = toManilaYmd();
  const year = Number(today.slice(0, 4));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Leave</h1>
        <p className="text-muted-foreground text-sm">Approve requests, watch team coverage and manage balances.</p>
      </div>
      <nav aria-label="Leave sections" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`?tab=${k}`}
            aria-current={k === tab ? "page" : undefined}
            className={cn("-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap", k === tab ? "border-primary font-medium" : "text-muted-foreground hover:text-foreground border-transparent")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "pending" ? <Pending /> : tab === "calendar" ? <TeamCalendar today={today} /> : tab === "balances" ? <Balances year={year} /> : <Reports year={year} />}
    </div>
  );
}

async function Pending() {
  const leaves = await getPendingLeaves();
  return (
    <Card>
      <CardContent className="pt-6">
        <PendingLeavesTable leaves={leaves} />
      </CardContent>
    </Card>
  );
}

async function TeamCalendar({ today }: { today: string }) {
  const threshold = await getSetting<number>("leave.conflictThreshold", 3);
  const end = addDays(today, 30);
  const leaves = await db.leaveRequest.findMany({
    where: { status: { in: ["APPROVED", "PENDING", "SUPERVISOR_APPROVED"] }, endDate: { gte: new Date(`${today}T00:00:00Z`) }, startDate: { lte: new Date(`${end}T00:00:00Z`) } },
    include: { employee: { select: { firstName: true, lastName: true, department: { select: { name: true } } } }, leaveType: { select: { name: true } } },
    orderBy: { startDate: "asc" },
  });
  const byDay = new Map<string, typeof leaves>();
  for (const l of leaves) {
    for (const d of eachDay(l.startDate.toISOString().slice(0, 10), l.endDate.toISOString().slice(0, 10))) {
      if (d < today || d > end) continue;
      byDay.set(d, [...(byDay.get(d) ?? []), l]);
    }
  }
  const days = [...byDay.keys()].sort();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Who&apos;s off in the next 30 days</CardTitle>
        <CardDescription>Days with more than {threshold} people off from one department are flagged.</CardDescription>
      </CardHeader>
      <CardContent>
        {days.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nobody has leave in the next 30 days.</p>
        ) : (
          <ul className="divide-y">
            {days.map((d) => {
              const list = byDay.get(d)!;
              const perDept = new Map<string, number>();
              list.forEach((l) => perDept.set(l.employee.department.name, (perDept.get(l.employee.department.name) ?? 0) + 1));
              const conflict = [...perDept.entries()].filter(([, n]) => n > threshold);
              return (
                <li key={d} className="grid gap-2 py-3 sm:grid-cols-[140px_1fr]">
                  <div className="text-sm font-medium">
                    {formatManila(d, "EEE, MMM d")}
                    {conflict.length ? (
                      <p className="text-danger mt-1 flex items-center gap-1 text-xs">
                        <TriangleAlert className="size-3.5" /> {conflict.map(([dept, n]) => `${n} from ${dept}`).join(", ")}
                      </p>
                    ) : null}
                  </div>
                  <ul className="flex flex-wrap gap-1.5">
                    {list.map((l) => (
                      <li key={l.id} className="bg-muted rounded-full px-2.5 py-1 text-xs">
                        {l.employee.firstName} {l.employee.lastName} · {l.employee.department.name}
                        {l.status !== "APPROVED" ? <span className="text-warning"> (pending)</span> : null}
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function Balances({ year }: { year: number }) {
  const balances = await db.leaveBalance.findMany({
    where: { year, employee: { deletedAt: null } },
    include: { employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true } }, leaveType: { select: { name: true, code: true } } },
    orderBy: [{ employee: { lastName: "asc" } }, { leaveType: { sortOrder: "asc" } }],
  });
  const approved = await db.leaveRequest.findMany({
    where: { status: "APPROVED", startDate: { gte: new Date(`${year}-01-01T00:00:00Z`) } },
    select: { id: true, employeeId: true, leaveTypeId: true, startDate: true, endDate: true, days: true },
    orderBy: { startDate: "desc" },
    take: 200,
  });
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Balances {year}</CardTitle>
          <OpenYearButton year={year + 1} />
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Entitled</TableHead>
                <TableHead className="text-right">Used</TableHead>
                <TableHead className="text-right">Pending</TableHead>
                <TableHead className="text-right">Available</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {balances.map((b) => {
                const avail = available({ entitled: +b.entitled, carriedOver: +b.carriedOver, adjusted: +b.adjusted, used: +b.used, pending: +b.pending, converted: +b.converted });
                return (
                  <TableRow key={b.id}>
                    <TableCell>
                      <Link className="hover:underline" href={`/admin/hr/employees/${b.employee.id}?tab=leave`}>
                        {b.employee.lastName}, {b.employee.firstName}
                      </Link>
                    </TableCell>
                    <TableCell>{b.leaveType.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {+b.entitled + +b.carriedOver + +b.adjusted}
                      {+b.adjusted ? <span className="text-muted-foreground text-xs"> ({+b.adjusted > 0 ? "+" : ""}{+b.adjusted})</span> : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{+b.used}</TableCell>
                    <TableCell className="text-right tabular-nums">{+b.pending || "—"}</TableCell>
                    <TableCell className={cn("text-right font-medium tabular-nums", avail < 0 && "text-danger")}>{avail}</TableCell>
                    <TableCell className="text-right">
                      <AdjustBalanceButton balanceId={b.id} label={`${b.employee.lastName}, ${b.employee.firstName} · ${b.leaveType.name}`} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Approved leave this year</CardTitle>
          <CardDescription>Cancelling an approved leave restores the balance.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground mb-3 text-sm">{approved.length} approved request(s). The most recent:</p>
          <ul className="divide-y text-sm">
            {approved.slice(0, 15).map((l) => {
              const b = balances.find((x) => x.employeeId === l.employeeId);
              return (
                <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    {b ? `${b.employee.lastName}, ${b.employee.firstName}` : "—"} · {formatManila(l.startDate.toISOString().slice(0, 10), "MMM d")}
                    {l.endDate.getTime() !== l.startDate.getTime() ? ` – ${formatManila(l.endDate.toISOString().slice(0, 10), "MMM d")}` : ""} · {+l.days} day(s)
                  </span>
                  <CancelLeaveButton leaveId={l.id} label="Cancel leave" />
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

function TotalsList({ map }: { map: Map<string, number> }) {
  return (
    <ul className="divide-y text-sm">
      {[...map.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => (
          <li key={k} className="flex justify-between py-2">
            <span>{k}</span>
            <span className="tabular-nums">{v} day(s)</span>
          </li>
        ))}
    </ul>
  );
}

async function Reports({ year }: { year: number }) {
  const start = new Date(`${year}-01-01T00:00:00Z`);
  const end = new Date(`${year}-12-31T00:00:00Z`);
  const [taken, sil] = await Promise.all([
    db.leaveRequest.findMany({
      where: { status: "APPROVED", startDate: { gte: start, lte: end } },
      select: { days: true, leaveType: { select: { name: true } }, employee: { select: { department: { select: { name: true } } } } },
    }),
    db.leaveBalance.findMany({
      where: { year, leaveType: { convertibleToCash: true }, employee: { deletedAt: null } },
      include: { employee: { select: { firstName: true, lastName: true, employeeNo: true } }, leaveType: { select: { name: true } } },
      orderBy: { employee: { lastName: "asc" } },
    }),
  ]);
  const byType = new Map<string, number>();
  const byDept = new Map<string, number>();
  for (const t of taken) {
    byType.set(t.leaveType.name, (byType.get(t.leaveType.name) ?? 0) + +t.days);
    byDept.set(t.employee.department.name, (byDept.get(t.employee.department.name) ?? 0) + +t.days);
  }
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card>
        <CardHeader>
          <CardTitle>Taken by type · {year}</CardTitle>
        </CardHeader>
        <CardContent>{byType.size ? <TotalsList map={byType} /> : <p className="text-muted-foreground text-sm">None.</p>}</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Taken by department · {year}</CardTitle>
        </CardHeader>
        <CardContent>{byDept.size ? <TotalsList map={byDept} /> : <p className="text-muted-foreground text-sm">None.</p>}</CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>SIL conversion list</CardTitle>
          <CardDescription>Unused convertible leave paid out at year end (added to payroll in Stage 7).</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y text-sm">
            {sil.map((b) => {
              const avail = available({ entitled: +b.entitled, carriedOver: +b.carriedOver, adjusted: +b.adjusted, used: +b.used, pending: +b.pending, converted: +b.converted });
              return (
                <li key={b.id} className="flex justify-between gap-2 py-2">
                  <span>
                    {b.employee.lastName}, {b.employee.firstName}
                  </span>
                  <span className="tabular-nums">{Math.max(0, avail)} day(s)</span>
                </li>
              );
            })}
          </ul>
          <StatusBadge status="DRAFT" label="Preview: amounts computed in payroll" className="mt-3" />
        </CardContent>
      </Card>
    </div>
  );
}
