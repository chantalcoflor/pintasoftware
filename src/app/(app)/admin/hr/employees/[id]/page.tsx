import { FileText, ShieldAlert, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StatusBadge } from "@/components/common/status-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { can, canViewEmployee, requireUser } from "@/lib/auth/permissions";
import { diffDays, formatManila, toManilaYmd } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  DeleteDocumentButton,
  DocumentUpload,
  EvaluationForm,
  ProfileActions,
  RevealButton,
  TaskCheckbox,
} from "@/modules/hr/components/profile-actions";
import { getEmployeeProfile, getFormOptions } from "@/modules/hr/queries";
import { probationMilestones } from "@/modules/hr/rules";

export const metadata: Metadata = { title: "Employee" };

const TABS = [
  ["overview", "Overview"],
  ["documents", "201 file"],
  ["history", "Employment history"],
  ["attendance", "Attendance"],
  ["leave", "Leave"],
  ["payroll", "Payroll"],
  ["assets", "Assets issued"],
  ["evaluations", "Evaluations"],
  ["notes", "Notes"],
] as const;

const DOC_LABEL: Record<string, string> = {
  RESUME: "Resume",
  CONTRACT: "Contract",
  NBI: "NBI clearance",
  MEDICAL: "Medical",
  ID: "Government ID",
  TOR: "Transcript / diploma",
  BIRTH_CERT: "Birth certificate",
  MEMO: "Memo",
  EVALUATION: "Evaluation",
  OTHER: "Other",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children ?? "—"}</dd>
    </div>
  );
}

const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const fmtDate = (d: Date | string | null | undefined) =>
  d ? formatManila(typeof d === "string" ? d : d.toISOString().slice(0, 10)) : "—";

export default async function EmployeeProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; reveal?: string }>;
}) {
  const { id } = await params;
  const { tab: rawTab, reveal } = await searchParams;
  const { user } = await requireUser({
    permission: ["hr.view", "hr.manage", "hr.crewList"],
    path: `/admin/hr/employees/${id}`,
  });
  if (!(await canViewEmployee(user, id))) notFound();
  const e = await getEmployeeProfile(id, user, reveal === "1");
  if (!e) notFound();
  const tab = TABS.some(([k]) => k === rawTab) ? rawTab! : "overview";
  const manage = can(user, "hr.manage");
  const today = toManilaYmd();
  const opts = manage ? await getFormOptions() : null;
  const initials = `${e.firstName[0] ?? ""}${e.lastName[0] ?? ""}`;
  const expiring = e.documents.filter(
    (d) => d.expiresAt && diffDays(today, ymd(d.expiresAt)!) <= 30,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar className="size-16">
            {e.photoUploadId ? <AvatarImage src={`/api/files/${e.photoUploadId}`} alt="" /> : null}
            <AvatarFallback className="text-lg">{initials}</AvatarFallback>
          </Avatar>
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              {e.lastName}, {e.firstName} {e.middleName ? `${e.middleName.charAt(0)}.` : ""}{" "}
              {e.suffix ?? ""}
            </h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{e.employeeNo}</span> ·{" "}
              {e.position?.title ?? "No position"} · {e.department.name}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <StatusBadge status={e.status} />
              <span className="text-muted-foreground">
                {e.tenureLabel} with CPPMI{e.dateHiredEstimated ? " (est.)" : ""}
              </span>
              {e.isApplicatorField ? (
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Field crew</span>
              ) : null}
            </div>
          </div>
        </div>
        {manage && opts ? (
          <ProfileActions
            employee={{
              id: e.id,
              employeeNo: e.employeeNo,
              status: e.status,
              hasLogin: Boolean(e.user),
              probationEnd: e.probationEndYmd,
              deemedRegular: e.deemedRegular,
              payBasis: e.salary ? e.payBasis : null,
              personalEmail: e.personalEmail,
            }}
            options={{ departments: opts.departments, positions: opts.positions }}
            today={today}
          />
        ) : null}
      </div>

      {e.deemedRegular ? (
        <div role="alert" className="flex gap-2 rounded-xl bg-danger/10 p-4 text-sm text-danger">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          Probation ended on {fmtDate(e.probationEndYmd)} with no decision. By law the employee is
          now regular. Use “Mark as regular” to record it.
        </div>
      ) : null}
      {expiring.length ? (
        <div className="flex gap-2 rounded-xl bg-warning/10 p-4 text-sm text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          {expiring
            .map(
              (d) =>
                `${DOC_LABEL[d.type]} ${diffDays(today, ymd(d.expiresAt)!) < 0 ? "expired" : "expires"} ${fmtDate(d.expiresAt)}`,
            )
            .join(" · ")}
        </div>
      ) : null}

      <nav
        aria-label="Profile sections"
        className="flex gap-1 overflow-x-auto border-b print:hidden"
      >
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`?tab=${k}`}
            aria-current={k === tab ? "page" : undefined}
            className={cn(
              "-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap",
              k === tab
                ? "border-primary font-medium"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Personal</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                <Row label="Nickname">{e.nickname}</Row>
                <Row label="Birth date">{fmtDate(e.birthDateYmd)}</Row>
                <Row label="Sex / civil status">
                  {[e.sex, e.civilStatus]
                    .filter(Boolean)
                    .map((x) => x!.charAt(0) + x!.slice(1).toLowerCase())
                    .join(" · ") || "—"}
                </Row>
                <Row label="Address">{e.address}</Row>
                <Row label="Mobile">{e.mobile}</Row>
                <Row label="Personal email">{e.personalEmail}</Row>
                <Row label="Emergency contact">
                  {e.emergencyContactName
                    ? `${e.emergencyContactName} (${e.emergencyContactRelation ?? "—"}) · ${e.emergencyContactPhone ?? ""}`
                    : "—"}
                </Row>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Employment</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="divide-y">
                <Row label="Date hired">
                  {fmtDate(e.dateHiredYmd)}
                  {e.dateHiredEstimated ? (
                    <span className="ml-2 text-xs font-medium text-warning">
                      Estimated: enter the real date
                    </span>
                  ) : null}
                </Row>
                {e.status === "PROBATIONARY" && e.probationEndYmd ? (
                  <Row label="Probation">
                    <ul className="space-y-0.5">
                      {probationMilestones(e.dateHiredYmd, e.probationEndYmd).map((m) => (
                        <li key={m.key} className={m.date < today ? "text-muted-foreground" : ""}>
                          {m.label}: {fmtDate(m.date)}
                        </li>
                      ))}
                    </ul>
                  </Row>
                ) : null}
                <Row label="Regularized">{fmtDate(e.regularizationDate)}</Row>
                <Row label="Supervisor">
                  {e.supervisor ? (
                    <Link
                      className="hover:underline"
                      href={`/admin/hr/employees/${e.supervisor.id}`}
                    >
                      {e.supervisor.firstName} {e.supervisor.lastName}
                    </Link>
                  ) : (
                    "—"
                  )}
                </Row>
                <Row label="Schedule">{e.schedule?.name}</Row>
                {e.salary ? (
                  <Row label="Pay">
                    {e.salary.monthly !== null
                      ? `${formatPHP(e.salary.monthly)} / month`
                      : e.salary.daily !== null
                        ? `${formatPHP(e.salary.daily)} / day`
                        : e.salary.hourly !== null
                          ? `${formatPHP(e.salary.hourly)} / hour`
                          : "—"}
                    {e.taxExempt ? " · minimum wage earner" : ""}
                  </Row>
                ) : null}
                <Row label="Pinta login">
                  {e.user
                    ? `${e.user.username} · ${e.user.roleKey.replace("_", " ").toLowerCase()}${e.user.isActive ? "" : " · deactivated"}`
                    : "None"}
                </Row>
                {e.separationDate ? (
                  <Row label="Separated">{`${fmtDate(e.separationDate)} · ${e.separationReason?.replace(/_/g, " ").toLowerCase()}`}</Row>
                ) : null}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Government IDs and bank</CardTitle>
              {e.sensitive.canReveal && !e.sensitive.revealed ? (
                <RevealButton employeeId={e.id} />
              ) : null}
            </CardHeader>
            <CardContent>
              <dl className="divide-y font-mono">
                <Row label="TIN">{e.sensitive.tin}</Row>
                <Row label="SSS">{e.sensitive.sss}</Row>
                <Row label="PhilHealth">{e.sensitive.philhealth}</Row>
                <Row label="Pag-IBIG">{e.sensitive.pagibig}</Row>
                <Row label="Bank">{`${e.bankName ?? "—"} · ${e.sensitive.bankAccount}`}</Row>
              </dl>
              {e.sensitive.revealed ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Shown because you chose Reveal. This view was logged.
                </p>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                {e.offboardingTasks.length ? "Clearance" : "Onboarding checklist"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {(e.offboardingTasks.length ? e.offboardingTasks : e.onboardingTasks).map((t) =>
                manage ? (
                  <TaskCheckbox
                    key={t.id}
                    kind={e.offboardingTasks.length ? "offboarding" : "onboarding"}
                    taskId={t.id}
                    done={Boolean(t.doneAt)}
                    label={t.title}
                  />
                ) : (
                  <p key={t.id} className="py-1 text-sm">
                    {t.doneAt ? "✓" : "○"} {t.title}
                  </p>
                ),
              )}
              {!e.onboardingTasks.length && !e.offboardingTasks.length ? (
                <p className="text-sm text-muted-foreground">No checklist.</p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "documents" ? (
        <div className="space-y-4">
          {manage ? <DocumentUpload employeeId={e.id} /> : null}
          {e.documents.length === 0 ? (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              No documents in the 201 file yet.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {e.documents.map((d) => {
                const exp = ymd(d.expiresAt);
                const left = exp ? diffDays(today, exp) : null;
                return (
                  <Card key={d.id} className="gap-2 py-4">
                    <CardContent className="flex items-start gap-3 px-4">
                      <FileText className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <a
                          href={`/api/files/${d.upload.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block truncate font-medium hover:underline"
                        >
                          {d.title ?? DOC_LABEL[d.type]}
                        </a>
                        <p className="truncate text-xs text-muted-foreground">
                          {d.upload.originalName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Added {fmtDate(d.createdAt)}
                          {exp ? (
                            <span
                              className={
                                left !== null && left < 0
                                  ? "text-danger"
                                  : left !== null && left <= 30
                                    ? "text-warning"
                                    : ""
                              }
                            >
                              {" "}
                              · {left !== null && left < 0 ? "expired" : "expires"} {fmtDate(exp)}
                            </span>
                          ) : null}
                        </p>
                      </div>
                      {manage ? <DeleteDocumentButton documentId={d.id} /> : null}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === "history" ? (
        <ol className="relative space-y-4 border-l pl-6">
          {e.history.map((h) => (
            <li key={h.id} className="relative">
              <span className="absolute top-1.5 -left-[29px] size-3 rounded-full bg-primary ring-4 ring-[var(--background)]" />
              <p className="text-sm font-medium">
                {h.type.charAt(0) + h.type.slice(1).toLowerCase()} · {fmtDate(h.effectiveDate)}
              </p>
              {h.after ? (
                <p className="text-xs text-muted-foreground">
                  {Object.entries(h.after as Record<string, unknown>)
                    .map(
                      ([k, v]) =>
                        `${k}: ${k.toLowerCase().includes("centavos") && typeof v === "number" ? formatPHP(v) : String(v)}`,
                    )
                    .join(" · ")}
                </p>
              ) : null}
              {h.reason ? <p className="text-sm">{h.reason}</p> : null}
            </li>
          ))}
          {e.history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No history yet.</p>
          ) : null}
        </ol>
      ) : null}

      {tab === "attendance" ? (
        <Card>
          <CardContent className="pt-6">
            {e.attendanceLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No punches yet. Timekeeping arrives in Stage 6.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Site</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {e.attendanceLogs.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>{formatManila(a.timestamp, "MMM d, h:mm a")}</TableCell>
                      <TableCell>{a.type}</TableCell>
                      <TableCell>{a.source.toLowerCase()}</TableCell>
                      <TableCell>{a.siteName ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "leave" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Balances {today.slice(0, 4)}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {e.leaveBalances.map((b) => (
                <div key={b.id} className="flex justify-between">
                  <span>{b.leaveType.name}</span>
                  <span className="tabular-nums">
                    {Number(b.entitled) +
                      Number(b.carriedOver) +
                      Number(b.adjusted) -
                      Number(b.used)}{" "}
                    left · {Number(b.used)} used
                  </span>
                </div>
              ))}
              {e.leaveBalances.length === 0 ? <p className="text-muted-foreground">None.</p> : null}
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead className="text-right">Days</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {e.leaveRequests.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>{l.leaveType.name}</TableCell>
                      <TableCell>
                        {fmtDate(l.startDate)}
                        {l.endDate.getTime() !== l.startDate.getTime()
                          ? ` – ${fmtDate(l.endDate)}`
                          : ""}
                      </TableCell>
                      <TableCell className="text-right">{Number(l.days)}</TableCell>
                      <TableCell>
                        <StatusBadge status={l.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === "payroll" ? (
        <Card>
          <CardContent className="pt-6">
            {!e.salary ? (
              <p className="text-sm text-muted-foreground">
                Payroll details are visible to HR and payroll only.
              </p>
            ) : e.payslips.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No payslips yet. Payroll arrives in Stage 7.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cut-off</TableHead>
                    <TableHead>Pay date</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {e.payslips.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>{p.run.period.code}</TableCell>
                      <TableCell>{fmtDate(p.run.period.payDate)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPHP(p.grossCentavos)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPHP(p.netCentavos)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "assets" ? (
        <Card>
          <CardContent className="pt-6">
            {e.assets.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No PPE, tools or devices recorded. Asset tracking is part of Stage 13.
              </p>
            ) : (
              <ul className="divide-y text-sm">
                {e.assets.map((a) => (
                  <li key={a.id} className="flex justify-between py-2">
                    <span>
                      {a.asset.name} <span className="text-muted-foreground">({a.asset.tag})</span>
                    </span>
                    <span className="text-muted-foreground">
                      Issued {fmtDate(a.issuedOn)}
                      {a.returnedOn ? ` · returned ${fmtDate(a.returnedOn)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "evaluations" ? (
        <div className="space-y-4">
          {manage && e.status === "PROBATIONARY" ? (
            <EvaluationForm employeeId={e.id} today={today} />
          ) : null}
          {e.evaluations.map((ev) => (
            <Card key={ev.id}>
              <CardHeader>
                <CardTitle className="text-base">
                  {ev.month === 6 ? "Final decision" : `Month ${ev.month} evaluation`} ·{" "}
                  {fmtDate(ev.evaluatedOn)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {ev.averageScore ? (
                  <p>Average score: {Number(ev.averageScore).toFixed(2)} / 5</p>
                ) : null}
                {ev.recommendation ? (
                  <p>
                    Recommendation:{" "}
                    <StatusBadge
                      status={ev.recommendation === "REGULARIZE" ? "APPROVED" : "REJECTED"}
                      label={ev.recommendation.replace(/_/g, " ").toLowerCase()}
                    />
                  </p>
                ) : null}
                {ev.comments ? <p className="whitespace-pre-line">{ev.comments}</p> : null}
              </CardContent>
            </Card>
          ))}
          {e.evaluations.length === 0 && !(manage && e.status === "PROBATIONARY") ? (
            <p className="text-sm text-muted-foreground">No evaluations.</p>
          ) : null}
        </div>
      ) : null}

      {tab === "notes" ? (
        <Card>
          <CardHeader>
            <CardTitle>Confidential notes</CardTitle>
          </CardHeader>
          <CardContent>
            {e.notes === null ? (
              <p className="text-sm text-muted-foreground">Only HR can see notes.</p>
            ) : (
              <p className="text-sm whitespace-pre-line">{e.notes || "No notes."}</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
