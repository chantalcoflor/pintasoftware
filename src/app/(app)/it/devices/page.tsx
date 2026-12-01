import type { Metadata } from "next";

import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import { RevokeDevice } from "@/modules/it/components/it-client";

export const metadata: Metadata = { title: "Devices" };

export default async function DevicesPage() {
  await requireUser({ permission: "it.settings", path: "/it/devices" });
  const devices = await db.kioskDevice.findMany({ orderBy: { createdAt: "desc" } });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Devices</h1>
        <p className="text-sm text-muted-foreground">Tablets registered as clock-in kiosks. HR registers them from Attendance; revoke a lost or replaced one here.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Kiosks</CardTitle>
          <CardDescription>{devices.filter((d) => !d.revokedAt).length} active.</CardDescription>
        </CardHeader>
        <CardContent>
          {devices.length ? (
            <ul className="divide-y">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <span className="font-medium">{d.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      registered {formatManila(d.createdAt, "MMM d, yyyy")} · last used {d.lastSeenAt ? formatManila(d.lastSeenAt, "MMM d, h:mm a") : "never"}
                    </span>
                  </span>
                  {d.revokedAt ? <StatusBadge status="CLOSED" label="Revoked" /> : <RevokeDevice id={d.id} name={d.name} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No kiosks registered.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
