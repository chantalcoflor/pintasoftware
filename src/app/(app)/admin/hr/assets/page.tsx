import type { Metadata } from "next";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { formatPHP } from "@/lib/money";
import { AssetForm, IssueAsset, ReturnAsset } from "@/modules/people/components/people-client";

export const metadata: Metadata = { title: "Assets and PPE" };

export default async function AssetsPage() {
  await requireUser({ permission: "hr.manage", path: "/admin/hr/assets" });
  const [assets, employees] = await Promise.all([
    db.asset.findMany({ where: { isActive: true }, orderBy: [{ category: "asc" }, { tag: "asc" }], include: { assignments: { where: { returnedOn: null }, include: { employee: { select: { firstName: true, lastName: true, status: true } } } } } }),
    db.employee.findMany({ where: { status: { notIn: ["RESIGNED", "TERMINATED", "RETIRED"] } }, orderBy: { lastName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const people = employees.map((e) => ({ id: e.id, label: `${e.lastName}, ${e.firstName}` }));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Assets and PPE</h1>
        <p className="text-sm text-muted-foreground">Who holds what. When someone is separated, every unreturned item becomes an offboarding task.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Add an asset</CardTitle>
        </CardHeader>
        <CardContent>
          <AssetForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            {assets.length} item(s) · {assets.filter((a) => a.assignments.length).length} issued
          </CardTitle>
        </CardHeader>
        <CardContent>
          {assets.length ? (
            <ul className="divide-y">
              {assets.map((a) => {
                const out = a.assignments[0];
                const label = `${a.name} (${a.tag})`;
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      <span className="font-medium">{label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {a.category.toLowerCase()}
                        {a.serialNo ? ` · s/n ${a.serialNo}` : ""}
                        {a.costCentavos ? ` · ${formatPHP(a.costCentavos)}` : ""}
                        {out ? ` · with ${out.employee.firstName} ${out.employee.lastName} since ${formatManila(out.issuedOn)}${["RESIGNED", "TERMINATED", "RETIRED"].includes(out.employee.status) ? " (separated: collect it)" : ""}` : " · in stock"}
                      </span>
                    </span>
                    {out ? <ReturnAsset assignmentId={out.id} label={label} /> : <IssueAsset assetId={a.id} label={label} employees={people} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No assets yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
