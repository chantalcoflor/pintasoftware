"use server";

import { can } from "@/lib/auth/permissions";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";

export interface SearchHit {
  group: "Employees" | "Customers" | "Leads" | "Job orders";
  label: string;
  hint?: string;
  href: string;
}

/** Global search for the Ctrl/Cmd+K palette. Only returns what the user may open. */
export async function globalSearch(query: string): Promise<SearchHit[]> {
  const session = await getSession();
  const q = query.trim();
  if (!session || q.length < 2) return [];
  const user = session.user;
  const contains = { contains: q, mode: "insensitive" as const };
  const hits: SearchHit[] = [];

  if (can(user, "hr.view") || can(user, "hr.crewList")) {
    const employees = await db.employee.findMany({
      where: {
        deletedAt: null,
        ...(can(user, "hr.view") ? {} : { isApplicatorField: true }),
        OR: [
          { lastName: contains },
          { firstName: contains },
          { employeeNo: { startsWith: q } },
          { nickname: contains },
        ],
      },
      select: {
        id: true,
        lastName: true,
        firstName: true,
        employeeNo: true,
        position: { select: { title: true } },
      },
      take: 6,
      orderBy: { lastName: "asc" },
    });
    for (const e of employees) {
      hits.push({
        group: "Employees",
        label: `${e.lastName}, ${e.firstName}`,
        hint: [e.employeeNo, e.position?.title].filter(Boolean).join(" · "),
        href: can(user, "hr.view") ? `/admin/hr/employees/${e.id}` : `/engineering/crew/${e.id}`,
      });
    }
  }
  if (can(user, "crm.view")) {
    const [customers, leads] = await Promise.all([
      db.customer.findMany({
        where: {
          deletedAt: null,
          OR: [{ name: contains }, { company: contains }, { phones: { has: q } }],
        },
        select: { id: true, name: true, company: true },
        take: 5,
      }),
      db.lead.findMany({
        where: {
          deletedAt: null,
          OR: [{ name: contains }, { reference: contains }, { company: contains }],
        },
        select: { id: true, name: true, reference: true, status: true },
        take: 5,
        orderBy: { createdAt: "desc" },
      }),
    ]);
    for (const c of customers) {
      hits.push({
        group: "Customers",
        label: c.name,
        hint: c.company ?? undefined,
        href: `/engineering/customers/${c.id}`,
      });
    }
    for (const l of leads) {
      hits.push({
        group: "Leads",
        label: l.name,
        hint: `${l.reference} · ${l.status.toLowerCase()}`,
        href: `/engineering/leads/${l.id}`,
      });
    }
  }
  if (can(user, "ops.view") || can(user, "me.jobs")) {
    const jobs = await db.jobOrder.findMany({
      where: {
        OR: [{ number: contains }, { title: contains }, { siteAddress: contains }],
        ...(can(user, "ops.view")
          ? {}
          : { crew: { some: { employeeId: user.employeeId ?? "-" } } }),
      },
      select: { id: true, number: true, title: true },
      take: 5,
    });
    for (const j of jobs) {
      hits.push({
        group: "Job orders",
        label: `${j.number} · ${j.title}`,
        href: can(user, "ops.view") ? `/engineering/jobs/${j.id}` : `/me/jobs/${j.id}`,
      });
    }
  }
  return hits;
}
