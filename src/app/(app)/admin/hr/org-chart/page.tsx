import type { Metadata } from "next";
import Link from "next/link";

import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Org chart" };

interface Node {
  id: string;
  name: string;
  position: string | null;
  department: string;
  children: Node[];
}

function Branch({ node, depth }: { node: Node; depth: number }) {
  return (
    <li className="space-y-2">
      <Link
        href={`/admin/hr/employees/${node.id}`}
        className="inline-flex min-w-52 flex-col rounded-xl border bg-card px-3 py-2 outline-none hover:border-ink-300 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="text-sm font-medium">{node.name}</span>
        <span className="text-xs text-muted-foreground">
          {node.position ?? "—"} · {node.department}
        </span>
        {node.children.length ? (
          <span className="text-[11px] text-muted-foreground">
            {node.children.length} direct report{node.children.length === 1 ? "" : "s"}
          </span>
        ) : null}
      </Link>
      {node.children.length ? (
        <ul className={`space-y-2 border-l pl-6 ${depth > 6 ? "" : ""}`}>
          {node.children.map((c) => (
            <Branch key={c.id} node={c} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export default async function OrgChartPage() {
  await requireUser({ permission: ["hr.view", "hr.manage"], path: "/admin/hr/org-chart" });
  const rows = await db.employee.findMany({
    where: {
      deletedAt: null,
      status: { in: ["PROBATIONARY", "REGULAR", "CONTRACTUAL", "PROJECT_BASED", "ON_HOLD"] },
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      supervisorId: true,
      position: { select: { title: true } },
      department: { select: { name: true } },
    },
    orderBy: { lastName: "asc" },
  });
  const nodes = new Map<string, Node>(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: `${r.firstName} ${r.lastName}`,
        position: r.position?.title ?? null,
        department: r.department.name,
        children: [],
      },
    ]),
  );
  const roots: Node[] = [];
  for (const r of rows) {
    const n = nodes.get(r.id)!;
    const parent = r.supervisorId ? nodes.get(r.supervisorId) : undefined;
    // Guard against cycles: only attach when the parent isn't a descendant.
    if (parent && parent.id !== n.id) parent.children.push(n);
    else roots.push(n);
  }
  const withReports = roots.filter((r) => r.children.length);
  const unassigned = roots.filter((r) => !r.children.length);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Org chart</h1>
        <p className="text-sm text-muted-foreground">
          Built from each employee&apos;s supervisor. Set supervisors on the employee profile.
        </p>
      </div>
      {withReports.length ? (
        <ul className="space-y-4 overflow-x-auto pb-4">
          {withReports.map((r) => (
            <Branch key={r.id} node={r} depth={0} />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
          No supervisor relationships yet.
        </p>
      )}
      {unassigned.length ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">No supervisor set ({unassigned.length})</h2>
          <ul className="flex flex-wrap gap-2">
            {unassigned.map((n) => (
              <li key={n.id}>
                <Link
                  href={`/admin/hr/employees/${n.id}`}
                  className="rounded-full bg-muted px-3 py-1 text-sm hover:bg-accent"
                >
                  {n.name} <span className="text-muted-foreground">· {n.department}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
