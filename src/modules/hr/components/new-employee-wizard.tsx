"use client";

import { Check, ChevronLeft, ChevronRight, Copy, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import { markApplicantHiredAction } from "@/modules/hr/recruitment-actions";
import { createEmployeeAction } from "../actions";
import { dailyEquivalentCentavos, defaultProbationEnd, validateProbationEnd } from "../rules";

type Opt = {
  id: string;
  name?: string;
  title?: string;
  departmentId?: string;
  firstName?: string;
  lastName?: string;
  isDefault?: boolean;
};

const STEPS = [
  "Personal",
  "Employment",
  "Compensation",
  "Government IDs",
  "201 documents",
  "Account",
] as const;

const selectCls = "bg-background h-10 w-full rounded-lg border px-3 text-sm";

function Field({
  label,
  error,
  hint,
  children,
  className,
}: {
  label: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const autoId = React.useId();
  const child = React.isValidElement<{ id?: string }>(children) ? children : null;
  const id = child?.props.id ?? autoId;
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {child ? React.cloneElement(child, { id }) : children}
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function NewEmployeeWizard({
  departments,
  positions,
  schedules,
  supervisors,
  roles,
  minimumDailyCentavos,
  today,
  prefill,
  applicantId,
}: {
  departments: Opt[];
  positions: Opt[];
  schedules: Opt[];
  supervisors: Opt[];
  roles: Array<{ key: string; label: string }>;
  minimumDailyCentavos: number | null;
  today: string;
  /** From recruitment: "Convert to employee" (Stage 13) */
  prefill?: { firstName?: string; lastName?: string; mobile?: string; personalEmail?: string; departmentId?: string };
  applicantId?: string;
}) {
  const [step, setStep] = useState(0);
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{
    id: string;
    employeeNo: string;
    tempPassword?: string;
  } | null>(null);
  const [f, setF] = useState({
    lastName: "",
    firstName: "",
    middleName: "",
    suffix: "",
    nickname: "",
    birthDate: "",
    sex: "",
    civilStatus: "",
    address: "",
    mobile: "",
    personalEmail: "",
    emergencyContactName: "",
    emergencyContactRelation: "",
    emergencyContactPhone: "",
    departmentId: "",
    positionId: "",
    supervisorId: "",
    scheduleId: schedules.find((s) => s.isDefault)?.id ?? "",
    status: "PROBATIONARY",
    dateHired: today,
    probationEndDate: "",
    isApplicatorField: false,
    payBasis: "HOURLY",
    rate: "",
    allowancePerCutoff: "",
    taxExempt: false,
    tin: "",
    sss: "",
    philhealth: "",
    pagibig: "",
    bankName: "",
    bankAccount: "",
    createAccount: true,
    email: "",
    roleKey: "APPLICATOR",
    ...prefill,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const probationDefault = f.dateHired ? defaultProbationEnd(f.dateHired) : "";
  const probationEnd = f.probationEndDate || probationDefault;
  const probationError =
    f.status === "PROBATIONARY" && f.dateHired && probationEnd
      ? validateProbationEnd(f.dateHired, probationEnd)
      : null;
  const rateCentavos = Math.round(Number(f.rate || 0) * 100);
  const daily = rateCentavos
    ? dailyEquivalentCentavos(f.payBasis as "MONTHLY" | "DAILY" | "HOURLY", rateCentavos)
    : 0;
  const belowMin = minimumDailyCentavos !== null && daily > 0 && daily < minimumDailyCentavos;
  const deptPositions = useMemo(
    () => positions.filter((p) => p.departmentId === f.departmentId),
    [positions, f.departmentId],
  );

  const stepValid = (): string | null => {
    if (step === 0 && (!f.lastName.trim() || !f.firstName.trim()))
      return "Enter the first and last name.";
    if (step === 1 && !f.departmentId) return "Pick a department.";
    if (step === 1 && probationError) return probationError;
    if (step === 2 && !(Number(f.rate) > 0)) return "Enter the pay rate.";
    if (step === 5 && f.createAccount && !f.email.trim())
      return "Enter an email for the Pinta login, or untick “Create a Pinta login”.";
    return null;
  };
  const next = () => {
    const err = stepValid();
    if (err) return toast.error(err);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const submit = () => {
    const err = stepValid();
    if (err) return toast.error(err);
    start(async () => {
      const r = await createEmployeeAction({
        personal: {
          lastName: f.lastName,
          firstName: f.firstName,
          middleName: f.middleName,
          suffix: f.suffix,
          nickname: f.nickname,
          birthDate: f.birthDate,
          sex: (f.sex || null) as "MALE" | "FEMALE" | null,
          civilStatus: (f.civilStatus || null) as "SINGLE" | null,
          address: f.address,
          mobile: f.mobile,
          personalEmail: f.personalEmail,
          emergencyContactName: f.emergencyContactName,
          emergencyContactRelation: f.emergencyContactRelation,
          emergencyContactPhone: f.emergencyContactPhone,
        },
        employment: {
          departmentId: f.departmentId,
          positionId: f.positionId,
          supervisorId: f.supervisorId,
          scheduleId: f.scheduleId,
          status: f.status as "PROBATIONARY",
          dateHired: f.dateHired,
          probationEndDate: f.status === "PROBATIONARY" ? probationEnd : "",
          isApplicatorField: f.isApplicatorField,
        },
        compensation: {
          payBasis: f.payBasis as "HOURLY",
          rate: f.rate,
          allowancePerCutoff: f.allowancePerCutoff,
          taxExempt: f.taxExempt,
        },
        government: {
          tin: f.tin,
          sss: f.sss,
          philhealth: f.philhealth,
          pagibig: f.pagibig,
          bankName: f.bankName,
          bankAccount: f.bankAccount,
        },
        account: { createAccount: f.createAccount, email: f.email, roleKey: f.roleKey },
      });
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        toast.error(r.error ?? "Couldn't save.");
        const first = Object.keys(r.fieldErrors ?? {})[0] ?? "";
        const idx = ["personal", "employment", "compensation", "government", "", "account"].indexOf(
          first.split(".")[0] ?? "",
        );
        if (idx >= 0) setStep(idx);
        return;
      }
      setDone(r.data!);
      if (applicantId) await markApplicantHiredAction(applicantId, r.data!.id);
      toast.success(r.message ?? "Employee added.");
    });
  };

  if (done) {
    return (
      <Card>
        <CardContent className="space-y-4 py-8 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-success/15 text-success">
            <Check />
          </div>
          <h2 className="text-xl font-semibold">
            {f.firstName} {f.lastName} is in Pinta
          </h2>
          <p className="text-sm text-muted-foreground">
            Employee no. <strong className="font-mono text-foreground">{done.employeeNo}</strong>.
            An onboarding checklist was created.
          </p>
          {done.tempPassword ? (
            <div className="mx-auto max-w-sm rounded-lg bg-muted p-3 text-left text-sm">
              <p className="font-medium">Temporary password (shown once, also emailed)</p>
              <div className="mt-1 flex items-center justify-between gap-2 font-mono">
                {done.tempPassword}
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Copy password"
                  onClick={() => void navigator.clipboard.writeText(done.tempPassword!)}
                >
                  <Copy />
                </Button>
              </div>
            </div>
          ) : null}
          <div className="flex justify-center gap-2">
            <Button variant="outline" render={<Link href="/admin/hr/employees" />}>
              Back to list
            </Button>
            <Button render={<Link href={`/admin/hr/employees/${done.id}?tab=documents`} />}>
              Open 201 file
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <ol className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => (i < step ? setStep(i) : undefined)}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm whitespace-nowrap",
                i === step
                  ? "bg-accent font-medium text-accent-foreground"
                  : i < step
                    ? "hover:bg-muted"
                    : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full border text-xs",
                  i < step && "border-primary bg-primary text-primary-foreground",
                )}
              >
                {i < step ? <Check className="size-3.5" /> : i + 1}
              </span>
              {s}
            </button>
          </li>
        ))}
      </ol>

      <Card>
        <CardContent className="space-y-6 py-6">
          <h2 className="text-lg font-semibold">
            {step + 1}. {STEPS[step]}
          </h2>

          {step === 0 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Last name" error={errors["personal.lastName"]}>
                <Input
                  value={f.lastName}
                  onChange={(e) => set("lastName", e.target.value)}
                  autoFocus
                />
              </Field>
              <Field label="First name" error={errors["personal.firstName"]}>
                <Input value={f.firstName} onChange={(e) => set("firstName", e.target.value)} />
              </Field>
              <Field label="Middle name (optional)">
                <Input value={f.middleName} onChange={(e) => set("middleName", e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Suffix">
                  <Input
                    value={f.suffix}
                    onChange={(e) => set("suffix", e.target.value)}
                    placeholder="Jr."
                  />
                </Field>
                <Field label="Nickname">
                  <Input value={f.nickname} onChange={(e) => set("nickname", e.target.value)} />
                </Field>
              </div>
              <Field label="Birth date">
                <Input
                  type="date"
                  value={f.birthDate}
                  onChange={(e) => set("birthDate", e.target.value)}
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Sex">
                  <select
                    className={selectCls}
                    value={f.sex}
                    onChange={(e) => set("sex", e.target.value)}
                  >
                    <option value="">—</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                  </select>
                </Field>
                <Field label="Civil status">
                  <select
                    className={selectCls}
                    value={f.civilStatus}
                    onChange={(e) => set("civilStatus", e.target.value)}
                  >
                    <option value="">—</option>
                    {["SINGLE", "MARRIED", "WIDOWED", "SEPARATED", "ANNULLED"].map((c) => (
                      <option key={c} value={c}>
                        {c.charAt(0) + c.slice(1).toLowerCase()}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Address" className="sm:col-span-2">
                <Input value={f.address} onChange={(e) => set("address", e.target.value)} />
              </Field>
              <Field label="Mobile" error={errors["personal.mobile"]}>
                <Input
                  inputMode="tel"
                  value={f.mobile}
                  onChange={(e) => set("mobile", e.target.value)}
                  placeholder="0917 123 4567"
                />
              </Field>
              <Field label="Personal email" error={errors["personal.personalEmail"]}>
                <Input
                  type="email"
                  value={f.personalEmail}
                  onChange={(e) => set("personalEmail", e.target.value)}
                />
              </Field>
              <Field label="Emergency contact">
                <Input
                  value={f.emergencyContactName}
                  onChange={(e) => set("emergencyContactName", e.target.value)}
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Relationship">
                  <Input
                    value={f.emergencyContactRelation}
                    onChange={(e) => set("emergencyContactRelation", e.target.value)}
                  />
                </Field>
                <Field label="Phone">
                  <Input
                    inputMode="tel"
                    value={f.emergencyContactPhone}
                    onChange={(e) => set("emergencyContactPhone", e.target.value)}
                  />
                </Field>
              </div>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Department" error={errors["employment.departmentId"]}>
                <select
                  className={selectCls}
                  value={f.departmentId}
                  onChange={(e) =>
                    setF((x) => ({ ...x, departmentId: e.target.value, positionId: "" }))
                  }
                >
                  <option value="">Choose…</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Position">
                <select
                  className={selectCls}
                  value={f.positionId}
                  onChange={(e) => set("positionId", e.target.value)}
                  disabled={!f.departmentId}
                >
                  <option value="">—</option>
                  {deptPositions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Supervisor">
                <select
                  className={selectCls}
                  value={f.supervisorId}
                  onChange={(e) => set("supervisorId", e.target.value)}
                >
                  <option value="">—</option>
                  {supervisors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lastName}, {s.firstName}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Work schedule">
                <select
                  className={selectCls}
                  value={f.scheduleId}
                  onChange={(e) => set("scheduleId", e.target.value)}
                >
                  {schedules.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Employment status">
                <select
                  className={selectCls}
                  value={f.status}
                  onChange={(e) => set("status", e.target.value)}
                >
                  <option value="PROBATIONARY">Probationary</option>
                  <option value="REGULAR">Regular</option>
                  <option value="CONTRACTUAL">Contractual</option>
                  <option value="PROJECT_BASED">Project-based</option>
                </select>
              </Field>
              <Field label="Date hired">
                <Input
                  type="date"
                  value={f.dateHired}
                  onChange={(e) => set("dateHired", e.target.value)}
                />
              </Field>
              {f.status === "PROBATIONARY" ? (
                <Field
                  label="Probation ends"
                  error={probationError ?? errors["employment.probationEndDate"]}
                  hint={`Default and maximum: ${probationDefault}`}
                >
                  <Input
                    type="date"
                    value={probationEnd}
                    max={probationDefault}
                    onChange={(e) => set("probationEndDate", e.target.value)}
                  />
                </Field>
              ) : null}
              <label className="flex min-h-11 items-center gap-3 self-end text-sm">
                <Checkbox
                  checked={f.isApplicatorField}
                  onCheckedChange={(v) => set("isApplicatorField", Boolean(v))}
                />
                Field crew (works at client sites)
              </label>
              {f.status === "PROBATIONARY" ? (
                <p className="flex gap-2 rounded-lg bg-accent p-3 text-sm text-accent-foreground sm:col-span-2">
                  <Info className="mt-0.5 size-4 shrink-0" />
                  Probation can&apos;t exceed six months (Labor Code Art. 296). Pinta reminds you to
                  evaluate at months 3 and 5; if the end date passes without a decision, the
                  employee is regular by law.
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 2 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Pay basis">
                <select
                  className={selectCls}
                  value={f.payBasis}
                  onChange={(e) => set("payBasis", e.target.value)}
                >
                  <option value="HOURLY">Hourly</option>
                  <option value="DAILY">Daily</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
              </Field>
              <Field
                label={`Rate per ${f.payBasis === "HOURLY" ? "hour" : f.payBasis === "DAILY" ? "day" : "month"} (₱)`}
                error={errors["compensation.rate"]}
              >
                <Input
                  inputMode="decimal"
                  value={f.rate}
                  onChange={(e) => set("rate", e.target.value)}
                  placeholder="0.00"
                />
              </Field>
              <Field label="Allowance per cut-off (₱, optional)">
                <Input
                  inputMode="decimal"
                  value={f.allowancePerCutoff}
                  onChange={(e) => set("allowancePerCutoff", e.target.value)}
                  placeholder="0.00"
                />
              </Field>
              <label className="flex min-h-11 items-center gap-3 self-end text-sm">
                <Checkbox
                  checked={f.taxExempt}
                  onCheckedChange={(v) => set("taxExempt", Boolean(v))}
                />
                Minimum wage earner (tax-exempt)
              </label>
              {daily > 0 ? (
                <p
                  className={cn(
                    "flex gap-2 rounded-lg p-3 text-sm sm:col-span-2",
                    belowMin ? "bg-warning/12 text-warning" : "bg-muted",
                  )}
                >
                  {belowMin ? (
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  ) : (
                    <Info className="mt-0.5 size-4 shrink-0" />
                  )}
                  Daily equivalent ₱{(daily / 100).toFixed(2)}
                  {minimumDailyCentavos !== null
                    ? belowMin
                      ? ` is below the minimum wage (₱${(minimumDailyCentavos / 100).toFixed(2)}/day for CPPMI's locality). Check the rate.`
                      : ` (minimum wage ₱${(minimumDailyCentavos / 100).toFixed(2)}/day).`
                    : "."}
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 3 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <p className="text-sm text-muted-foreground sm:col-span-2">
                These are encrypted when saved and masked everywhere except for Admin. Leave blank
                if not yet available.
              </p>
              <Field label="TIN">
                <Input
                  value={f.tin}
                  onChange={(e) => set("tin", e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="SSS number">
                <Input
                  value={f.sss}
                  onChange={(e) => set("sss", e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="PhilHealth number">
                <Input
                  value={f.philhealth}
                  onChange={(e) => set("philhealth", e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="Pag-IBIG MID number">
                <Input
                  value={f.pagibig}
                  onChange={(e) => set("pagibig", e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="Bank (for payroll)">
                <Input
                  value={f.bankName}
                  onChange={(e) => set("bankName", e.target.value)}
                  placeholder="e.g. BDO"
                />
              </Field>
              <Field label="Bank account number">
                <Input
                  value={f.bankAccount}
                  onChange={(e) => set("bankAccount", e.target.value)}
                  autoComplete="off"
                />
              </Field>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="flex gap-2 rounded-lg bg-muted p-4 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" />
              After saving, upload the resume, contract, NBI clearance, medical certificate and IDs
              from the employee&apos;s
              <strong className="mx-1 text-foreground">201 file</strong> tab. The onboarding
              checklist tracks what&apos;s still missing.
            </div>
          ) : null}

          {step === 5 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex min-h-11 items-center gap-3 text-sm sm:col-span-2">
                <Checkbox
                  checked={f.createAccount}
                  onCheckedChange={(v) => set("createAccount", Boolean(v))}
                />
                Create a Pinta login (temporary password is emailed; they change it at first
                sign-in)
              </label>
              {f.createAccount ? (
                <>
                  <Field label="Login email" error={errors["account.email"]}>
                    <Input
                      type="email"
                      value={f.email}
                      onChange={(e) => set("email", e.target.value)}
                      placeholder={f.personalEmail || "name@example.com"}
                    />
                  </Field>
                  <Field label="Role">
                    <select
                      className={selectCls}
                      value={f.roleKey}
                      onChange={(e) => set("roleKey", e.target.value)}
                    >
                      {roles.map((r) => (
                        <option key={r.key} value={r.key}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Their username will be the employee number.
                  </p>
                </>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center justify-between border-t pt-5">
            <Button
              variant="ghost"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
            >
              <ChevronLeft data-icon="inline-start" /> Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button onClick={next}>
                Next <ChevronRight data-icon="inline-end" />
              </Button>
            ) : (
              <Button onClick={submit} disabled={pending}>
                {pending ? "Saving…" : "Add employee"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
