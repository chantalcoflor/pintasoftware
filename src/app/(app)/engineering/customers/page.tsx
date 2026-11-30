import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { formatManila } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma/client";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireUser({ permission: "crm.view", path: "/engineering/customers" });
  const { q } = await searchParams;
  const term = q?.trim();
  const where: Prisma.CustomerWhereInput = {
    deletedAt: null,
    mergedIntoId: null,
    ...(term ? { OR: [{ name: { contains: term, mode: "insensitive" } }, { company: { contains: term, mode: "insensitive" } }, { phones: { has: term } }, { emails: { has: term.toLowerCase() } }, { tags: { has: term.toLowerCase() } }] } : {}),
  };
  const rows = await db.customer.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: { _count: { select: { leads: true, websiteOrders: true, jobOrders: true } }, conversations: { orderBy: { lastMessageAt: "desc" }, take: 1, select: { id: true } } },
  });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
        <p className="text-sm text-muted-foreground">Everyone who contacted CPPMI on any channel or ordered from the website, merged by email and phone.</p>
      </div>
      <form className="flex max-w-md gap-2">
        <input name="q" defaultValue={q ?? ""} aria-label="Search customers" placeholder="Name, company, +63…, email, tag" className="h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm sm:h-9" />
        <button type="submit" className="min-h-11 rounded-lg border px-3 text-sm hover:bg-muted sm:min-h-9">
          Search
        </button>
      </form>
      <Card>
        <CardContent className="pt-6">
          {rows.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead className="text-right">Leads</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Jobs</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      {c.conversations[0] ? (
                        <Link className="font-medium underline-offset-4 hover:underline" href={`/engineering/inbox?c=${c.conversations[0].id}`}>
                          {c.name}
                        </Link>
                      ) : (
                        <span className="font-medium">{c.name}</span>
                      )}
                      <span className="block text-xs text-muted-foreground">
                        {[c.company, c.type.toLowerCase(), ...c.tags].filter(Boolean).join(" · ")}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs">{[...c.phones, ...c.emails].join(", ")}</TableCell>
                    <TableCell className="text-right tabular-nums">{c._count.leads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c._count.websiteOrders}</TableCell>
                    <TableCell className="text-right tabular-nums">{c._count.jobOrders}</TableCell>
                    <TableCell>{formatManila(c.updatedAt, "MMM d, yyyy")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No customers found.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
