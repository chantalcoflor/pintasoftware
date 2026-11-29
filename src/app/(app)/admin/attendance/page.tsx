import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { cutoffFor, eachDay, formatManila, getCutoff, manilaEndOfDay, manilaStartOfDay, toManilaYmd } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { BiometricImportForm, DecideButtons, KioskControls, PeriodControls } from "@/modules/timekeeping/components/admin-controls";

export const metadata: Metadata = { title: "Attendance" };

const TABS = [
  ["today", "Today"],
  ["timesheets", "Timesheets"],
  ["requests", "Requests"],
  ["import", "Biometric import"],
  ["kiosk", "Kiosk"],
] as const;

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ tab?: string; cutoff?: string }> }) {
  await requireUser({ permission: "attendance.manage", path: "/admin/attendance" });
  const { tab: raw, cutoff } = await searchParams;
  const tab = TABS.some(([k]) => k === raw) ? raw! : "today";
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Attendance</h1>
        <p className="text-muted-foreground text-sm">Punches become timesheets every night; approve them per cut-off before payroll.</p>
      </div>
      <nav aria-label="Attendance sections" className="flex gap-1 overflow-x-auto border-b">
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
      {tab === "today" ? <Today /> : null}
      {tab === "timesheets" ? <Timesheets code={cutoff} /> : null}
      {tab === "requests" ? <Requests /> : null}
      {tab === "import" ? <Import /> : null}
      {tab === "kiosk" ? <Kiosk /> : null}
    </div>
  );
}

async function Today() {
  const today = toManilaYmd();
  const d = new Date(`${today}T00:00:00Z`);
  const [employees, logs, leaves, obs] = await Promise.all([
    db.employee.findMany({
      where: { deletedAt: null, status: { in: ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"] } },
      select: { id: true, firstName: true, lastName: true, schedule: { select: { startTime: true, graceMinutes: true, restDays: true } }, department: { select: { name: true } } },
      orderBy: { lastName: "asc" },
    }),
    db.attendanceLog.findMany({ where: { timestamp: { gte: manilaStartOfDay(today), lte: manilaEndOfDay(today) } }, orderBy: { timestamp: "asc" } }),
    db.leaveRequest.findMany({ where: { status: "APPROVED", startDate: { lte: d }, endDate: { gte: d } }, select: { employeeId: true } }),
    db.officialBusiness.findMany({ where: { status: "APPROVED", date: d }, select: { employeeId: true, location: true } }),
  ]);
  const weekday = ((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const groups: Record<string, Array<{ name: string; dept: string; note?: string }>> = { Present: [], Late: [], "On leave": [], "On field": [], "Rest day": [], Absent: [] };
  for (const e of employees) {
    const name = `${e.lastName}, ${e.firstName}`;
    const first = logs.find((l) => l.employeeId === e.id && l.type === "IN");
    const ob = obs.find((o) => o.employeeId === e.id);
    if (leaves.some((l) => l.employeeId === e.id)) groups["On leave"]!.push({ name, dept: e.department.name });
    else if (first) {
      const [h = 7, m = 0] = (e.schedule?.startTime ?? "07:00").split(":").map(Number);
      const late = first.timestamp.getTime() > manilaStartOfDay(today).getTime() + (h * 60 + m + (e.schedule?.graceMinutes ?? 10)) * 60_000;
      groups[late ? "Late" : "Present"]!.push({ name, dept: e.department.name, note: formatManila(first.timestamp, "h:mm a") });
    } else if (ob) groups["On field"]!.push({ name, dept: e.department.name, note: ob.location });
    else if ((e.schedule?.restDays ?? [7]).includes(weekday)) groups["Rest day"]!.push({ name, dept: e.department.name });
    else groups.Absent!.push({ name, dept: e.department.name });
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Object.entries(groups).map(([label, list]) => (
        <Card key={label}>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              {label} <span className="text-muted-foreground text-sm font-normal tabular-nums">{list.length}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {list.length === 0 ? (
              <p className="text-muted-foreground text-sm">—</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {list.map((p) => (
                  <li key={p.name} className="flex justify-between gap-2">
                    <span className="truncate">{p.name}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">{p.note ?? p.dept}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function Timesheets({ code }: { code?: string }) {
  const today = toManilaYmd();
  const current = getCutoff(today);
  const c = code && /^\d{4}-\d{2}-[AB]$/.test(code) ? cutoffFor(Number(code.slice(0, 4)), Number(code.slice(5, 7)), code.slice(8) as "A" | "B") : current;
  const prev = c.period === "A" ? cutoffFor(c.month === 1 ? c.year - 1 : c.year, c.month === 1 ? 12 : c.month - 1, "B") : cutoffFor(c.year, c.month, "A");
  const next = c.period === "B" ? cutoffFor(c.month === 12 ? c.year + 1 : c.year, c.month === 12 ? 1 : c.month + 1, "A") : cutoffFor(c.year, c.month, "B");
  const days = eachDay(c.start, c.end);
  const [employees, sheets] = await Promise.all([
    db.employee.findMany({
      where: { deletedAt: null, status: { in: ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED"] } },
      select: { id: true, firstName: true, lastName: true },
      orderBy: { lastName: "asc" },
    }),
    db.timesheet.findMany({ where: { date: { gte: new Date(`${c.start}T00:00:00Z`), lte: new Date(`${c.end}T00:00:00Z`) } } }),
  ]);
  const key = (e: string, d: string) => `${e}|${d}`;
  const map = new Map(sheets.map((s) => [key(s.employeeId, s.date.toISOString().slice(0, 10)), s]));
  const locked = sheets.length > 0 && sheets.every((s) => s.lockedAt);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-3">
          Cut-off {c.code}
          <span className="text-muted-foreground text-sm font-normal">
            {formatManila(c.start, "MMM d")} – {formatManila(c.end, "MMM d")} · pay {formatManila(c.payDate, "MMM d")}
          </span>
          {locked ? <span className="bg-success/12 text-success rounded-full px-2 py-0.5 text-xs">Approved and locked</span> : null}
        </CardTitle>
        <CardDescription className="flex gap-3">
          <Link className="underline-offset-4 hover:underline" href={`?tab=timesheets&cutoff=${prev.code}`}>
            ← {prev.code}
          </Link>
          <Link className="underline-offset-4 hover:underline" href={`?tab=timesheets&cutoff=${next.code}`}>
            {next.code} →
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <PeriodControls start={c.start} end={c.end} today={today} />
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-xs">
            <thead className="bg-muted">
              <tr>
                <th className="sticky left-0 z-10 min-w-44 bg-inherit px-2 py-2 text-left">Employee</th>
                {days.map((d) => (
                  <th key={d} className="px-1.5 py-2 font-medium whitespace-nowrap">
                    {formatManila(d, "EEEEE d")}
                  </th>
                ))}
                <th className="px-2 py-2 text-right">Reg h</th>
                <th className="px-2 py-2 text-right">OT h</th>
                <th className="px-2 py-2 text-right">Late m</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => {
                let reg = 0;
                let ot = 0;
                let late = 0;
                return (
                  <tr key={e.id} className="border-t">
                    <td className="bg-card sticky left-0 z-10 px-2 py-1.5 whitespace-nowrap">
                      {e.lastName}, {e.firstName}
                    </td>
                    {days.map((d) => {
                      const s = map.get(key(e.id, d));
                      if (s) {
                        reg += Number(s.hoursRegular) + Number(s.hoursLeave);
                        ot += Number(s.hoursOT);
                        late += s.minutesLate;
                      }
                      const issue = s && (s.exceptions.length > 0 || s.isAbsent);
                      const label = !s ? "" : s.onLeave ? "L" : s.isAbsent ? "A" : s.isRestDay && !Number(s.hoursRegular) ? "R" : Number(s.hoursRegular) ? (+s.hoursRegular).toFixed(1).replace(/\.0$/, "") : "·";
                      return (
                        <td
                          key={d}
                          title={s ? [...s.exceptions, s.minutesLate ? `Late ${s.minutesLate} min` : "", Number(s.hoursOT) ? `OT ${s.hoursOT} h` : ""].filter(Boolean).join(" · ") || undefined : undefined}
                          className={cn("px-1.5 py-1.5 text-center tabular-nums", issue && "bg-danger/12 text-danger font-medium", s?.onLeave && "bg-accent text-accent-foreground")}
                        >
                          {label}
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5 text-right tabular-nums">{reg.toFixed(1)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{ot.toFixed(1)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{late}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-muted-foreground text-xs">
          Hours per day · L leave · A absent · R rest day · red = needs attention (missing punch, unapproved OT). Hover a cell for details.
        </p>
      </CardContent>
    </Card>
  );
}

async function Requests() {
  const include = { employee: { select: { firstName: true, lastName: true } } } as const;
  const [ot, ob, sc, pc] = await Promise.all([
    db.overtimeRequest.findMany({ where: { status: "PENDING" }, include, orderBy: { date: "asc" } }),
    db.officialBusiness.findMany({ where: { status: "PENDING" }, include, orderBy: { date: "asc" } }),
    db.scheduleChange.findMany({ where: { status: "PENDING" }, include, orderBy: { date: "asc" } }),
    db.punchCorrection.findMany({ where: { status: "PENDING" }, include, orderBy: { date: "asc" } }),
  ]);
  const rows = [
    ...ot.map((r) => ({ kind: "OT" as const, id: r.id, who: r.employee, date: r.date, what: `Overtime ${r.startTime}–${r.endTime} (${+r.hours} h)`, why: r.reason })),
    ...ob.map((r) => ({ kind: "OB" as const, id: r.id, who: r.employee, date: r.date, what: `Official business · ${r.location}`, why: r.purpose })),
    ...sc.map((r) => ({ kind: "SCHEDULE" as const, id: r.id, who: r.employee, date: r.date, what: r.makeRestDay ? "Make it a rest day" : `Schedule ${r.startTime}–${r.endTime}`, why: r.reason })),
    ...pc.map((r) => ({ kind: "PUNCH" as const, id: r.id, who: r.employee, date: r.date, what: `Missed time-${r.type === "IN" ? "in" : "out"} at ${r.time}`, why: r.reason })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());
  return (
    <Card>
      <CardContent className="pt-6">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">No requests waiting.</p>
        ) : (
          <ul className="divide-y">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {r.who.lastName}, {r.who.firstName} · {formatManila(r.date.toISOString().slice(0, 10), "EEE MMM d")}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {r.what} · “{r.why}”
                  </p>
                </div>
                <DecideButtons kind={r.kind} id={r.id} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function Import() {
  const m = await db.biometricMapping.findUnique({ where: { name: "default" } });
  const mapping = m?.mapping as { employeeNo: string; timestamp: string; type: string | null } | undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Import from the biometric device</CardTitle>
        <CardDescription>
          Export the attendance log as CSV, then name its columns once; Pinta remembers them. [CONFIRM] device brand and export format.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <BiometricImportForm mapping={mapping ?? null} />
      </CardContent>
    </Card>
  );
}

async function Kiosk() {
  const devices = await db.kioskDevice.findMany({ orderBy: { createdAt: "desc" } });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plant-gate kiosk</CardTitle>
        <CardDescription>Open this page on the gate tablet and register it. Employees clock in with their employee no. and a 4-digit PIN they set under My attendance.</CardDescription>
      </CardHeader>
      <CardContent>
        <KioskControls devices={devices.map((d) => ({ id: d.id, name: d.name, lastSeenAt: d.lastSeenAt ? formatManila(d.lastSeenAt, "MMM d, h:mm a") : null, revoked: Boolean(d.revokedAt) }))} />
      </CardContent>
    </Card>
  );
}
