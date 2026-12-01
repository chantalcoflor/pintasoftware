import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { NotLinked } from "@/components/common/not-linked";
import { StatusBadge } from "@/components/common/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { env } from "@/lib/env";
import { ProfileChangeForm } from "@/modules/hr/components/small-forms";
import { getEmployeeProfile } from "@/modules/hr/queries";
import { CoeForm, InstallCard, LanguageSwitch, PushToggle } from "@/modules/me/components/me-client";

export const metadata: Metadata = { title: "My profile" };

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value || "—"}</dd>
    </div>
  );
}

export default async function MyProfilePage() {
  const { user } = await requireUser({ path: "/me/profile" });
  if (!user.employeeId) return <NotLinked title="My profile" />;
  const [e, pending] = await Promise.all([
    getEmployeeProfile(user.employeeId, user),
    db.profileChangeRequest.findMany({
      where: { employeeId: user.employeeId },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);
  if (!e) return null;
  const [t, ts, locale] = await Promise.all([getTranslations("home"), getTranslations("settings"), getLocale()]);
  const pushKey = env().VAPID_PRIVATE_KEY ? (env().VAPID_PUBLIC_KEY ?? null) : null;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My profile</h1>
        <p className="text-sm text-muted-foreground">
          Your 201 summary. To correct something, send a change request to HR.
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              {e.firstName} {e.lastName}
            </CardTitle>
            <CardDescription>
              <span className="font-mono">{e.employeeNo}</span> · {e.position?.title ?? "—"} ·{" "}
              {e.department.name}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Row label="Status" value={<StatusBadge status={e.status} />} />
              <Row label="Date hired" value={formatManila(e.dateHiredYmd)} />
              <Row label="With CPPMI" value={e.tenureLabel} />
              {e.probationEndYmd && e.status === "PROBATIONARY" ? (
                <Row label="Probation ends" value={formatManila(e.probationEndYmd)} />
              ) : null}
              <Row label="Schedule" value={e.schedule?.name} />
              <Row label="Address" value={e.address} />
              <Row label="Mobile" value={e.mobile} />
              <Row label="Personal email" value={e.personalEmail} />
              <Row
                label="Emergency contact"
                value={
                  e.emergencyContactName
                    ? `${e.emergencyContactName} · ${e.emergencyContactPhone ?? ""}`
                    : null
                }
              />
              <Row label="TIN / SSS" value={`${e.sensitive.tin} · ${e.sensitive.sss}`} />
              <Row
                label="PhilHealth / Pag-IBIG"
                value={`${e.sensitive.philhealth} · ${e.sensitive.pagibig}`}
              />
              <Row label="Bank" value={`${e.bankName ?? "—"} · ${e.sensitive.bankAccount}`} />
            </dl>
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Request a change</CardTitle>
              <CardDescription>
                Fill in only what changed. HR approves before it&apos;s saved.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ProfileChangeForm
                current={{
                  address: e.address,
                  mobile: e.mobile,
                  personalEmail: e.personalEmail,
                  emergencyContactName: e.emergencyContactName,
                  emergencyContactRelation: e.emergencyContactRelation,
                  emergencyContactPhone: e.emergencyContactPhone,
                  bankName: e.bankName,
                }}
              />
              {pending.length ? (
                <ul className="mt-5 space-y-1 border-t pt-4 text-sm">
                  {pending.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">
                        {formatManila(p.createdAt, "MMM d")} ·{" "}
                        {Object.keys(p.changes as object).length} field(s)
                      </span>
                      <StatusBadge status={p.status} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Certificate of Employment</CardTitle>
              <CardDescription>
                HR prepares it and you&apos;ll get a notification when it&apos;s ready.{" "}
                <Link href="/me/requests" className="font-medium underline underline-offset-4">
                  {t("requests")}
                </Link>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <CoeForm />
            </CardContent>
          </Card>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{ts("language")}</CardTitle>
          <CardDescription>{ts("languageHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <LanguageSwitch current={locale} />
        </CardContent>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{ts("push")}</CardTitle>
            <CardDescription>{ts("pushHint")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {pushKey ? <PushToggle publicKey={pushKey} /> : <p className="text-sm text-muted-foreground">{ts("pushUnsupported")}</p>}
            <InstallCard />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{ts("security")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/change-password" className={buttonVariants({ variant: "outline", className: "min-h-11" })}>
              {ts("changePassword")}
            </Link>
            {user.permissions.has("me.attendance") ? (
              <Link href="/me/attendance#set-kiosk-pin" className={buttonVariants({ variant: "outline", className: "min-h-11" })}>
                {ts("setPin")}
              </Link>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
