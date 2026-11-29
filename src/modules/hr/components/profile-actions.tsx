"use client";

import {
  BadgeCheck,
  Eye,
  FileText,
  KeyRound,
  MoreHorizontal,
  Printer,
  Trash2,
  UserMinus,
  UserPen,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import {
  changeEmploymentAction,
  createLoginAction,
  deleteDocumentAction,
  doNotRegularizeAction,
  generateDocumentAction,
  hardDeleteEmployeeAction,
  regularizeAction,
  resetLoginAction,
  revealSensitiveAction,
  saveEvaluationAction,
  separateAction,
  toggleTaskAction,
  uploadDocumentAction,
  type Result,
} from "../actions";
import { PROBATION_CRITERIA } from "../schemas";

const selectCls = "bg-background h-10 w-full rounded-lg border px-3 text-sm";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Result<unknown>>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        if (r.message) toast.success(r.message);
        after?.();
        router.refresh();
      } else toast.error(r.error ?? "Something went wrong.");
    });
  return { pending, run };
}

type Kind =
  null | "change" | "separate" | "regularize" | "notRegular" | "delete" | "login" | "memo" | "coe";

export function ProfileActions({
  employee,
  options,
  today,
}: {
  employee: {
    id: string;
    employeeNo: string;
    status: string;
    hasLogin: boolean;
    probationEnd: string | null;
    deemedRegular: boolean;
    payBasis: string | null;
    personalEmail: string | null;
  };
  options: {
    departments: Array<{ id: string; name: string }>;
    positions: Array<{ id: string; title: string; departmentId: string }>;
  };
  today: string;
}) {
  const { pending, run } = useRun();
  const router = useRouter();
  const [open, setOpen] = useState<Kind>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const close = () => {
    setOpen(null);
    setForm({});
  };
  const separated = ["RESIGNED", "TERMINATED", "RETIRED"].includes(employee.status);

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      {employee.status === "PROBATIONARY" ? (
        <Button onClick={() => setOpen(employee.deemedRegular ? "regularize" : "regularize")}>
          <BadgeCheck data-icon="inline-start" />{" "}
          {employee.deemedRegular ? "Mark as regular" : "Regularize"}
        </Button>
      ) : null}
      <Button variant="outline" onClick={() => setOpen("change")} disabled={separated}>
        <UserPen data-icon="inline-start" /> Change status, position or pay
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="outline" size="icon" aria-label="More actions" />}
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onClick={() => setOpen("coe")}>
            <FileText /> Certificate of Employment
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setOpen("memo")}>
            <FileText /> Write a memo
          </DropdownMenuItem>
          {employee.status === "PROBATIONARY" ? (
            <DropdownMenuItem onClick={() => setOpen("notRegular")}>
              <FileText /> Do not regularize…
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={() => window.print()}>
            <Printer /> Print 201 summary
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {employee.hasLogin ? (
            <DropdownMenuItem onClick={() => run(() => resetLoginAction(employee.id))}>
              <KeyRound /> Reset login (email a link)
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setOpen("login")}>
              <KeyRound /> Create Pinta login
            </DropdownMenuItem>
          )}
          {!separated ? (
            <DropdownMenuItem onClick={() => setOpen("separate")}>
              <UserMinus /> Separate employee…
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setOpen("delete")}>
            <Trash2 /> Delete record (mistakes only)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Regularize */}
      <Dialog open={open === "regularize"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {employee.deemedRegular ? "Mark as regular" : "Regularize employee"}
            </DialogTitle>
            <DialogDescription>
              {employee.deemedRegular
                ? "Probation ended without a decision, so the employee is already regular by law (Labor Code Art. 296). This records it effective the day after probation ended."
                : "Sets status to Regular, adds a Notice of Regularization to the 201 file, notifies the employee and adds leave that requires regular status."}
            </DialogDescription>
          </DialogHeader>
          {!employee.deemedRegular ? (
            <div className="space-y-1.5">
              <Label htmlFor="reg-date">Effective date</Label>
              <Input
                id="reg-date"
                type="date"
                value={form.date ?? today}
                onChange={(e) => set("date", e.target.value)}
              />
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    regularizeAction(
                      employee.id,
                      employee.deemedRegular ? undefined : (form.date ?? today),
                      employee.deemedRegular,
                    ),
                  close,
                )
              }
            >
              Regularize
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Do not regularize */}
      <Dialog open={open === "notRegular"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Do not regularize</DialogTitle>
            <DialogDescription>
              The written notice must be served on or before the last day of probation (
              {employee.probationEnd ?? "—"}). Probation can&apos;t be extended.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="nr-date">Notice date</Label>
              <Input
                id="nr-date"
                type="date"
                max={employee.probationEnd ?? undefined}
                value={form.date ?? today}
                onChange={(e) => set("date", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="nr-reason">Standards not met</Label>
              <Textarea
                id="nr-reason"
                value={form.reason ?? ""}
                onChange={(e) => set("reason", e.target.value)}
                placeholder="Refer to the standards given at hiring and the month 3 / month 5 evaluations."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run(
                  () => doNotRegularizeAction(employee.id, form.date ?? today, form.reason ?? ""),
                  close,
                )
              }
            >
              Record and generate notice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change status / position / pay */}
      <Dialog open={open === "change"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Change status, position or pay</DialogTitle>
            <DialogDescription>
              Each change is recorded in the employment history with your name and reason.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Status</span>
              <select
                className={selectCls}
                value={form.status ?? ""}
                onChange={(e) => set("status", e.target.value)}
              >
                <option value="">No change</option>
                <option value="REGULAR">Regular</option>
                <option value="CONTRACTUAL">Contractual</option>
                <option value="PROJECT_BASED">Project-based</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Department</span>
              <select
                className={selectCls}
                value={form.departmentId ?? ""}
                onChange={(e) => set("departmentId", e.target.value)}
              >
                <option value="">No change</option>
                {options.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Position</span>
              <select
                className={selectCls}
                value={form.positionId ?? ""}
                onChange={(e) => set("positionId", e.target.value)}
              >
                <option value="">No change</option>
                {options.positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} · {options.departments.find((d) => d.id === p.departmentId)?.name}
                  </option>
                ))}
              </select>
            </label>
            {employee.payBasis !== null ? (
              <>
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-2 text-sm leading-none font-medium">Pay basis</span>
                  <select
                    className={selectCls}
                    value={form.payBasis ?? ""}
                    onChange={(e) => set("payBasis", e.target.value)}
                  >
                    <option value="">No change</option>
                    <option value="HOURLY">Hourly</option>
                    <option value="DAILY">Daily</option>
                    <option value="MONTHLY">Monthly</option>
                  </select>
                </label>
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-2 text-sm leading-none font-medium">New rate (₱)</span>
                  <Input
                    inputMode="decimal"
                    value={form.rate ?? ""}
                    onChange={(e) => set("rate", e.target.value)}
                    disabled={!form.payBasis}
                  />
                </label>
              </>
            ) : null}
            <label className="block space-y-1.5">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Effective date</span>
              <Input
                type="date"
                value={form.effectiveDate ?? today}
                onChange={(e) => set("effectiveDate", e.target.value)}
              />
            </label>
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Reason</span>
              <Textarea
                value={form.reason ?? ""}
                onChange={(e) => set("reason", e.target.value)}
                placeholder="e.g. Promotion after annual review"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    changeEmploymentAction({
                      employeeId: employee.id,
                      effectiveDate: form.effectiveDate ?? today,
                      reason: form.reason ?? "",
                      status: (form.status || undefined) as "REGULAR" | undefined,
                      departmentId: form.departmentId || undefined,
                      positionId: form.positionId || undefined,
                      payBasis: (form.payBasis || undefined) as "HOURLY" | undefined,
                      rate: form.rate || undefined,
                    }),
                  close,
                )
              }
            >
              Save change
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Separate */}
      <Dialog open={open === "separate"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Separate employee</DialogTitle>
            <DialogDescription>
              The record is kept (moved to the Separated tab). A clearance checklist is created and
              the login is deactivated on the last working day.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Reason</span>
              <select
                className={selectCls}
                value={form.reason ?? "RESIGNATION"}
                onChange={(e) => set("reason", e.target.value)}
              >
                <option value="RESIGNATION">Resignation</option>
                <option value="END_OF_CONTRACT">End of contract</option>
                <option value="TERMINATION_JUST_CAUSE">Termination (just cause)</option>
                <option value="TERMINATION_AUTHORIZED_CAUSE">Termination (authorized cause)</option>
                <option value="RETIREMENT">Retirement</option>
                <option value="DECEASED">Deceased</option>
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Last working day</span>
              <Input
                type="date"
                value={form.lastWorkingDay ?? today}
                onChange={(e) => set("lastWorkingDay", e.target.value)}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Notice received / served</span>
              <Input
                type="date"
                value={form.notice ?? ""}
                onChange={(e) => set("notice", e.target.value)}
              />
            </label>
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="flex items-center gap-2 text-sm leading-none font-medium">Remarks</span>
              <Textarea
                value={form.remarks ?? ""}
                onChange={(e) => set("remarks", e.target.value)}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    separateAction({
                      employeeId: employee.id,
                      reason: (form.reason ?? "RESIGNATION") as "RESIGNATION",
                      lastWorkingDay: form.lastWorkingDay ?? today,
                      noticeReceivedOn: form.notice || undefined,
                      remarks: form.remarks,
                    }),
                  close,
                )
              }
            >
              Separate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hard delete */}
      <Dialog open={open === "delete"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this record?</DialogTitle>
            <DialogDescription>
              Only for records created by mistake. It can&apos;t be undone, and it&apos;s blocked
              once there&apos;s payroll history. Type the employee number{" "}
              <strong className="font-mono">{employee.employeeNo}</strong> to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={form.confirm ?? ""}
            onChange={(e) => set("confirm", e.target.value)}
            aria-label="Employee number"
          />
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || form.confirm !== employee.employeeNo}
              onClick={() =>
                run(
                  () => hardDeleteEmployeeAction(employee.id, form.confirm ?? ""),
                  () => router.push("/admin/hr/employees"),
                )
              }
            >
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create login */}
      <Dialog open={open === "login"} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Pinta login</DialogTitle>
            <DialogDescription>
              Username is the employee number. A temporary password is emailed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="login-email">Email</Label>
            <Input
              id="login-email"
              type="email"
              value={form.email ?? employee.personalEmail ?? ""}
              onChange={(e) => set("email", e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const r = await createLoginAction(
                    employee.id,
                    form.email ?? employee.personalEmail ?? "",
                  );
                  if (r.ok && r.data)
                    toast.info(`Temporary password: ${r.data.tempPassword}`, { duration: 20000 });
                  return r;
                }, close)
              }
            >
              Create login
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* COE / Memo */}
      <Dialog open={open === "coe" || open === "memo"} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{open === "coe" ? "Certificate of Employment" : "Memo"}</DialogTitle>
            <DialogDescription>
              The PDF is generated on CPPMI letterhead and saved to the 201 file.
            </DialogDescription>
          </DialogHeader>
          {open === "coe" ? (
            <div className="space-y-1.5">
              <Label htmlFor="coe-purpose">Purpose</Label>
              <Input
                id="coe-purpose"
                value={form.purpose ?? ""}
                onChange={(e) => set("purpose", e.target.value)}
                placeholder="e.g. bank loan application"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="memo-subject">Subject</Label>
                <Input
                  id="memo-subject"
                  value={form.subject ?? ""}
                  onChange={(e) => set("subject", e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="memo-message">Message</Label>
                <Textarea
                  id="memo-message"
                  rows={6}
                  value={form.message ?? ""}
                  onChange={(e) => set("message", e.target.value)}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={pending || (open === "memo" && !(form.subject && form.message))}
              onClick={() =>
                run(async () => {
                  const r = await generateDocumentAction(
                    open === "coe" ? "COE" : "MEMO",
                    employee.id,
                    form,
                  );
                  if (r.ok && r.data) window.open(`/api/files/${r.data.uploadId}`, "_blank");
                  return r;
                }, close)
              }
            >
              Generate PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RevealButton({ employeeId }: { employeeId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await revealSensitiveAction(employeeId);
          router.push(`?tab=overview&reveal=1`);
        })
      }
    >
      <Eye data-icon="inline-start" /> Reveal (logged)
    </Button>
  );
}

export function DocumentUpload({ employeeId }: { employeeId: string }) {
  const { pending, run } = useRun();
  return (
    <form
      className="grid gap-3 rounded-xl border border-dashed p-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
      action={(fd) => run(() => uploadDocumentAction(fd))}
    >
      <input type="hidden" name="employeeId" value={employeeId} />
      <div className="space-y-1.5">
        <Label htmlFor="doc-type">Type</Label>
        <select id="doc-type" name="type" className={selectCls} defaultValue="CONTRACT">
          {[
            ["RESUME", "Resume"],
            ["CONTRACT", "Contract"],
            ["NBI", "NBI clearance"],
            ["MEDICAL", "Medical"],
            ["ID", "Government ID"],
            ["TOR", "Transcript / diploma"],
            ["BIRTH_CERT", "Birth certificate"],
            ["MEMO", "Memo"],
            ["EVALUATION", "Evaluation"],
            ["OTHER", "Other"],
          ].map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="doc-file">File (PDF or image, up to 10 MB)</Label>
        <Input id="doc-file" name="file" type="file" accept="application/pdf,image/*" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="doc-exp">Expires (NBI, medical)</Label>
        <Input id="doc-exp" name="expiresAt" type="date" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Uploading…" : "Upload"}
      </Button>
    </form>
  );
}

export function DeleteDocumentButton({ documentId }: { documentId: string }) {
  const { pending, run } = useRun();
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label="Remove document"
      disabled={pending}
      onClick={() =>
        confirm("Remove this document from the 201 file?") &&
        run(() => deleteDocumentAction(documentId))
      }
    >
      <Trash2 />
    </Button>
  );
}

export function TaskCheckbox({
  kind,
  taskId,
  done,
  label,
}: {
  kind: "onboarding" | "offboarding";
  taskId: string;
  done: boolean;
  label: string;
}) {
  const { pending, run } = useRun();
  return (
    <label className="flex min-h-10 items-center gap-3 text-sm">
      <Checkbox
        checked={done}
        disabled={pending}
        onCheckedChange={(v) => run(() => toggleTaskAction(kind, taskId, Boolean(v)))}
      />
      <span className={done ? "text-muted-foreground line-through" : ""}>{label}</span>
    </label>
  );
}

export function EvaluationForm({ employeeId, today }: { employeeId: string; today: string }) {
  const { pending, run } = useRun();
  const [month, setMonth] = useState("3");
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comments, setComments] = useState("");
  const [rec, setRec] = useState("");
  const avg = Object.values(scores).length
    ? Object.values(scores).reduce((a, b) => a + b, 0) / Object.values(scores).length
    : 0;
  return (
    <div className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block space-y-1.5">
          <span className="flex items-center gap-2 text-sm leading-none font-medium">Evaluation</span>
          <select className={selectCls} value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="3">Month 3</option>
            <option value="5">Month 5</option>
            <option value="6">Final (month 6)</option>
          </select>
        </label>
        <p className="pb-2 text-sm text-muted-foreground">
          Average: {avg ? avg.toFixed(2) : "—"} / 5
        </p>
      </div>
      <div className="divide-y rounded-lg border">
        {PROBATION_CRITERIA.map((c) => (
          <div key={c} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="text-sm">{c}</span>
            <div className="flex gap-1" role="radiogroup" aria-label={c}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={scores[c] === n}
                  onClick={() => setScores((s) => ({ ...s, [c]: n }))}
                  className={`size-9 rounded-md border text-sm ${scores[c] === n ? "border-secondary bg-secondary text-secondary-foreground" : "hover:bg-muted"}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Textarea
        value={comments}
        onChange={(e) => setComments(e.target.value)}
        placeholder="Comments, strengths and areas to improve"
      />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block space-y-1.5">
          <span className="flex items-center gap-2 text-sm leading-none font-medium">Recommendation</span>
          <select className={selectCls} value={rec} onChange={(e) => setRec(e.target.value)}>
            <option value="">—</option>
            <option value="REGULARIZE">Regularize</option>
            <option value="DO_NOT_REGULARIZE">Do not regularize</option>
          </select>
        </label>
        <Button
          disabled={pending || Object.keys(scores).length < PROBATION_CRITERIA.length}
          onClick={() =>
            run(
              () =>
                saveEvaluationAction({
                  employeeId,
                  month: Number(month),
                  evaluatedOn: today,
                  scores: PROBATION_CRITERIA.map((criterion) => ({
                    criterion,
                    score: scores[criterion]!,
                  })),
                  comments,
                  recommendation: (rec || null) as "REGULARIZE" | null,
                }),
              () => {
                setScores({});
                setComments("");
                setRec("");
              },
            )
          }
        >
          Save evaluation
        </Button>
      </div>
    </div>
  );
}
