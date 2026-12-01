import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NotLinked } from "@/components/common/not-linked";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDays, formatManila, toManilaYmd } from "@/lib/dates";
import { ClockCard } from "@/modules/dashboard/components/clock-card";
import { getMyDay } from "@/modules/dashboard/queries";
import { KioskPinForm, TimeRequestForms } from "@/modules/timekeeping/components/request-forms";

export const metadata: Metadata = { title: "My attendance" };

const hm = (h: number) => (h ? `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}` : "—");

export default async function MyAttendancePage() {
  const { user } = await requireUser({ permission: "me.attendance", path: "/me/attendance" });
  if (!user.employeeId) return <NotLinked title="My attendance" />;
  const today = toManilaYmd();
  const from = new Date(`${addDays(today, -14)}T00:00:00Z`);
  const [day, sheets, ot, ob, sc, pc] = await Promise.all([
    getMyDay(user.employeeId),
    db.timesheet.findMany({ where: { employeeId: user.employeeId, date: { gte: from } }, orderBy: { date: "desc" } }),
    db.overtimeRequest.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.officialBusiness.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.scheduleChange.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 5 }),
    db.punchCorrection.findMany({ where: { employeeId: user.employeeId }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const requests = [
    ...ot.map((r) => ({ id: r.id, kind: "Overtime", date: r.date, detail: `${r.startTime}–${r.endTime}`, status: r.status, at: r.createdAt })),
    ...ob.map((r) => ({ id: r.id, kind: "Official business", date: r.date, detail: r.location, status: r.status, at: r.createdAt })),
    ...sc.map((r) => ({ id: r.id, kind: "Schedule change", date: r.date, detail: r.makeRestDay ? "Rest day" : `${r.startTime}–${r.endTime}`, status: r.status, at: r.createdAt })),
    ...pc.map((r) => ({ id: r.id, kind: "Missed punch", date: r.date, detail: `${r.type === "IN" ? "In" : "Out"} ${r.time}`, status: r.status, at: r.createdAt })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const last = day?.punches.at(-1);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My attendance</h1>
        <p className="text-muted-foreground text-sm">Clock in and out, see your hours, and send requests to HR.</p>
      </div>
      <ClockCard clockedIn={day?.clockedIn ?? false} lastPunch={last ? { type: last.type, at: last.at.toISOString(), site: last.site } : null} schedule={null} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Last two weeks</CardTitle>
            <CardDescription>Regular, overtime and night hours from your punches.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {sheets.length === 0 ? (
              <p className="text-muted-foreground text-sm">No timesheets yet. They&apos;re built every night from your punches.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Day</TableHead>
                    <TableHead>In / out</TableHead>
                    <TableHead className="text-right">Reg</TableHead>
                    <TableHead className="text-right">OT</TableHead>
                    <TableHead>Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sheets.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="whitespace-nowrap">{formatManila(t.date.toISOString().slice(0, 10), "EEE MMM d")}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {t.firstIn ? formatManila(t.firstIn, "h:mm a") : "—"} – {t.lastOut ? formatManila(t.lastOut, "h:mm a") : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{hm(Number(t.hoursRegular))}</TableCell>
                      <TableCell className="text-right tabular-nums">{hm(Number(t.hoursOT))}</TableCell>
                      <TableCell className="text-xs">
                        {[t.onLeave && "On leave", t.isRestDay && "Rest day", t.isAbsent && "Absent", t.minutesLate && `Late ${t.minutesLate}m`, ...t.exceptions].filter(Boolean).join(" · ") || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Send a request</CardTitle>
              <CardDescription>Overtime is paid only when approved.</CardDescription>
            </CardHeader>
            <CardContent>
              <TimeRequestForms today={today} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>My requests</CardTitle>
            </CardHeader>
            <CardContent>
              {requests.length === 0 ? (
                <p className="text-muted-foreground text-sm">None yet.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {requests.slice(0, 10).map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                      <span>
                        {r.kind} · {formatManila(r.date.toISOString().slice(0, 10), "MMM d")} · <span className="text-muted-foreground">{r.detail}</span>
                      </span>
                      <StatusBadge status={r.status} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card id="set-kiosk-pin" className="scroll-mt-20">
            <CardHeader>
              <CardTitle>Kiosk PIN</CardTitle>
              <CardDescription>For clocking in on the plant-gate tablet with your employee number.</CardDescription>
            </CardHeader>
            <CardContent>
              <KioskPinForm />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
